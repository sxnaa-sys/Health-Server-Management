import { DuplicateReview } from './models.js';
import { PatientProfile, AuditLog, User } from '../auth/models.js';
import { matchFields, onlineRegistrationSources, safeId } from './fields.js';

export function formatPatientId(sequence) {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new Error('Patient identifier sequence exhausted');
  return `MH-${String(sequence).padStart(6, '0')}`;
}

export async function allocatePatientId(db) {
  const counters = db.collection('patient_counters');
  // The counter is outside the caller's transaction. Abandoned operations may leave gaps.
  // Reserve and advance the sequence before checking IDs issued before the backfill.
  while (true) {
    const { sequence } = await counters.findOneAndUpdate(
      { _id: 'patient' },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    const candidate = formatPatientId(sequence);
    if (
      !(await db
        .collection('patients')
        .findOne({ patientId: candidate }, { projection: { _id: 1 } }))
    )
      return candidate;
  }
}

export async function patientAudit(
  eventType,
  resourceType,
  targetReference,
  { actorAccountId, requestId, session, actionReason, outcome = 'SUCCESS' },
) {
  await AuditLog.create(
    [
      {
        eventType: `PATIENT_${eventType}`,
        resourceType,
        targetReference,
        actorAccountId,
        requestId,
        actionReason,
        outcome,
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}

export function duplicateCandidates(data, session) {
  const { matchFirst, matchLast } = matchFields(data);
  return PatientProfile.find({
    dateOfBirth: data.dateOfBirth,
    matchFirst,
    matchLast,
  })
    .sort({ _id: 1 })
    .limit(25)
    .select(
      'patientId firstName middleName lastName suffix dateOfBirth mobileNumber address status',
    )
    .session(session ?? null)
    .lean();
}

export async function createPatientProfile(
  data,
  { registrationSource, actorAccountId, requestId, session, patientId },
) {
  if (!session?.inTransaction())
    throw new Error('Patient creation requires a transaction');
  if (!onlineRegistrationSources.includes(registrationSource))
    throw new Error('Patient profile creation requires online registration');
  const actor = safeId(actorAccountId);
  if (
    !(await User.exists({
      _id: actor,
      role: 'PATIENT',
      status: 'ACTIVE',
      mobileVerifiedAt: { $type: 'date' },
    }).session(session))
  )
    throw new Error(
      'Patient profile creation requires a verified Patient account',
    );
  const personal = registrationSource === 'ONLINE_SELF';
  if (data.accountId !== undefined)
    throw new Error(
      'Patient profile ownership derives from verified registration',
    );
  const candidates = await duplicateCandidates(data, session);
  const [profile] = await PatientProfile.create(
    [
      {
        ...data,
        patientId,
        registrationSource,
        createdBy: actor,
        ...(personal && { accountId: actor }),
      },
    ],
    { session },
  );
  await patientAudit('PROFILE_CREATED', 'PATIENT_PROFILE', profile._id, {
    actorAccountId,
    requestId,
    session,
  });
  await patientAudit('IDENTIFIER_ASSIGNED', 'PATIENT_PROFILE', profile._id, {
    actorAccountId,
    requestId,
    session,
  });
  if (candidates.length) {
    await DuplicateReview.insertMany(
      candidates.map(({ _id }) => ({
        patientProfileId: profile._id,
        candidateProfileId: _id,
        requestedBy: actorAccountId,
        status: 'FURTHER_REVIEW_REQUIRED',
      })),
      { session },
    );
    await patientAudit('DUPLICATE_DETECTED', 'PATIENT_PROFILE', profile._id, {
      actorAccountId,
      requestId,
      session,
    });
  }
  return profile;
}
