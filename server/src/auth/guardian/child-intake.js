import {
  allocatePatientId,
  createPatientProfile,
  duplicateCandidates,
} from '../../patients/identity.js';
import { matchFields } from '../../patients/fields.js';
import { GuardianRelationship, PatientProfile } from '../models.js';

const counterId = { _id: 'patient' };

export async function prepareChildIntake(db) {
  try {
    await db
      .collection('patient_counters')
      .updateOne(
        counterId,
        { $setOnInsert: { sequence: 0 } },
        { upsert: true },
      );
  } catch (error) {
    // The first concurrent caller may already have created the counter.
    if (error.code !== 11000) throw error;
  }
}

async function findPotentialMatch(child, session) {
  const [match] = await duplicateCandidates(child, session);
  if (match) return match;

  const { matchFirst, matchLast } = matchFields(child);
  // Older Patient records may precede the normalized fields. The existing
  // date-of-birth index bounds this fallback to the supplied birth date.
  const legacy = PatientProfile.find({
    dateOfBirth: child.dateOfBirth,
    $or: [{ matchFirst: null }, { matchLast: null }],
  })
    .select('firstName lastName')
    .session(session)
    .maxTimeMS(3500)
    .lean()
    .cursor();
  for await (const row of legacy) {
    const normalized = matchFields(row);
    if (
      normalized.matchFirst === matchFirst &&
      normalized.matchLast === matchLast
    )
      return row;
  }
  return null;
}

export async function submitChildIntake(
  db,
  {
    child,
    guardianAccountId,
    relationshipType,
    requestedScopes,
    submissionId,
    requestId,
    now,
  },
  session,
) {
  // Serialize the match and the write across both intake entry points. A
  // concurrent transaction retries with a fresh snapshot before it can match.
  await db
    .collection('patient_counters')
    .updateOne(counterId, { $inc: { childIntakeRevision: 1 } }, { session });
  const previous =
    submissionId &&
    (await GuardianRelationship.findOne({
      guardianAccountId,
      submissionId,
    }).session(session));
  if (previous) return { relationship: previous, created: false };

  const candidate = await findPotentialMatch(child, session);
  const existing =
    candidate &&
    (await GuardianRelationship.findOne({
      guardianAccountId,
      dependentPatientProfileId: candidate._id,
      status: { $in: ['PENDING_REVIEW', 'IDENTITY_REVIEW', 'APPROVED'] },
    }).session(session));
  if (existing && !submissionId)
    return { relationship: existing, created: false };
  const profile =
    candidate ??
    (await createPatientProfile(child, {
      session,
      patientId: await allocatePatientId(db, session),
      registrationSource: 'GUARDIAN_ASSISTED',
      actorAccountId: guardianAccountId,
      requestId,
    }));
  const [relationship] = await GuardianRelationship.create(
    [
      {
        guardianAccountId,
        dependentPatientProfileId: profile._id,
        relationshipType,
        requestedScopes,
        submissionId,
        requestedAt: now,
        ...(candidate && {
          identityReviewRequired: true,
          status: 'IDENTITY_REVIEW',
        }),
        ...(candidate &&
          !existing && {
            submittedChild: {
              firstName: child.firstName,
              lastName: child.lastName,
              dateOfBirth: child.dateOfBirth,
            },
          }),
        ...(existing && { status: 'REJECTED', intakeReceipt: true }),
      },
    ],
    { session },
  );
  return { relationship, created: !existing };
}
