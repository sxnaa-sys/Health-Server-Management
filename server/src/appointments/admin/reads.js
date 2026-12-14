import mongoose from 'mongoose';
import {
  AuditLog,
  DoctorProfile,
  PatientProfile,
  User,
} from '../../auth/models.js';
import { manilaDate } from '../../auth/policy.js';
import { normalizeName } from '../../patients/fields.js';
import { activeCatalog } from '../../catalog/eligibility.js';
import { HealthcareService, ServiceCategory } from '../../catalog/models.js';
import { readWindows } from '../../scheduling/queries.js';
import { actor, missing, patientIsActive, patientSource } from '../access.js';
import { availabilityDatabaseAllowed } from '../availability/service.js';
import { eligibleDoctors, loadReservations } from '../availability/queries.js';
import { limits } from '../availability/rules.js';
import { Appointment } from '../models.js';
import {
  acceptsWholeInterval,
  AppointmentError,
  fail,
  future,
  interval,
  overlaps,
  reserved,
} from '../rules.js';
import { assessReview, serviceSource } from '../reservations.js';
import { activeRequester } from '../service.js';
import { calendarBounds } from './rules.js';
import { managementIndexesReady } from './indexes.js';
import { lookup, reviewStages } from './review.js';

const oid = (value) => new mongoose.Types.ObjectId(value);
const timeout = 2000;
const size = 20;
const escape = (value) => value.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&');
const timing = { $ifNull: ['$scheduled', '$requested'] };
const patientFields = {
  patientId: 1,
  firstName: 1,
  middleName: 1,
  lastName: 1,
  status: 1,
};
const get = (id, session, notes = false) =>
  Appointment.findOne({ appointmentId: id })
    .select(notes ? '+notes' : '')
    .session(session)
    .maxTimeMS(timeout);
const run = (pipeline, session) =>
  Appointment.aggregate(pipeline)
    .session(session)
    .option({ maxTimeMS: timeout });
const person = (row) =>
  row && {
    id: row.patientId,
    name: [row.firstName, row.middleName, row.lastName]
      .filter(Boolean)
      .join(' '),
    archived: row.status === 'ARCHIVED',
  };
const professional = (value) =>
  value && {
    id: value.doctorId,
    name: value.displayName,
  };
const show = (
  {
    appointmentId,
    patient,
    serviceSnapshot,
    requested,
    scheduled,
    assignedDoctorName,
    preferredDoctorName,
    preferredDoctorId,
    preferredDoctor,
    assignedDoctor,
    requesterKind,
    status,
    reviewRequired,
    createdAt,
    updatedAt,
    __v,
  },
  now,
) => ({
  appointmentId,
  patient: person(patient),
  service: { name: serviceSnapshot.name, duration: serviceSnapshot.duration },
  requested,
  scheduled,
  status,
  requesterKind,
  createdAt,
  updatedAt,
  version: __v ?? 0,
  preferred: Boolean(preferredDoctorId),
  preferredName: preferredDoctorName ?? preferredDoctor?.displayName,
  assignedName: assignedDoctorName ?? assignedDoctor?.displayName,
  reviewRequired: Boolean(reviewRequired),
  elapsed: (scheduled ?? requested).end <= now,
  started: (scheduled ?? requested).start <= now,
});
const labels = [
  lookup(PatientProfile, 'patientId', 'patient', [{ $project: patientFields }]),
  lookup(DoctorProfile, 'preferredDoctorId', 'preferredDoctor', [
    { $project: { displayName: 1 } },
  ]),
  lookup(DoctorProfile, 'doctorId', 'assignedDoctor', [
    { $project: { displayName: 1 } },
  ]),
  {
    $set: {
      patient: { $first: '$patient' },
      preferredDoctor: { $first: '$preferredDoctor' },
      assignedDoctor: { $first: '$assignedDoctor' },
    },
  },
  {
    $project: {
      _id: 0,
      appointmentId: 1,
      patient: 1,
      serviceSnapshot: 1,
      requested: 1,
      scheduled: 1,
      assignedDoctorName: 1,
      preferredDoctorName: 1,
      preferredDoctorId: 1,
      preferredDoctor: 1,
      assignedDoctor: 1,
      requesterKind: 1,
      status: 1,
      reviewRequired: 1,
      createdAt: 1,
      updatedAt: 1,
      __v: 1,
    },
  },
];

async function listFilter(query, session) {
  const status =
    query.group === 'pending'
      ? 'PENDING_APPROVAL'
      : query.group === 'review'
        ? 'CONFIRMED'
        : query.status;
  const filter = {
    ...(status && { status }),
    ...(query.service && { serviceId: oid(query.service) }),
    ...(query.preferred && { preferredDoctorId: oid(query.preferred) }),
    ...(query.doctor && { doctorId: oid(query.doctor) }),
  };
  const date = {
    ...(query.from && { $gte: query.from }),
    ...(query.until && { $lte: query.until }),
  };
  const conditions = [];
  if (Object.keys(date).length)
    conditions.push({
      $or: [
        { 'scheduled.date': date },
        { scheduled: { $exists: false }, 'requested.date': date },
      ],
    });
  if (query.search) {
    const value = query.search;
    if (/^MH-A-/i.test(value)) {
      filter.appointmentId = { $regex: '^' + escape(value.toUpperCase()) };
    } else {
      const patients = await PatientProfile.find(
        /^MH-/i.test(value)
          ? { patientId: { $regex: '^' + escape(value.toUpperCase()) } }
          : {
              $or: ['matchFull', 'matchShort', 'matchFirst', 'matchLast'].map(
                (key) => ({
                  [key]: { $regex: '^' + escape(normalizeName(value) ?? '') },
                }),
              ),
            },
      )
        .select('_id')
        .limit(501)
        .session(session)
        .maxTimeMS(timeout)
        .lean();
      if (patients.length > 500) fail('APPOINTMENT_SEARCH_TOO_BROAD', 422);
      filter.patientId = { $in: patients.map(({ _id }) => _id) };
    }
  }
  if (conditions.length) filter.$and = conditions;
  return filter;
}

async function page(query, session, now, calendar) {
  const filter = await listFilter(query, session);
  const reviewRequired =
    query.group === 'review' || query.review === 'yes'
      ? true
      : query.review === 'no'
        ? false
        : undefined;
  const sort = query.sort ?? (query.group === 'pending' ? 'oldest' : 'time');
  const order =
    sort === 'time'
      ? { 'visibleTime.start': 1, _id: 1 }
      : sort === 'oldest'
        ? { createdAt: 1, _id: 1 }
        : { createdAt: -1, _id: -1 };
  const stages = [
    { $match: filter },
    ...(reviewRequired === undefined
      ? []
      : [...reviewStages(), { $match: { reviewRequired } }]),
    ...(sort === 'time' ? [{ $set: { visibleTime: timing } }] : []),
    { $sort: order },
    {
      $facet: {
        count: [{ $count: 'total' }],
        rows: [
          { $skip: calendar ? 0 : (query.page - 1) * size },
          { $limit: calendar ? 501 : size },
          ...(reviewRequired === undefined ? reviewStages() : []),
          ...labels,
        ],
      },
    },
  ];
  const [result] = await run(stages, session);
  const total = result.count[0]?.total ?? 0;
  if (calendar && total > 500) fail('APPOINTMENT_CALENDAR_TOO_BROAD', 422);
  return {
    total,
    page: query.page,
    size,
    hasNext: !calendar && query.page < 50 && total > query.page * size,
    capped: !calendar && query.page === 50 && total > query.page * size,
    rows: result.rows.map((row) => show(row, now)),
  };
}

async function stats(session, now) {
  const today = manilaDate(now);
  const [result] = await run(
    [
      {
        $facet: {
          total: [{ $count: 'value' }],
          pending: [
            { $match: { status: 'PENDING_APPROVAL' } },
            { $count: 'value' },
          ],
          confirmed: [{ $match: { status: 'CONFIRMED' } }, { $count: 'value' }],
          today: [
            { $match: { status: { $in: reserved }, 'scheduled.date': today } },
            { $count: 'value' },
          ],
          review: [
            { $match: { status: 'CONFIRMED' } },
            ...reviewStages(),
            { $match: { reviewRequired: true } },
            { $count: 'value' },
          ],
        },
      },
    ],
    session,
  );
  return {
    date: today,
    ...Object.fromEntries(
      Object.entries(result).map(([key, rows]) => [key, rows[0]?.value ?? 0]),
    ),
  };
}

async function details(row, ctx, session, now) {
  const patient = await PatientProfile.findById(row.patientId)
    .select(patientFields)
    .session(session)
    .lean();
  const requester = await User.findById(row.requesterId)
    .select('firstName lastName')
    .session(session)
    .lean();
  const review = row.review ?? (await assessReview(row, session, false, true));
  let approvalIssue;
  if (row.status === 'PENDING_APPROVAL') {
    try {
      future(row.requested, now);
      const recipient = await patientSource(row.patientId, session, false);
      // This is informational. Only confirmation revalidates with write locks.
      await activeRequester(row, recipient, {
        session,
        now,
        pilot: ctx.pilot,
        lock: false,
      });
      const service = await serviceSource(row.serviceId, session, false);
      if (service?.durationMinutes !== row.serviceSnapshot.duration)
        fail(
          service
            ? 'APPOINTMENT_SERVICE_DURATION_CHANGED'
            : 'APPOINTMENT_SERVICE_UNAVAILABLE',
        );
    } catch (error) {
      if (!(error instanceof AppointmentError)) throw error;
      approvalIssue = error.code;
    }
  }
  const preferred = await DoctorProfile.findById(row.preferredDoctorId)
    .select('doctorId displayName')
    .session(session)
    .lean();
  const assigned = await DoctorProfile.findById(row.doctorId)
    .select('doctorId displayName')
    .session(session)
    .lean();
  await AuditLog.create(
    [
      {
        eventType: 'APPOINTMENT_ADMIN_READ',
        resourceType: 'APPOINTMENT',
        actorAccountId: ctx.principal.userId,
        targetReference: row._id,
        outcome: 'SUCCESS',
        requestId: ctx.requestId,
        occurredAt: now,
      },
    ],
    { session },
  );
  return {
    ...show(
      {
        ...row.toObject(),
        patient,
        reviewRequired: review,
        preferredDoctor: preferred,
        assignedDoctor: assigned,
      },
      now,
    ),
    requester: person(requester)?.name,
    preferredDoctor: professional(preferred),
    assignedDoctor: professional(assigned),
    assignedId: row.doctorId,
    preferredId: row.preferredDoctorId,
    reason: row.reason,
    notes: row.notes,
    publicReason: row.publicReason,
    approvalIssue,
    review: review && {
      reason: review.reason,
      sources: review.sources,
      detectedAt: review.detectedAt,
    },
  };
}

async function candidates(row, query, session, now, pilot) {
  const pending = row.status === 'PENDING_APPROVAL';
  if (!pending && row.status !== 'CONFIRMED')
    fail('INVALID_APPOINTMENT_TRANSITION');
  if (pending && query.date) fail('INVALID_APPOINTMENT_REQUEST', 400);
  const duration = row.serviceSnapshot.duration;
  const range = query.date
    ? interval(query, duration)
    : pending
      ? row.requested
      : row.scheduled;
  future(range, now);
  const patient = await patientSource(row.patientId, session, false);
  if (!patientIsActive(patient)) fail('APPOINTMENT_PATIENT_UNAVAILABLE');
  if (pending)
    await activeRequester(row, patient, { session, now, pilot, lock: false });
  const service = await HealthcareService.findOne({
    _id: row.serviceId,
    ...activeCatalog,
  })
    .select('durationMinutes categoryId')
    .session(session)
    .maxTimeMS(timeout)
    .lean();
  if (
    !service ||
    !(await ServiceCategory.exists({
      _id: service.categoryId,
      ...activeCatalog,
    })
      .session(session)
      .maxTimeMS(timeout))
  )
    fail('APPOINTMENT_SERVICE_UNAVAILABLE');
  if (pending && service.durationMinutes !== duration)
    fail('APPOINTMENT_SERVICE_DURATION_CHANGED');
  const doctors = await eligibleDoctors(row.serviceId, undefined, session, {
    staff: true,
  });
  const windows = await readWindows(
    doctors,
    range.date,
    range.date,
    undefined,
    session,
    { rowLimit: limits.rows, maxTimeMS: timeout },
  );
  const { patientBusy, reservations } = await loadReservations(
    doctors,
    row.patientId,
    range.date,
    range.date,
    session,
    pending ? undefined : row._id,
  );
  if (patientBusy.get(range.date)?.some((busy) => overlaps(busy, range)))
    fail('PATIENT_APPOINTMENT_CONFLICT');
  return {
    range,
    duration,
    candidates: windows
      .filter(
        ({ doctor, dates }) =>
          acceptsWholeInterval(dates[0].usable, range, duration) &&
          !reservations
            .get(String(doctor._id))
            ?.get(range.date)
            ?.some((busy) => overlaps(busy, range)),
      )
      .map(({ doctor }) => ({
        id: doctor._id,
        name: doctor.displayName,
        preferred: String(doctor._id) === String(row.preferredDoctorId),
      }))
      .sort(
        (a, b) =>
          Number(b.preferred) - Number(a.preferred) ||
          a.name.localeCompare(b.name) ||
          String(a.id).localeCompare(String(b.id)),
      ),
  };
}

async function activity(row, query, session) {
  const records = await AuditLog.find({
    targetReference: row._id,
    resourceType: 'APPOINTMENT',
    eventType: { $ne: 'APPOINTMENT_ADMIN_READ' },
  })
    .select('eventType actorAccountId occurredAt appointmentChange')
    .sort({ occurredAt: -1, _id: -1 })
    .skip((query.page - 1) * size)
    .limit(size + 1)
    .session(session)
    .maxTimeMS(timeout)
    .lean();
  const accounts = await User.find({
    _id: {
      $in: records.map(({ actorAccountId }) => actorAccountId).filter(Boolean),
    },
  })
    .select('firstName lastName username')
    .session(session)
    .maxTimeMS(timeout)
    .lean();
  const names = new Map(
    accounts.map((account) => [
      String(account._id),
      person(account)?.name || account.username,
    ]),
  );
  const doctorIds = records.flatMap(({ appointmentChange }) =>
    [
      appointmentChange?.previous?.doctorId,
      appointmentChange?.current?.doctorId,
    ].filter(Boolean),
  );
  const doctors = await DoctorProfile.find({ _id: { $in: doctorIds } })
    .select('displayName')
    .session(session)
    .maxTimeMS(timeout)
    .lean();
  const doctorNames = new Map(
    doctors.map(({ _id, displayName }) => [String(_id), displayName]),
  );
  return {
    page: query.page,
    hasNext: query.page < 50 && records.length > size,
    rows: records
      .slice(0, size)
      .map(
        ({
          _id,
          eventType,
          actorAccountId,
          appointmentChange,
          occurredAt,
        }) => ({
          id: _id,
          eventType,
          actor: names.get(String(actorAccountId)),
          occurredAt,
          change: appointmentChange && {
            ...appointmentChange,
            previousDoctor: doctorNames.get(
              String(appointmentChange.previous?.doctorId),
            ),
            currentDoctor: doctorNames.get(
              String(appointmentChange.current?.doctorId),
            ),
          },
        }),
      ),
  };
}

export function managementReads(env, clock) {
  async function read(ctx, work, indexed = false) {
    const db = mongoose.connection.db;
    let session;
    try {
      if (!availabilityDatabaseAllowed(env, db))
        fail('APPOINTMENTS_UNAVAILABLE', 503);
      if (indexed && !(await managementIndexesReady(db)))
        fail('APPOINTMENT_INDEXES_REQUIRED', 503);
      session = await mongoose.startSession();
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        maxCommitTimeMS: timeout,
      });
      const authenticated = await actor(ctx, session, false, timeout);
      if (authenticated.role !== 'ADMIN') fail('APPOINTMENT_DENIED', 403);
      const result = await work(session, new Date(clock()));
      await session.commitTransaction();
      await actor(ctx, undefined, false, timeout);
      return result;
    } catch (error) {
      if (error instanceof AppointmentError) throw error;
      if (error?.code === 'AVAILABILITY_QUERY_LIMIT') fail(error.code, 422);
      fail('APPOINTMENTS_UNAVAILABLE', 503);
    } finally {
      await session?.endSession().catch(() => {});
    }
  }
  return {
    stats: (ctx) => read(ctx, stats, true),
    list: (ctx, query) =>
      read(ctx, (session, now) => page(query, session, now), true),
    calendar: (ctx, query) =>
      read(
        ctx,
        async (session, now) => {
          const bounds = calendarBounds(query.date, query.view);
          const result = await page(
            {
              ...query,
              ...bounds,
              page: 1,
              status: query.status ?? {
                $in: ['PENDING_APPROVAL', ...reserved],
              },
            },
            session,
            now,
            true,
          );
          return {
            ...bounds,
            date: manilaDate(now),
            rows: result.rows,
            total: result.total,
          };
        },
        true,
      ),
    options: (ctx) =>
      read(ctx, async (session) => {
        const services = await HealthcareService.find()
          .select('name')
          .sort({ name: 1, _id: 1 })
          .limit(501)
          .session(session)
          .maxTimeMS(timeout)
          .lean();
        const doctors = await DoctorProfile.find()
          .select('displayName')
          .sort({ displayName: 1, _id: 1 })
          .limit(501)
          .session(session)
          .maxTimeMS(timeout)
          .lean();
        return {
          services: services
            .slice(0, 500)
            .map(({ _id, name }) => ({ id: _id, name })),
          doctors: doctors
            .slice(0, 500)
            .map(({ _id, displayName }) => ({ id: _id, name: displayName })),
          capped: services.length > 500 || doctors.length > 500,
        };
      }),
    appointment: (ctx, id, operation, query) =>
      read(ctx, async (session, now) => {
        const row = await get(id, session, operation === 'detail');
        if (!row) missing();
        if (operation === 'detail')
          return details(
            row,
            { ...ctx, pilot: env.GUARDIAN_REVIEW_ENABLED === 'true' },
            session,
            now,
          );
        if (operation === 'activity') return activity(row, query, session);
        return candidates(
          row,
          query,
          session,
          now,
          env.GUARDIAN_REVIEW_ENABLED === 'true',
        );
      }),
  };
}
