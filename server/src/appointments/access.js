import mongoose from 'mongoose';
import { z } from 'zod';
import {
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../auth/models.js';
import {
  doctorAssigned,
  guardianAllows,
  ownsProfile,
  permits,
} from '../auth/guardian/permissions.js';
import { objectId } from '../auth/validation.js';
import { fail } from './rules.js';

const permissions = {
  ADMIN: 'appointment:manage',
  DOCTOR: 'appointment:assigned',
  PATIENT: 'appointment:request',
};
export const missing = () => fail('APPOINTMENT_NOT_FOUND', 404);
export const same = (a, b) => String(a) === String(b);

// This write takes a document-level write conflict without changing public
// revisions or timestamps. Phase 5 commands already write these same documents.
export async function source(model, id, fields, session, lock, maxTimeMS) {
  if (!id) return null;
  const filter = { _id: new mongoose.Types.ObjectId(String(id)) };
  const projection = Object.fromEntries(
    fields.split(' ').map((field) => [field, 1]),
  );
  if (lock)
    return model.collection.findOneAndUpdate(
      filter,
      { $inc: { appointmentFence: 1 } },
      { session, projection, returnDocument: 'after' },
    );
  return model.collection.findOne(filter, { session, projection, maxTimeMS });
}

export async function actor(ctx, session, lock, maxTimeMS) {
  const principal = ctx?.principal;
  const role = principal?.role;
  if (
    !Object.hasOwn(permissions, role) ||
    !permits(principal, permissions[role]) ||
    !objectId.safeParse(principal.userId).success ||
    !z.uuid().safeParse(ctx.requestId).success ||
    !Number.isSafeInteger(principal.securityVersion) ||
    (role !== 'PATIENT' && principal.mfaVerified !== true)
  )
    fail('APPOINTMENT_DENIED', 403);
  const account = await source(
    User,
    principal.userId,
    'role status mfaEnabled securityVersion',
    session,
    lock,
    maxTimeMS,
  );
  if (
    account?.role !== role ||
    account.status !== 'ACTIVE' ||
    account.securityVersion !== principal.securityVersion ||
    (role !== 'PATIENT' && !account.mfaEnabled)
  )
    fail('APPOINTMENT_DENIED', 403);
  return { ...principal, userId: principal.userId.toLowerCase() };
}

export const patientSource = (id, session, lock, maxTimeMS) =>
  source(
    PatientProfile,
    id,
    'accountId status dateOfBirth archivedAt',
    session,
    lock,
    maxTimeMS,
  );
export const patientIsActive = (patient) =>
  patient && patient.status !== 'ARCHIVED' && !patient.archivedAt;

const relationshipFields =
  'guardianAccountId dependentPatientProfileId status identityReviewRequired approvedScopes reviewMode revokedAt expiresAt';
export async function patientAuthority(
  principal,
  patient,
  scope,
  { session, now, pilot, lock, maxTimeMS },
  historicGuardianId,
) {
  if (!patientIsActive(patient)) missing();
  if (!historicGuardianId && ownsProfile(principal, patient))
    return { kind: 'PATIENT' };
  if (!pilot) missing();
  const candidate =
    historicGuardianId ??
    (
      await GuardianRelationship.findOne(
        {
          guardianAccountId: principal.userId,
          dependentPatientProfileId: patient._id,
          status: 'APPROVED',
        },
        null,
        { maxTimeMS },
      )
        .select('_id')
        .session(session)
        .lean()
    )?._id;
  const relationship = await source(
    GuardianRelationship,
    candidate,
    relationshipFields,
    session,
    lock,
    maxTimeMS,
  );
  if (!guardianAllows(principal, relationship, patient, scope, pilot, now))
    missing();
  return { kind: 'GUARDIAN', guardianId: relationship._id };
}

export async function access(
  principal,
  row,
  scope,
  options,
  selectedPatientId,
) {
  if (principal.role === 'ADMIN') return { kind: 'ADMIN' };
  if (principal.role === 'DOCTOR') {
    const doctor = await DoctorProfile.findOne({
      accountId: principal.userId,
      archivedAt: { $exists: false },
    })
      .select('accountId')
      .session(options.session)
      .lean();
    if (!doctorAssigned(principal, doctor, row)) missing();
    return { kind: 'DOCTOR' };
  }
  if (
    !objectId.safeParse(selectedPatientId).success ||
    !same(selectedPatientId.toLowerCase(), row.patientId)
  )
    missing();
  return patientAuthority(
    principal,
    await patientSource(row.patientId, options.session, options.lock),
    scope,
    options,
  );
}
