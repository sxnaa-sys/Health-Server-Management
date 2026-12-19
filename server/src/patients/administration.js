import mongoose from 'mongoose';
import {
  AuditLog,
  DoctorProfile,
  PatientProfile,
  User,
} from '../auth/models.js';
import { permits } from '../auth/guardian/permissions.js';
import {
  activeProfile,
  administrativeInput,
  normalizeName,
  reason,
  safeId,
} from './fields.js';
import { duplicateCandidates, patientAudit } from './identity.js';
import { CareGrant, DuplicateReview } from './models.js';

export function requirePatientPermission(principal, permission) {
  if (!permits(principal, permission))
    throw new Error('Patient record access denied');
  return safeId(principal.userId);
}

export function administrativeProjection(profile) {
  const {
    _id,
    patientId,
    firstName,
    middleName,
    lastName,
    suffix,
    dateOfBirth,
    sex,
    mobileNumber,
    email,
    address,
    registrationSource,
    accountId,
    archivedAt,
    status,
  } = profile;
  return {
    id: String(_id),
    patientId,
    firstName,
    middleName,
    lastName,
    suffix,
    dateOfBirth,
    sex,
    mobileNumber,
    email,
    address: address && {
      region: address.region,
      province: address.province,
      municipality: address.municipality,
      barangay: address.barangay,
      details: address.details,
    },
    registrationSource,
    linked: Boolean(accountId),
    status: status ?? 'ACTIVE',
    archivedAt,
  };
}

export async function findPossibleDuplicates(principal, data, session) {
  requirePatientPermission(principal, 'patient:admin');
  const input = administrativeInput.parse(data);
  const matches = await duplicateCandidates(input, session);
  return matches.map((row) => ({
    id: String(row._id),
    patientId: row.patientId,
    firstName: row.firstName,
    lastName: row.lastName,
    status: row.status ?? 'ACTIVE',
    middleMatches: Boolean(
      input.middleName &&
      row.middleName &&
      normalizeName(input.middleName) === normalizeName(row.middleName),
    ),
    suffixMatches: Boolean(
      input.suffix &&
      row.suffix &&
      normalizeName(input.suffix) === normalizeName(row.suffix),
    ),
    sharedMobile: Boolean(
      input.mobileNumber && input.mobileNumber === row.mobileNumber,
    ),
    localityMatches:
      input.address.barangay === row.address?.barangay &&
      input.address.municipality === row.address?.municipality &&
      input.address.province === row.address?.province &&
      input.address.region === row.address?.region,
  }));
}

const duplicateOutcomes = [
  'FURTHER_REVIEW_REQUIRED',
  'EXISTING_PATIENT_CONFIRMED',
  'DISTINCT_PATIENT_CONFIRMED',
];
export async function reviewDuplicate(
  principal,
  id,
  status,
  reviewReason,
  requestId,
) {
  const actorAccountId = requirePatientPermission(principal, 'patient:admin');
  if (!duplicateOutcomes.includes(status))
    throw new Error('Invalid duplicate review outcome');
  return mongoose.connection.transaction(async (session) => {
    const row = await DuplicateReview.findOne({
      _id: safeId(id),
      status: 'FURTHER_REVIEW_REQUIRED',
    }).session(session);
    if (!row) throw new Error('Duplicate review unavailable');
    Object.assign(row, {
      status,
      reviewedBy: actorAccountId,
      reviewedAt: new Date(),
      reviewReason: reason.parse(reviewReason),
    });
    await row.save({ session });
    await patientAudit('DUPLICATE_REVIEWED', 'DUPLICATE_REVIEW', row._id, {
      actorAccountId,
      actorRole: principal.role,
      requestId,
      session,
      actionReason: reviewReason,
    });
    return { id: row.id, status };
  });
}

export async function setPatientArchive(
  principal,
  id,
  archive,
  actionReason,
  requestId,
  version,
) {
  const actorAccountId = requirePatientPermission(principal, 'patient:admin');
  reason.parse(actionReason);
  if (typeof archive !== 'boolean') throw new Error('Invalid patient status');
  return mongoose.connection.transaction(async (session) => {
    const profile = await PatientProfile.findOneAndUpdate(
      {
        _id: safeId(id),
        ...(version === undefined
          ? {}
          : version === 0
            ? {
                $or: [
                  { recordVersion: 0 },
                  { recordVersion: { $exists: false } },
                ],
              }
            : { recordVersion: version }),
        ...(archive ? activeProfile : { status: 'ARCHIVED' }),
      },
      {
        $set: {
          status: archive ? 'ARCHIVED' : 'ACTIVE',
          ...(archive && {
            archivedAt: new Date(),
            archivedBy: actorAccountId,
          }),
        },
        ...(!archive && { $unset: { archivedAt: '', archivedBy: '' } }),
        $inc: { recordVersion: 1 },
      },
      { returnDocument: 'after', session, runValidators: true },
    );
    if (!profile) throw new Error('Patient lifecycle transition unavailable');
    if (archive) {
      const grants = await CareGrant.find({
        patientProfileId: profile._id,
        revokedAt: { $exists: false },
      })
        .select('_id')
        .session(session);
      await CareGrant.updateMany(
        { patientProfileId: profile._id, revokedAt: { $exists: false } },
        {
          $set: {
            revokedAt: new Date(),
            revokedBy: actorAccountId,
            revokedReason: actionReason,
          },
        },
        { session },
      );
      if (grants.length)
        await AuditLog.insertMany(
          grants.map(({ _id }) => ({
            eventType: 'PATIENT_CARE_REVOKED',
            resourceType: 'CARE_GRANT',
            targetReference: _id,
            actorAccountId,
            requestId,
            actionReason,
            occurredAt: new Date(),
            outcome: 'SUCCESS',
          })),
          { session },
        );
    }
    await patientAudit(
      archive ? 'PROFILE_ARCHIVED' : 'PROFILE_RESTORED',
      'PATIENT_PROFILE',
      profile._id,
      {
        session,
        actorAccountId,
        actorRole: principal.role,
        requestId,
        actionReason,
      },
    );
    return administrativeProjection(profile);
  });
}

export async function grantCare(
  principal,
  { profileId, doctorId, scopes, source, expiresAt, grantReason },
  requestId,
) {
  const actorAccountId = requirePatientPermission(principal, 'patient:admin');
  if (!['EXPLICIT', 'WALK_IN'].includes(source))
    throw new Error('Care grant source unavailable');
  return mongoose.connection.transaction(async (session) => {
    const profile = await PatientProfile.findOneAndUpdate(
      { _id: safeId(profileId), ...activeProfile },
      { $inc: { recordVersion: 1 } },
      { session },
    );
    const doctor = await DoctorProfile.findById(safeId(doctorId))
      .select('accountId')
      .session(session);
    if (
      !profile ||
      !doctor ||
      !(await User.exists({
        _id: doctor.accountId,
        role: 'DOCTOR',
        status: 'ACTIVE',
      }).session(session))
    )
      throw new Error('Care grant unavailable');
    const [row] = await CareGrant.create(
      [
        {
          patientProfileId: profile._id,
          doctorId: doctor._id,
          scopes,
          source,
          expiresAt,
          effectiveAt: new Date(),
          grantedBy: actorAccountId,
          grantReason: reason.parse(grantReason),
        },
      ],
      { session },
    );
    await patientAudit('CARE_GRANTED', 'CARE_GRANT', row._id, {
      session,
      actorAccountId,
      actorRole: principal.role,
      requestId,
      actionReason: grantReason,
    });
    return { id: row.id };
  });
}

export async function revokeCare(principal, id, actionReason, requestId) {
  const actorAccountId = requirePatientPermission(principal, 'patient:admin');
  reason.parse(actionReason);
  return mongoose.connection.transaction(async (session) => {
    const row = await CareGrant.findOneAndUpdate(
      { _id: safeId(id), revokedAt: { $exists: false } },
      {
        $set: {
          revokedAt: new Date(),
          revokedBy: actorAccountId,
          revokedReason: actionReason,
        },
      },
      { session },
    );
    if (!row) throw new Error('Care grant unavailable');
    await patientAudit('CARE_REVOKED', 'CARE_GRANT', row._id, {
      session,
      actorAccountId,
      actorRole: principal.role,
      requestId,
      actionReason,
    });
  });
}
