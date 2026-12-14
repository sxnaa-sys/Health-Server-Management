import mongoose from 'mongoose';
import { AuditLog, DoctorProfile, PatientProfile } from '../../auth/models.js';
import { manilaDate } from '../../auth/policy.js';
import { patientSearch } from '../../patients/directory.js';
import { shiftDay } from '../../scheduling/rules.js';
import { actor, missing } from '../access.js';
import { calendarBounds } from '../admin/rules.js';
import { lookup, reviewStages } from '../admin/review.js';
import { availabilityDatabaseAllowed } from '../availability/service.js';
import { Appointment } from '../models.js';
import { assessReview } from '../reservations.js';
import { AppointmentError, fail, reserved } from '../rules.js';
import { clinicalAccess, linkedConsultation } from './consultation.js';
import { doctorAppointmentIndexesReady } from './indexes.js';
import { doctorStates } from './rules.js';

const budget = 2000;
const size = 20;
const localStart = (date) => new Date(date + 'T00:00:00+08:00');
const span = (from, until) => ({
  ...(from && { $gte: localStart(from) }),
  ...(until && { $lt: localStart(shiftDay(until, 1)) }),
});
const matchDate = (from, until) =>
  from || until ? { 'scheduled.start': span(from, until) } : {};
const run = (pipeline, session) =>
  Appointment.aggregate(pipeline)
    .session(session)
    .option({ maxTimeMS: budget });
const patientFields = {
  _id: 0,
  patientId: 1,
  firstName: 1,
  middleName: 1,
  lastName: 1,
  suffix: 1,
};
const patientLabels = [
  lookup(PatientProfile, 'patientId', '_patient', [
    { $project: patientFields },
  ]),
  { $set: { _patient: { $first: '$_patient' } } },
  {
    $project: {
      _id: 0,
      _patient: 1,
      appointmentId: 1,
      scheduled: 1,
      status: 1,
      serviceSnapshot: 1,
      reviewRequired: 1,
      startedAt: 1,
      completedAt: 1,
    },
  },
];
const publicPatient = (patient) =>
  patient && {
    id: patient.patientId,
    name: [
      patient.firstName,
      patient.middleName,
      patient.lastName,
      patient.suffix,
    ]
      .filter(Boolean)
      .join(' '),
  };
function show(row, now) {
  return {
    appointmentId: row.appointmentId,
    patient: publicPatient(row._patient),
    service: {
      name: row.serviceSnapshot.name,
      duration: row.serviceSnapshot.duration,
    },
    scheduled: row.scheduled,
    status: row.status,
    reviewRequired: Boolean(row.reviewRequired),
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    unfinished: row.status === 'IN_PROGRESS' && row.scheduled.end <= now,
  };
}

export function doctorAppointmentReads(env, clock) {
  async function scoped(ctx, work, needsLink = false) {
    const connection = mongoose.connection;
    let session;
    try {
      if (!availabilityDatabaseAllowed(env, connection.db))
        fail('APPOINTMENTS_UNAVAILABLE', 503);
      if (
        !(await doctorAppointmentIndexesReady(
          connection.db,
          needsLink ? 'consultation' : 'directory',
        ))
      )
        fail('APPOINTMENT_INDEXES_REQUIRED', 503);
      session = await connection.startSession();
      const { result, doctorId } = await session.withTransaction(
        async () => {
          const principal = await actor(ctx, session, false, budget);
          if (principal.role !== 'DOCTOR') fail('APPOINTMENT_DENIED', 403);
          const doctor = await DoctorProfile.findOne({
            accountId: principal.userId,
            archivedAt: { $exists: false },
          })
            .select('displayName')
            .session(session)
            .maxTimeMS(budget)
            .lean();
          if (!doctor) missing();
          const match = { doctorId: doctor._id, status: { $in: doctorStates } };
          const result = await work({
            session,
            principal,
            doctor,
            match,
            now: new Date(clock()),
          });
          return { result, doctorId: doctor._id };
        },
        { readConcern: { level: 'snapshot' }, maxCommitTimeMS: budget },
      );
      const principal = await actor(ctx, null, false, budget);
      const profile = await DoctorProfile.exists({
        _id: doctorId,
        accountId: principal.userId,
        archivedAt: { $exists: false },
      }).maxTimeMS(budget);
      if (!profile) missing();
      const refs = ctx.reference
        ? [ctx.reference]
        : (result.rows?.flatMap(({ appointmentId }) =>
            appointmentId ? [appointmentId] : [],
          ) ?? []);
      if (refs.length) {
        const rows = await Appointment.find({
          doctorId,
          appointmentId: { $in: refs },
          status: { $in: doctorStates },
        })
          .select('doctorId patientId')
          .maxTimeMS(budget)
          .lean();
        if (rows.length !== refs.length) missing();
        if (result.consultation || result.canDocument || ctx.linked) {
          const row = rows[0];
          if (
            !(await clinicalAccess(principal, row, null)) ||
            (result.canDocument &&
              !(await clinicalAccess(
                principal,
                row,
                null,
                false,
                'WRITE_CLINICAL',
              )))
          )
            missing();
        }
      }
      return result;
    } catch (error) {
      if (error instanceof AppointmentError) throw error;
      fail('APPOINTMENTS_UNAVAILABLE', 503);
    } finally {
      await session?.endSession();
    }
  }

  const operationalReview = () => reviewStages(reserved);
  return {
    stats: (ctx) =>
      scoped(ctx, async ({ match, session, now }) => {
        const date = manilaDate(now);
        const [result] = await run(
          [
            { $match: match },
            {
              $facet: {
                today: [
                  { $match: matchDate(date, date) },
                  { $group: { _id: '$status', count: { $sum: 1 } } },
                ],
                review: [
                  { $match: { status: { $in: reserved } } },
                  ...operationalReview(),
                  { $match: { reviewRequired: true } },
                  { $count: 'count' },
                ],
                unfinished: [
                  {
                    $match: {
                      status: 'IN_PROGRESS',
                      'scheduled.end': { $lte: now },
                    },
                  },
                  { $count: 'count' },
                ],
              },
            },
          ],
          session,
        );
        const daily = Object.fromEntries(
          result.today.map(({ _id, count }) => [_id, count]),
        );
        return {
          date,
          today: result.today.reduce(
            (sum, row) => sum + (row._id === 'CANCELLED' ? 0 : row.count),
            0,
          ),
          confirmed: daily.CONFIRMED ?? 0,
          inProgress: daily.IN_PROGRESS ?? 0,
          completed: daily.COMPLETED ?? 0,
          review: result.review[0]?.count ?? 0,
          unfinished: result.unfinished[0]?.count ?? 0,
        };
      }),
    options: (ctx) =>
      scoped(ctx, async ({ match, session }) => {
        const rows = await run(
          [
            { $match: match },
            {
              $group: {
                _id: '$serviceId',
                name: { $first: '$serviceSnapshot.name' },
              },
            },
            { $sort: { name: 1, _id: 1 } },
            { $limit: 101 },
          ],
          session,
        );
        return {
          services: rows
            .slice(0, 100)
            .map(({ _id, name }) => ({ id: _id, name })),
          capped: rows.length > 100,
        };
      }),
    list: (ctx, query) =>
      scoped(ctx, async ({ match, session, now }) => {
        const conditions = {
          ...match,
          ...matchDate(query.from, query.until),
          ...(query.status && { status: query.status }),
          ...(query.service && {
            serviceId: new mongoose.Types.ObjectId(query.service),
          }),
        };
        const search = query.search;
        const prefix = search && /^MH-A-/i.test(search);
        if (prefix)
          conditions.appointmentId = {
            $regex: '^' + search.toUpperCase().replaceAll('.', '\\.'),
          };
        const patient = search && !prefix ? patientSearch(search) : null;
        const sort = query.sort === 'time' ? 1 : -1;
        const [result] = await run(
          [
            { $match: conditions },
            ...(patient
              ? [
                  lookup(PatientProfile, 'patientId', '_match', [
                    {
                      $match: Object.keys(patient).length
                        ? patient
                        : { _id: null },
                    },
                    { $project: { _id: 1 } },
                  ]),
                  { $match: { '_match.0': { $exists: true } } },
                ]
              : []),
            { $sort: { 'scheduled.start': sort, _id: sort } },
            ...(query.review
              ? [
                  ...operationalReview(),
                  { $match: { reviewRequired: query.review === 'yes' } },
                ]
              : []),
            {
              $facet: {
                rows: [
                  { $skip: (query.page - 1) * size },
                  { $limit: size },
                  ...(!query.review ? operationalReview() : []),
                  ...patientLabels,
                ],
                total: [{ $count: 'count' }],
              },
            },
          ],
          session,
        );
        const total = result.total[0]?.count ?? 0;
        return {
          rows: result.rows.map((row) => show(row, now)),
          total,
          page: query.page,
          hasNext: total > size * query.page && query.page < 50,
          capped: total > size * 50,
        };
      }),
    calendar: (ctx, { date, view }) =>
      scoped(ctx, async ({ match, session, now }) => {
        const range = calendarBounds(date, view);
        const rows = await run(
          [
            { $match: { ...match, ...matchDate(range.from, range.until) } },
            { $sort: { 'scheduled.start': 1, _id: 1 } },
            { $limit: 201 },
            ...operationalReview(),
            ...patientLabels,
          ],
          session,
        );
        if (rows.length > 200) fail('APPOINTMENT_SEARCH_TOO_BROAD', 422);
        return { ...range, rows: rows.map((row) => show(row, now)) };
      }),
    appointment: (ctx, reference, operation, page) =>
      scoped(
        { ...ctx, reference, linked: operation === 'consultation' },
        async ({ match, session, principal, doctor, now }) => {
          const row = await Appointment.findOne({
            ...match,
            appointmentId: reference,
          })
            .select(
              'appointmentId patientId doctorId assignedDoctorName serviceId serviceSnapshot scheduled requested status reason decision review baseline startedAt completedAt __v',
            )
            .session(session)
            .maxTimeMS(budget)
            .lean();
          if (!row) missing();
          if (operation === 'history') {
            const rows = await AuditLog.find({
              resourceType: 'APPOINTMENT',
              targetReference: row._id,
              'appointmentChange.to': { $exists: true },
            })
              .select(
                'eventType occurredAt appointmentChange.actorKind appointmentChange.from appointmentChange.to appointmentChange.previous.start appointmentChange.previous.end appointmentChange.current.start appointmentChange.current.end',
              )
              .sort({ occurredAt: -1, _id: -1 })
              .skip((page - 1) * size)
              .limit(size + 1)
              .session(session)
              .maxTimeMS(budget)
              .lean();
            return {
              rows: rows
                .slice(0, size)
                .map(({ eventType, occurredAt, appointmentChange }) => ({
                  eventType,
                  occurredAt,
                  ...appointmentChange,
                })),
              page,
              hasNext: rows.length > size && page < 50,
            };
          }
          const canRead = await clinicalAccess(principal, row, session);
          const consultation = canRead
            ? await linkedConsultation(row, session)
            : null;
          if (operation === 'consultation') {
            if (!consultation) missing();
            return { id: consultation._id, status: consultation.status };
          }
          const patient = await PatientProfile.findById(
            row.patientId,
            patientFields,
          )
            .session(session)
            .maxTimeMS(budget)
            .lean();
          const review =
            row.review ?? (await assessReview(row, session, false, true));
          const canDocument =
            canRead &&
            (await clinicalAccess(
              principal,
              row,
              session,
              false,
              'WRITE_CLINICAL',
            ));
          return {
            ...show(
              { ...row, _patient: patient, reviewRequired: !!review },
              now,
            ),
            requested: row.requested,
            doctor: row.assignedDoctorName ?? doctor.displayName,
            reason: row.reason,
            reviewReason: review?.reason,
            version: row.__v ?? 0,
            consultation: consultation && {
              id: consultation._id,
              status: consultation.status,
            },
            canDocument,
            withinInterval:
              row.scheduled.start <= now && now < row.scheduled.end,
            elapsed: row.scheduled.end <= now,
          };
        },
        operation !== 'history',
      ),
  };
}
