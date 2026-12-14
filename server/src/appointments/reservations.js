import { DoctorProfile, User } from '../auth/models.js';
import { activeCatalog, doctorEligible } from '../catalog/eligibility.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../catalog/models.js';
import { serviceEligibility } from '../catalog/service-directory.js';
import { duration } from '../catalog/validation.js';
import { availability } from '../scheduling/queries.js';
import {
  availableDoctors,
  availableServices,
} from '../service-access/directory.js';
import { same, source } from './access.js';
import { Appointment } from './models.js';
import { acceptsWholeInterval, fail, reservationOverlap } from './rules.js';

export const serviceSource = (id, session, lock) =>
  source(
    HealthcareService,
    id,
    'serviceId name preparation categoryId durationMinutes directoryRef status archivedAt __v',
    session,
    lock,
  );

export async function publishedService(service, session) {
  if (!service || !duration.safeParse(service.durationMinutes).success)
    fail('APPOINTMENT_SERVICE_UNAVAILABLE');
  const [row] = await HealthcareService.aggregate([
    { $match: { _id: service._id } },
    ...availableServices(),
    ...serviceEligibility(),
    { $project: { deliverable: 1 } },
  ])
    .session(session)
    .option({ maxTimeMS: 5000 });
  if (!row?.deliverable) fail('APPOINTMENT_SERVICE_UNAVAILABLE');
}

export async function preferredDoctor(doctorId, serviceId, session) {
  const doctor = await source(DoctorProfile, doctorId, '_id', session, false);
  if (!doctor) fail('APPOINTMENT_DOCTOR_UNAVAILABLE');
  const [publicDoctor] = await DoctorProfile.aggregate([
    { $match: { _id: doctor._id } },
    ...availableDoctors(),
    { $project: { _id: 1 } },
  ])
    .session(session)
    .option({ maxTimeMS: 5000 });
  if (
    !publicDoctor ||
    !(await DoctorService.exists({
      doctorId,
      serviceId,
      ...activeCatalog,
    }).session(session))
  )
    fail('APPOINTMENT_DOCTOR_UNAVAILABLE');
}

const clinician = (id, session, lock) =>
  source(
    DoctorProfile,
    id,
    'accountId primarySpecialtyId scheduleRevision __v',
    session,
    lock,
  );

async function facts(doctor, service, session, lock) {
  if (
    !service ||
    service.status !== 'ACTIVE' ||
    service.archivedAt !== undefined
  )
    return { error: 'APPOINTMENT_SERVICE_UNAVAILABLE', source: 'service' };

  const category = await source(
    ServiceCategory,
    service.categoryId,
    'status archivedAt __v',
    session,
    lock,
  );
  if (category?.status !== 'ACTIVE' || category.archivedAt !== undefined)
    return { error: 'APPOINTMENT_SERVICE_UNAVAILABLE', source: 'category' };

  if (!doctor)
    return { error: 'APPOINTMENT_DOCTOR_UNAVAILABLE', source: 'doctor' };
  const account = await source(
    User,
    doctor.accountId,
    'securityVersion',
    session,
    lock,
  );
  const specialty = await source(
    Specialty,
    doctor.primarySpecialtyId,
    '__v',
    session,
    lock,
  );
  if (!account || !specialty || !(await doctorEligible(doctor, session)))
    return { error: 'APPOINTMENT_DOCTOR_UNAVAILABLE', source: 'doctor' };

  const candidates = await DoctorService.find({
    doctorId: doctor._id,
    serviceId: service._id,
    ...activeCatalog,
  })
    .select('_id')
    .limit(2)
    .session(session)
    .lean();
  if (candidates.length !== 1)
    return { error: 'APPOINTMENT_DOCTOR_UNAVAILABLE', source: 'assignment' };
  const assignment = await source(
    DoctorService,
    candidates[0]._id,
    '__v',
    session,
    lock,
  );

  return {
    baseline: {
      doctor: doctor.__v ?? 0,
      account: account.securityVersion,
      primarySpecialty: specialty.__v ?? 0,
      service: service.__v ?? 0,
      category: category.__v ?? 0,
      assignment: assignment.__v ?? 0,
      assignmentId: assignment._id,
      schedule: doctor.scheduleRevision ?? 0,
    },
  };
}

async function usable(doctorId, serviceId, range, minutes, session) {
  const calendar = await availability(
    String(doctorId),
    { from: range.date, service: String(serviceId) },
    session,
  );
  return acceptsWholeInterval(calendar.dates[0].usable, range, minutes);
}

export async function reserve(
  row,
  doctorId,
  range,
  minutes,
  { session, approval },
) {
  // A replacement coordinates with both the old and new Doctor schedules.
  let doctor;
  for (const id of [
    ...new Set(
      [doctorId, row.doctorId && String(row.doctorId)].filter(Boolean),
    ),
  ].sort()) {
    const current = await clinician(id, session, true);
    if (id === doctorId) doctor = current;
  }
  const service = await serviceSource(row.serviceId, session, true);
  const result = await facts(doctor, service, session, true);
  if (result.error) fail(result.error);
  if (approval && service.durationMinutes !== minutes)
    fail('APPOINTMENT_SERVICE_DURATION_CHANGED');
  if (!(await usable(doctorId, row.serviceId, range, minutes, session)))
    fail('APPOINTMENT_SCHEDULE_CONFLICT');

  const overlap = {
    _id: { $ne: row._id },
    ...reservationOverlap(range),
  };
  if (await Appointment.exists({ ...overlap, doctorId }).session(session))
    fail('DOCTOR_APPOINTMENT_CONFLICT');
  if (
    await Appointment.exists({ ...overlap, patientId: row.patientId }).session(
      session,
    )
  )
    fail('PATIENT_APPOINTMENT_CONFLICT');
  return result.baseline;
}

export async function assessReview(
  row,
  session,
  lock = false,
  ongoing = false,
) {
  if (row.status !== 'CONFIRMED' && !(ongoing && row.status === 'IN_PROGRESS'))
    return;
  if (row.review) return row.review.toObject?.() ?? row.review;

  const doctor = await clinician(row.doctorId, session, lock);
  const service = await serviceSource(row.serviceId, session, lock);
  const result = await facts(doctor, service, session, lock);
  if (result.error)
    return { reason: 'SOURCE_CHANGED', sources: [result.source] };
  const { baseline: observed } = result;
  const sources = Object.entries(observed)
    .filter(([key, value]) => !same(row.baseline[key], value))
    .map(([key]) => key);
  if (
    !(await usable(
      row.doctorId,
      row.serviceId,
      row.scheduled,
      row.serviceSnapshot.duration,
      session,
    ))
  )
    return {
      reason: 'AVAILABILITY_INVALID',
      sources: [...new Set([...sources, 'schedule'])],
      observed,
    };
  if (sources.length) return { reason: 'SOURCE_CHANGED', sources, observed };
}
