import mongoose from 'mongoose';
import { z } from 'zod';
import {
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
} from '../auth/models.js';
import { guardianAllows, ownsProfile } from '../auth/guardian/permissions.js';
import { requirePatientPermission } from './administration.js';
import { activeProfile, reason, safeId } from './fields.js';
import { patientAudit } from './identity.js';
import {
  CareGrant,
  ClinicalAmendment,
  ClinicalRecord,
  PatientSummary,
  clinicalSource,
  recordKinds,
} from './models.js';

const clinicalInput = z.strictObject({
  source: z.enum(clinicalSource),
  payload: z.record(z.string(), z.unknown()),
  paper: z
    .strictObject({
      originalDate: z.string().optional(),
      originalAuthor: z.string().optional(),
      paperReference: z.string().optional(),
      transcriptionStatus: z.enum(['TRANSCRIBED', 'SOURCE_REVIEWED']),
      notes: z.string().optional(),
    })
    .optional(),
});
const denied = () => new Error('Patient record access denied');
const ensure = (value) => {
  if (!value) throw denied();
  return value;
};

export async function authorizeDoctor(
  principal,
  profileId,
  scope,
  session,
  { lock = Boolean(session) } = {},
) {
  const accountId = requirePatientPermission(principal, 'patient:clinical');
  const patientProfileId = safeId(profileId);
  const doctor = ensure(
    await DoctorProfile.findOne({ accountId }).select('_id').session(session),
  );
  // Update the profile and grant in a write transaction so concurrent archiving
  // or revocation cannot commit alongside a clinical write under a stale grant.
  const profileFilter = { _id: patientProfileId, ...activeProfile };
  const profile = lock
    ? await PatientProfile.findOneAndUpdate(
        profileFilter,
        { $inc: { recordVersion: 1 } },
        { session },
      )
    : await PatientProfile.exists(profileFilter).session(session ?? null);
  ensure(profile);
  const now = new Date();
  const filter = {
    patientProfileId,
    doctorId: doctor._id,
    scopes: scope,
    revokedAt: { $exists: false },
    effectiveAt: { $lte: now },
    $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
  };
  ensure(
    lock
      ? await CareGrant.findOneAndUpdate(
          filter,
          { $inc: { __v: 1 } },
          { session },
        )
      : await CareGrant.exists(filter).session(session ?? null),
  );
  return doctor._id;
}

export async function clinicalData(
  kind,
  input,
  patientProfileId,
  doctorId,
  session,
) {
  const data = clinicalInput.parse(input);
  // Appointment-linked encounters are created by the appointment lifecycle.
  if (kind === 'ENCOUNTER' && data.payload.encounter?.appointmentId)
    throw denied();
  const encounterId = kind === 'VITALS' && data.payload.vitals?.encounterId;
  if (encounterId)
    ensure(
      await ClinicalRecord.exists({
        _id: safeId(encounterId),
        patientProfileId,
        kind: 'ENCOUNTER',
        $or: [{ status: 'FINALIZED' }, { doctorId, status: 'DRAFT' }],
      }).session(session),
    );
  return {
    source: data.source,
    payload: data.payload,
    paper: data.paper && {
      ...data.paper,
      encodedAt: new Date(),
      encodedBy: doctorId,
    },
  };
}

export async function readClinicalRecord(principal, profile, id) {
  const doctorId = await authorizeDoctor(
    principal,
    profile,
    'READ_CLINICAL',
    null,
  );
  const filter = {
    _id: safeId(id),
    patientProfileId: safeId(profile),
    $or: [{ status: 'FINALIZED' }, { status: 'DRAFT', doctorId }],
  };
  const record = ensure(await ClinicalRecord.findOne(filter).lean());
  const latest = record.currentRevision
    ? ensure(
        await ClinicalAmendment.findOne({
          recordId: record._id,
          version: record.currentRevision,
        }).lean(),
      )
    : null;
  return { record, latest };
}

export async function createClinicalDraft(
  principal,
  profile,
  kind,
  input,
  requestId,
) {
  const patientProfileId = safeId(profile);
  z.enum(recordKinds).parse(kind);
  return mongoose.connection.transaction(async (session) => {
    const doctorId = await authorizeDoctor(
      principal,
      profile,
      'WRITE_CLINICAL',
      session,
    );
    const data = await clinicalData(
      kind,
      input,
      patientProfileId,
      doctorId,
      session,
    );
    const [record] = await ClinicalRecord.create(
      [
        {
          patientProfileId,
          doctorId,
          kind,
          ...data,
          status: 'DRAFT',
        },
      ],
      { session },
    );
    await patientAudit(
      record.paper ? 'HISTORY_ENCODED' : 'CLINICAL_CREATED',
      'CLINICAL_RECORD',
      record._id,
      { session, actorAccountId: principal.userId, requestId },
    );
    return { id: record.id, editVersion: record.__v };
  });
}

export async function updateClinicalDraft(
  principal,
  profile,
  id,
  editVersion,
  input,
  requestId,
) {
  return mongoose.connection.transaction(async (session) => {
    const doctorId = await authorizeDoctor(
      principal,
      profile,
      'WRITE_CLINICAL',
      session,
    );
    const record = ensure(
      await ClinicalRecord.findOne({
        _id: safeId(id),
        patientProfileId: safeId(profile),
        doctorId,
        status: 'DRAFT',
        __v: z.int().nonnegative().parse(editVersion),
      }).session(session),
    );
    if (record.payload.encounter?.appointmentId) throw denied();
    if (input === null) {
      record.status = 'FINALIZED';
      record.finalizedAt = new Date();
      record.finalizedBy = doctorId;
    } else {
      const data = await clinicalData(
        record.kind,
        input,
        record.patientProfileId,
        doctorId,
        session,
      );
      if (record.paper && !data.paper)
        throw new Error('Historical provenance is required');
      if (record.paper && data.paper) {
        data.paper.encodedAt = record.paper.encodedAt;
        data.paper.encodedBy = record.paper.encodedBy;
      }
      Object.assign(record, data);
    }
    // Advance the optimistic version even if the submitted draft is unchanged.
    record.increment();
    await record.save({ session });
    await patientAudit(
      input === null ? 'CLINICAL_FINALIZED' : 'CLINICAL_UPDATED',
      'CLINICAL_RECORD',
      record._id,
      { session, actorAccountId: principal.userId, requestId },
    );
    return { id: record.id, editVersion: record.__v };
  });
}

export async function amendClinicalRecord(
  principal,
  profile,
  id,
  version,
  input,
  explanation,
  requestId,
) {
  const amendmentReason = z.string().trim().min(1).max(500).parse(explanation);
  return mongoose.connection.transaction(async (session) => {
    const doctorId = await authorizeDoctor(
      principal,
      profile,
      'WRITE_CLINICAL',
      session,
    );
    const record = ensure(
      await ClinicalRecord.findOne({
        _id: safeId(id),
        patientProfileId: safeId(profile),
        status: 'FINALIZED',
        $or: [{ kind: { $ne: 'ENCOUNTER' } }, { doctorId }],
        currentRevision: z.int().nonnegative().parse(version),
      }).session(session),
    );
    if (record.payload.encounter?.appointmentId) throw denied();
    const data = await clinicalData(
      record.kind,
      input,
      record.patientProfileId,
      doctorId,
      session,
    );
    if (record.paper && !data.paper)
      throw new Error('Historical provenance is required');
    if (record.paper && data.paper) {
      data.paper.encodedAt = record.paper.encodedAt;
      data.paper.encodedBy = record.paper.encodedBy;
    }
    const [amendment] = await ClinicalAmendment.create(
      [
        {
          recordId: record._id,
          patientProfileId: record.patientProfileId,
          doctorId,
          kind: record.kind,
          ...data,
          reason: amendmentReason,
          version: version + 1,
        },
      ],
      { session },
    );
    const result = await ClinicalRecord.updateOne(
      { _id: record._id, status: 'FINALIZED', currentRevision: version },
      { $inc: { currentRevision: 1 } },
      { session },
    );
    ensure(result.modifiedCount === 1);
    await patientAudit('CLINICAL_AMENDED', 'CLINICAL_RECORD', record._id, {
      session,
      actorAccountId: principal.userId,
      requestId,
    });
    return { id: amendment.id, version: amendment.version };
  });
}

const summaryInput = z.strictObject({
  sourceVersion: z.int().nonnegative(),
  audience: z.enum(['PATIENT', 'PATIENT_AND_GUARDIAN']).default('PATIENT'),
  summary: z.string().trim().min(1).max(5000),
  followUp: z.string().trim().max(2000).optional(),
});

export async function releasePatientSummary(
  principal,
  profile,
  encounter,
  input,
  requestId,
) {
  const { sourceVersion, summary, followUp, audience } =
    summaryInput.parse(input);
  return mongoose.connection.transaction(async (session) => {
    const doctorId = await authorizeDoctor(
      principal,
      profile,
      'RELEASE_SUMMARY',
      session,
    );
    const record = ensure(
      await ClinicalRecord.findOne({
        _id: safeId(encounter),
        patientProfileId: safeId(profile),
        kind: 'ENCOUNTER',
        status: 'FINALIZED',
        currentRevision: sourceVersion,
        doctorId,
      })
        .select('_id patientProfileId')
        .session(session),
    );
    const previous = await PatientSummary.findOne({
      encounterId: record._id,
      status: 'WITHDRAWN',
    })
      .sort({ releasedAt: -1, _id: -1 })
      .select('_id')
      .session(session);
    const [row] = await PatientSummary.create(
      [
        {
          patientProfileId: record.patientProfileId,
          encounterId: record._id,
          doctorId,
          sourceVersion,
          summary,
          followUp,
          audience,
          status: 'RELEASED',
          releasedAt: new Date(),
          previousSummaryId: previous?._id,
        },
      ],
      { session },
    );
    await patientAudit('SUMMARY_RELEASED', 'SUMMARY', row._id, {
      session,
      actorAccountId: principal.userId,
      requestId,
    });
    return { id: row.id };
  });
}

export async function withdrawPatientSummary(
  principal,
  profile,
  id,
  actionReason,
  requestId,
) {
  reason.parse(actionReason);
  return mongoose.connection.transaction(async (session) => {
    const doctorId = await authorizeDoctor(
      principal,
      profile,
      'RELEASE_SUMMARY',
      session,
    );
    const row = ensure(
      await PatientSummary.findOneAndUpdate(
        {
          _id: safeId(id),
          patientProfileId: safeId(profile),
          doctorId,
          status: 'RELEASED',
        },
        {
          $set: {
            status: 'WITHDRAWN',
            withdrawnAt: new Date(),
            withdrawnBy: doctorId,
            withdrawReason: actionReason,
          },
        },
        { session },
      ),
    );
    await patientAudit('SUMMARY_WITHDRAWN', 'SUMMARY', row._id, {
      session,
      actorAccountId: principal.userId,
      requestId,
      actionReason,
    });
  });
}

// This is an internal projection. A verified guardian policy is required before production release.
export async function readReleasedSummary(
  principal,
  profile,
  id,
  { guardianPilot = false } = {},
) {
  const patient = ensure(
    await PatientProfile.findOne({ _id: safeId(profile), ...activeProfile })
      .select('accountId dateOfBirth status')
      .lean(),
  );
  const owner = ownsProfile(principal, patient);
  if (!owner) {
    const relationship =
      principal?.role === 'PATIENT'
        ? await GuardianRelationship.findOne({
            guardianAccountId: safeId(principal.userId),
            dependentPatientProfileId: patient._id,
            status: 'APPROVED',
          }).lean()
        : null;
    ensure(
      guardianAllows(
        principal,
        relationship,
        patient,
        'RELEASED_SUMMARIES',
        guardianPilot,
        new Date(),
      ),
    );
  }
  return ensure(
    await PatientSummary.findOne({
      _id: safeId(id),
      ...releasedSummaryFilter(patient._id, !owner),
    })
      .select('summary followUp releasedAt')
      .lean(),
  );
}

export function releasedSummaryFilter(patientProfileId, guardian) {
  return {
    patientProfileId,
    status: 'RELEASED',
    ...(guardian && { audience: 'PATIENT_AND_GUARDIAN' }),
  };
}
