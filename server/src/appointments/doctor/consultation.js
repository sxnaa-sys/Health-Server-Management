import { ClinicalRecord } from '../../patients/models.js';
import { authorizeDoctor } from '../../patients/clinical.js';
import { createEncounterDraft } from '../../patients/consultations.js';
import { same } from '../access.js';
import { fail } from '../rules.js';

export async function clinicalAccess(
  principal,
  row,
  session,
  write = false,
  scope = 'READ_CLINICAL',
) {
  const scopes = write ? ['READ_CLINICAL', 'WRITE_CLINICAL'] : [scope];
  try {
    for (const scope of scopes) {
      const doctor = await authorizeDoctor(
        principal,
        row.patientId,
        scope,
        session,
        { lock: write },
      );
      if (!same(doctor, row.doctorId)) return false;
    }
    return true;
  } catch (error) {
    if (error.message !== 'Patient record access denied') throw error;
    return false;
  }
}

export async function linkedConsultation(row, session) {
  const filter = {
    kind: 'ENCOUNTER',
    'payload.encounter.appointmentId': row._id,
  };
  const record = await ClinicalRecord.findOne(filter)
    .select(
      'patientProfileId doctorId status source finalizedBy finalizedAt payload.encounter.encounterSource payload.encounter.encounteredAt',
    )
    .session(session)
    .maxTimeMS(2000)
    .lean();
  if (
    record &&
    (!same(record.patientProfileId, row.patientId) ||
      !same(record.doctorId, row.doctorId) ||
      record.source !== 'CLINICIAN' ||
      record.payload.encounter.encounterSource !== 'APPOINTMENT' ||
      (record.status === 'FINALIZED' &&
        (!record.finalizedAt || !same(record.finalizedBy, row.doctorId))) ||
      !record.payload.encounter.encounteredAt)
  )
    fail('APPOINTMENT_CONSULTATION_CONFLICT');
  return record;
}

export async function beginConsultation(ctx, row, session, now) {
  const existing = await linkedConsultation(row, session);
  if (existing && existing.status !== 'DRAFT')
    fail('APPOINTMENT_CONSULTATION_CONFLICT');
  const encountered = existing?.payload.encounter.encounteredAt;
  if (encountered && (encountered < row.scheduled.start || encountered > now))
    fail('APPOINTMENT_CONSULTATION_CONFLICT');
  return (
    existing ??
    createEncounterDraft(
      ctx,
      {
        patientProfileId: row.patientId,
        doctorId: row.doctorId,
        encounterSource: 'APPOINTMENT',
        appointmentId: row._id,
        encounteredAt: now,
      },
      session,
    )
  );
}
