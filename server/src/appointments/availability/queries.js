import { DoctorProfile } from '../../auth/models.js';
import { manilaDate } from '../../auth/policy.js';
import {
  activeCatalog,
  doctorEligibilityStages,
} from '../../catalog/eligibility.js';
import { DoctorService, HealthcareService } from '../../catalog/models.js';
import { duration } from '../../catalog/validation.js';
import { toUtcInterval } from '../../scheduling/rules.js';
import {
  availableDoctors,
  availableServices,
} from '../../service-access/directory.js';
import { Appointment } from '../models.js';
import { fail, reservationOverlap } from '../rules.js';
import { checkCount, limits } from './rules.js';

const run = (model, pipeline, session) =>
  model
    .aggregate(pipeline)
    .session(session)
    .option({ maxTimeMS: limits.queryMs });

export async function publishedService(ref, session) {
  const [service] = await run(
    HealthcareService,
    [
      { $match: { directoryRef: ref } },
      ...availableServices(),
      {
        $project: {
          durationMinutes: 1,
          serviceId: 1,
          name: 1,
          preparation: 1,
          __v: 1,
        },
      },
      { $limit: 1 },
    ],
    session,
  );
  if (!service || !duration.safeParse(service.durationMinutes).success)
    fail('AVAILABILITY_SERVICE_UNAVAILABLE', 404);
  return service;
}

const safeDoctorFields = { _id: 1, displayName: 1, scheduleReviewRequired: 1 };
export async function eligibleDoctors(
  serviceId,
  preferred,
  session,
  { staff = false } = {},
) {
  if (preferred) {
    const doctors = await run(
      DoctorProfile,
      [
        { $match: { directoryRef: preferred } },
        ...availableDoctors(),
        { $project: safeDoctorFields },
        { $limit: 1 },
      ],
      session,
    );
    if (
      doctors.length &&
      (await DoctorService.exists({
        doctorId: doctors[0]._id,
        serviceId,
        ...activeCatalog,
      })
        .session(session)
        .maxTimeMS(limits.queryMs))
    ) {
      return doctors.map((doctor) => ({ ...doctor, eligibility: 'ELIGIBLE' }));
    }
    fail('AVAILABILITY_DOCTOR_UNAVAILABLE', 404);
  }
  const [result] = await run(
    DoctorService,
    [
      { $match: { serviceId, ...activeCatalog } },
      { $limit: limits.assignments + 1 },
      { $project: { doctorId: 1, _id: 0 } },
      {
        $facet: {
          assignments: [{ $count: 'count' }],
          doctors: [
            {
              $lookup: {
                from: DoctorProfile.collection.name,
                localField: 'doctorId',
                foreignField: '_id',
                as: 'doctor',
                pipeline: [
                  ...(staff
                    ? [
                        ...doctorEligibilityStages(),
                        { $match: { eligibility: 'ELIGIBLE' } },
                      ]
                    : availableDoctors()),
                  { $project: safeDoctorFields },
                ],
              },
            },
            { $unwind: '$doctor' },
            { $limit: limits.doctors + 1 },
            { $replaceWith: '$doctor' },
          ],
        },
      },
    ],
    session,
  );
  if (result.assignments[0]?.count > limits.assignments)
    fail('AVAILABILITY_QUERY_LIMIT', 422);
  const { doctors } = result;
  return checkCount(doctors, limits.doctors).map((doctor) => ({
    ...doctor,
    eligibility: 'ELIGIBLE',
  }));
}

async function busy(filter, start, end, fields, session) {
  return checkCount(
    await Appointment.find({ ...filter, ...reservationOverlap({ start, end }) })
      .select(fields)
      .limit(limits.rows + 1)
      .session(session)
      .maxTimeMS(limits.queryMs)
      .lean(),
  );
}

function addRange(days, { date, start, end }) {
  if (
    !(start instanceof Date) ||
    !(end instanceof Date) ||
    !(start < end) ||
    manilaDate(start) !== date ||
    manilaDate(new Date(+end - 1)) !== date
  )
    fail('AVAILABILITY_RETRY', 503);
  if (!days.has(date)) days.set(date, []);
  days.get(date).push({ start, end });
}

export async function loadReservations(
  doctors,
  patient,
  from,
  until,
  session,
  ownAppointment,
) {
  const { start } = toUtcInterval(from, { start: 0, end: 1440 });
  const { end } = toUtcInterval(until, { start: 0, end: 1440 });
  const fields = '-_id scheduled.date scheduled.start scheduled.end';
  const own = ownAppointment ? { _id: { $ne: ownAppointment } } : {};
  const patientBusy = new Map();
  const reservations = new Map();
  for (const { scheduled } of await busy(
    { patientId: patient, ...own },
    start,
    end,
    fields,
    session,
  ))
    addRange(patientBusy, scheduled);
  for (const { doctorId, scheduled } of await busy(
    { doctorId: { $in: doctors.map(({ _id }) => _id) }, ...own },
    start,
    end,
    fields + ' doctorId',
    session,
  )) {
    const key = String(doctorId);
    if (!reservations.has(key)) reservations.set(key, new Map());
    addRange(reservations.get(key), scheduled);
  }
  return { patientBusy, reservations };
}
