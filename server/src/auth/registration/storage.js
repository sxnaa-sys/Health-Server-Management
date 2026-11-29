import {
  allocatePatientId,
  createPatientProfile,
} from '../../patients/identity.js';
import mongoose from 'mongoose';
import { User, GuardianRelationship } from '../models.js';
import { canTransition } from '../policy.js';
import { AuditLog } from '../models.js';

export const collectionName = 'pending_registrations';
export const indexes = [
  { key: { owner: 1 }, name: 'owner_1', unique: true },
  {
    key: { mobileNumber: 1 },
    name: 'mobileNumber_1',
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
  },
  {
    key: { emailNormalized: 1 },
    name: 'emailNormalized_1',
    unique: true,
    partialFilterExpression: {
      status: 'PENDING',
      emailNormalized: { $type: 'string' },
    },
  },
  { key: { expiresAt: 1 }, name: 'expiresAt_1', expireAfterSeconds: 0 },
];

export function registrationStorage(connection = mongoose.connection) {
  const pending = connection.db.collection(collectionName);
  return {
    find: (owner, now) => pending.findOne({ owner, expiresAt: { $gt: now } }),
    async reserve(row) {
      try {
        await pending.insertOne(row);
        return row;
      } catch (error) {
        if (error.code === 11000) return null;
        throw error;
      }
    },
    async registered(mobileNumber, emailNormalized) {
      return Boolean(
        await User.exists({
          $or: [
            { mobileNumber },
            ...(emailNormalized ? [{ emailNormalized }] : []),
          ],
        }),
      );
    },
    async restart(row) {
      return (
        (
          await pending.deleteOne({
            _id: row._id,
            owner: row.owner,
            status: 'PENDING',
          })
        ).deletedCount === 1
      );
    },
    async activate(row, receipt, provider, requestId, now) {
      if (
        !canTransition(
          { role: 'PATIENT', status: 'PENDING_VERIFICATION' },
          'ACTIVE',
          {
            registrationComplete: true,
            mobileVerified: true,
          },
        )
      )
        throw new Error('Activation policy failure');
      const patientId = await allocatePatientId(connection.db);
      return connection.transaction(async (session) => {
        const claim = await pending.findOneAndUpdate(
          {
            _id: row._id,
            owner: row.owner,
            status: 'PENDING',
            expiresAt: { $gt: now },
          },
          {
            $set: { status: 'ACTIVE', activatedAt: now },
            $unset: { passwordHash: '', data: '', emailNormalized: '' },
          },
          { session, returnDocument: 'before' },
        );
        if (!claim)
          return Boolean(
            await pending.findOne(
              { _id: row._id, owner: row.owner, status: 'ACTIVE' },
              { session },
            ),
          );
        const { data } = claim;
        const adult = data.guardian ?? data.patient;
        const { firstName, middleName, lastName, suffix } = adult;
        const [account] = await User.create(
          [
            {
              firstName,
              middleName,
              lastName,
              suffix,
              role: 'PATIENT',
              status: 'ACTIVE',
              mobileNumber: claim.mobileNumber,
              email: data.email,
              passwordHash: claim.passwordHash,
              mobileVerifiedAt: receipt.consumedAt,
              activatedAt: now,
              guardianEligibilityVerifiedAt: now,
              passwordChangedAt: claim.createdAt,
              mobileVerificationProvider: provider,
              registrationAcknowledgments: {
                privacy: data.privacyVersion,
                terms: data.termsVersion,
                acknowledgedAt: claim.createdAt,
                ...(data.authority && { authorityAt: claim.createdAt }),
              },
            },
          ],
          { session },
        );
        if (!data.guardian)
          await createPatientProfile(
            {
              ...adult,
              address: data.address,
              mobileNumber: claim.mobileNumber,
              email: data.email,
            },
            {
              session,
              patientId,
              registrationSource: 'ONLINE_SELF',
              actorAccountId: account.id,
              requestId,
            },
          );
        let relationship;
        if (data.guardian) {
          const dependent = await createPatientProfile(
            { ...data.patient, address: data.dependentAddress ?? data.address },
            {
              session,
              patientId,
              registrationSource: 'GUARDIAN_ASSISTED',
              actorAccountId: account.id,
              requestId,
            },
          );
          [relationship] = await GuardianRelationship.create(
            [
              {
                guardianAccountId: account.id,
                dependentPatientProfileId: dependent.id,
                relationshipType:
                  data.relationship === 'legal'
                    ? 'legalGuardian'
                    : data.relationship,
                status: 'PENDING_REVIEW',
              },
            ],
            { session },
          );
        }
        await AuditLog.create(
          [
            {
              eventType: 'ACCOUNT_ACTIVATED',
              targetReference: account.id,
              requestId,
              outcome: 'SUCCESS',
              occurredAt: now,
            },
            ...(relationship
              ? [
                  {
                    eventType: 'GUARDIAN_REQUESTED',
                    targetReference: relationship.id,
                    actorAccountId: account.id,
                    requestId,
                    outcome: 'SUCCESS',
                    occurredAt: now,
                  },
                ]
              : []),
          ],
          { session, ordered: true },
        );
        return true;
      });
    },
  };
}
