import { permits } from '../auth/guardian/permissions.js';
import { sendError } from '../middleware/errors.js';
import { DuplicateReview } from './models.js';
import { PatientProfile, AuditLog, User } from '../auth/models.js';
import { matchFields, onlineRegistrationSources, safeId } from './fields.js';

export function formatPatientId(sequence) {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new Error('Patient identifier sequence exhausted');
  return `MH-${String(sequence).padStart(6, '0')}`;
}

export async function allocatePatientId(db, session) {
  const counters = db.collection('patient_counters');
  // Callers may reserve inside their transaction when sequence allocation must roll back.
  // Reserve and advance the sequence before checking IDs issued before the backfill.
  while (true) {
    const { sequence } = await counters.findOneAndUpdate(
      { _id: 'patient' },
      { $inc: { sequence: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
    const candidate = formatPatientId(sequence);
    if (
      !(await db
        .collection('patients')
        .findOne({ patientId: candidate }, { projection: { _id: 1 }, session }))
    )
      return candidate;
  }
}

export async function patientAudit(
  eventType,
  resourceType,
  targetReference,
  {
    actorAccountId,
    actorRole,
    requestId,
    session,
    actionReason,
    reasonCode,
    outcome = 'SUCCESS',
  },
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
        reasonCode,
        ...(actorRole && { metadata: { role: actorRole } }),
        outcome,
        occurredAt: new Date(),
      },
    ],
    { session },
  );
}

export function auditPatientRequest(req, event, type, target, details = {}) {
  return patientAudit(event, type, target, {
    ...details,
    actorAccountId: req.principal.userId,
    actorRole: req.principal.role,
    requestId: req.requestId,
  });
}

export function requireRecordPermission(permission) {
  return async (req, res, next) => {
    if (!req.principal)
      return sendError(
        res,
        401,
        'AUTHENTICATION_REQUIRED',
        'Authentication is required.',
      );
    if (permits(req.principal, permission)) return next();
    await auditPatientRequest(
      req,
      'ACCESS_DENIED',
      'PATIENT_PROFILE',
      undefined,
      {
        outcome: 'DENIED',
        reasonCode: 'ROLE',
      },
    );
    return sendError(res, 403, 'ACCESS_DENIED', 'Access is denied.');
  };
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
