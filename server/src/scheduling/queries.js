import mongoose from 'mongoose';
import { z } from 'zod';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { objectId } from '../auth/validation.js';
import {
  activeCatalog,
  doctorEligibilityStages,
} from '../catalog/eligibility.js';
import {
  eligibleServiceAssignments,
  serviceStaffingEligible,
} from '../catalog/service.js';
import { DoctorService, HealthcareService } from '../catalog/models.js';
import { paging } from '../catalog/doctor-directory.js';
import { ScheduleException, WeeklySchedule } from './models.js';
import { date, evaluateDay, rangeDays, shiftDay, timezone } from './rules.js';
import { overlapRange, ScheduleError } from './service.js';

const size = 20;
export const pageQuery = z.strictObject(paging);
export const directoryQuery = z.strictObject({
  ...paging,
  search: z.string().trim().max(100).optional(),
  specialty: objectId.optional(),
  scope: z.enum(['current', 'archived']).default('current'),
  status: z.enum(['ACTIVE', 'INACTIVE', 'UNAVAILABLE']).optional(),
});
export const dailyQuery = directoryQuery
  .extend({
    date,
    service: objectId.optional(),
    serviceEligibility: z.enum(['eligible', 'ineligible']).optional(),
  })
  .refine(({ service, serviceEligibility }) => !serviceEligibility || service);
const doctorFields = {
  _id: 1,
  displayName: 1,
  doctorId: 1,
  primarySpecialty: 1,
  operationalStatus: 1,
  archivedAt: 1,
  scheduleRevision: 1,
  scheduleReviewRequired: 1,
  eligibility: 1,
};
const oid = (id) => new mongoose.Types.ObjectId(id);
const max = 5000;
async function paged(model, filter, page, fields, sort = { from: -1, _id: 1 }) {
  const rows = await model
    .find(filter)
    .select(fields)
    .sort(sort)
    .skip((page - 1) * size)
    .limit(size + 1)
    .maxTimeMS(max)
    .lean();
  return { page, size, hasNext: rows.length > size, rows: rows.slice(0, size) };
}
function directoryPipeline(query, eligibilityFilter) {
  const escaped = query.search
    ?.normalize('NFC')
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [
    {
      $match: {
        archivedAt: { $exists: query.scope === 'archived' },
        ...(query.specialty && { primarySpecialtyId: oid(query.specialty) }),
        ...(query.status && { operationalStatus: query.status }),
        ...(escaped && {
          $or: ['displayName', 'doctorId'].map((field) => ({
            [field]: { $regex: escaped, $options: 'i' },
          })),
        }),
      },
    },
    ...(eligibilityFilter ?? []),
    { $sort: { displayName: 1, _id: 1 } },
    { $skip: (query.page - 1) * size },
    { $limit: size + 1 },
    ...(!eligibilityFilter ? doctorEligibilityStages() : []),
    { $project: doctorFields },
  ];
}
const output = (rows, page) => ({
  page,
  size,
  rows: rows.slice(0, size),
  hasNext: rows.length > size,
});
export async function directory(query) {
  return output(
    await DoctorProfile.aggregate(directoryPipeline(query)).option({
      maxTimeMS: max,
    }),
    query.page,
  );
}

export async function readWindows(
  doctors,
  from,
  until,
  service,
  session,
  { rowLimit, maxTimeMS = max } = {},
) {
  if (!doctors.length) return [];
  const doctorIds = doctors.map(({ _id }) => _id);
  const filter = { doctorId: { $in: doctorIds }, ...overlapRange(from, until) };
  if (
    service &&
    !(await HealthcareService.exists({ _id: service }).session(session))
  )
    throw new ScheduleError('SCHEDULE_NOT_FOUND', 404);
  const schedules = await WeeklySchedule.find({
    ...filter,
    state: { $ne: 'WITHDRAWN' },
  })
    .select('doctorId from until days state')
    .session(session)
    .maxTimeMS(maxTimeMS)
    .limit(rowLimit ? rowLimit + 1 : 0)
    .lean();
  const exceptions = await ScheduleException.find({
    ...filter,
    $and: [
      {
        $or: [
          { cancelledFrom: { $exists: false } },
          { cancelledFrom: { $gt: from } },
        ],
      },
    ],
  })
    .select('doctorId from until type interval hours state cancelledFrom')
    .session(session)
    .maxTimeMS(maxTimeMS)
    .limit(rowLimit ? rowLimit + 1 : 0)
    .lean();
  if (rowLimit && (schedules.length > rowLimit || exceptions.length > rowLimit))
    throw new ScheduleError('AVAILABILITY_QUERY_LIMIT', 422);
  const staff = service
    ? new Set(
        (await eligibleServiceAssignments(doctorIds, service, session)).map(
          String,
        ),
      )
    : null;
  const dates = Array.from({ length: rangeDays(from, until) }, (_, i) =>
    shiftDay(from, i),
  );
  const byDoctor = (rows) => {
    const grouped = new Map();
    for (const row of rows) {
      const id = String(row.doctorId);
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id).push(row);
    }
    return grouped;
  };
  const weeklyByDoctor = byDoctor(schedules);
  const exceptionsByDoctor = byDoctor(exceptions);
  return doctors.map((doctor) => ({
    doctor,
    dates: dates.map((value) =>
      evaluateDay(
        value,
        weeklyByDoctor.get(String(doctor._id)) ?? [],
        exceptionsByDoctor.get(String(doctor._id)) ?? [],
        {
          operational: doctor.eligibility === 'ELIGIBLE',
          review: doctor.scheduleReviewRequired === true,
          service: staff
            ? doctor.eligibility === 'ELIGIBLE' && staff.has(String(doctor._id))
            : undefined,
        },
      ),
    ),
  }));
}

// Date bounds are validated at the HTTP boundary and again for reusable internal calls.
export async function availability(
  doctorId,
  { from, until = from, service },
  existingSession,
) {
  if (
    !objectId.safeParse(doctorId).success ||
    (service && !objectId.safeParse(service).success) ||
    !date.safeParse(from).success ||
    !date.safeParse(until).success ||
    rangeDays(from, until) < 1 ||
    rangeDays(from, until) > 31
  )
    throw new ScheduleError('INVALID_REQUEST', 400);
  const evaluate = async (session) => {
    const [doctor] = await DoctorProfile.aggregate([
      { $match: { _id: oid(doctorId) } },
      ...doctorEligibilityStages(),
      { $project: doctorFields },
    ])
      .session(session)
      .option({ maxTimeMS: max });
    if (!doctor) throw new ScheduleError('SCHEDULE_NOT_FOUND', 404);
    const [window] = await readWindows([doctor], from, until, service, session);
    return { ...window, timezone };
  };
  return existingSession
    ? evaluate(existingSession)
    : mongoose.connection.transaction(evaluate);
}
export async function exceptionImpact(doctorId, from, until) {
  const filter = {
    doctorId,
    type: 'PARTIAL_DAY',
    from: { $gte: from, $lte: until },
    $or: [
      { cancelledFrom: { $exists: false } },
      { $expr: { $gt: ['$cancelledFrom', '$from'] } },
    ],
  };
  const [rows, count] = await Promise.all([
    ScheduleException.find(filter)
      .select('from interval')
      .sort({ from: 1, _id: 1 })
      .limit(25)
      .maxTimeMS(max)
      .lean(),
    ScheduleException.countDocuments(filter).maxTimeMS(max),
  ]);
  return { rows, count };
}
async function serviceFilter(query, session) {
  if (!query.serviceEligibility) return undefined;
  if (!(await serviceStaffingEligible(query.service, session))) {
    return [
      ...(query.serviceEligibility === 'eligible'
        ? [{ $match: { _id: null } }]
        : []),
      ...doctorEligibilityStages(),
    ];
  }
  const assigned = { 'serviceAssignment.0': { $exists: true } };
  return [
    ...doctorEligibilityStages(),
    {
      $lookup: {
        from: DoctorService.collection.name,
        localField: '_id',
        foreignField: 'doctorId',
        as: 'serviceAssignment',
        pipeline: [
          { $match: { ...activeCatalog, serviceId: oid(query.service) } },
          { $limit: 1 },
          { $project: { _id: 1 } },
        ],
      },
    },
    {
      $match:
        query.serviceEligibility === 'eligible'
          ? { eligibility: 'ELIGIBLE', ...assigned }
          : { $nor: [{ eligibility: 'ELIGIBLE', ...assigned }] },
    },
  ];
}
export function dailyAvailability(query) {
  return mongoose.connection.transaction(async (session) => {
    const filter = await serviceFilter(query, session);
    const doctors = await DoctorProfile.aggregate(
      directoryPipeline(query, filter),
    )
      .session(session)
      .option({ maxTimeMS: max });
    const page = output(doctors, query.page);
    return {
      ...page,
      rows: await readWindows(
        page.rows,
        query.date,
        query.date,
        query.service,
        session,
      ),
      timezone,
    };
  });
}

export const scheduleHistory = (id, page) =>
  paged(
    WeeklySchedule,
    { doctorId: id },
    page,
    'from until originalUntil days state supersededAt createdAt __v',
  );
export const exceptionHistory = (id, page) =>
  paged(
    ScheduleException,
    { doctorId: id },
    page,
    'from until type state interval hours reason cancelledFrom cancellationReason __v',
  );
export const exceptionDetail = (id, exceptionId) =>
  ScheduleException.findOne({ doctorId: id, _id: exceptionId })
    .select(
      'from until type state interval hours reason cancelledFrom cancellationReason +notes',
    )
    .lean();
export async function activity(id, page) {
  const result = await paged(
    AuditLog,
    { resourceType: 'DOCTOR_SCHEDULE', targetReference: id },
    page,
    'eventType occurredAt actorAccountId actionReason scheduleRecordId',
    { occurredAt: -1, _id: -1 },
  );
  const actors = await User.find({
    _id: { $in: result.rows.map((row) => row.actorAccountId).filter(Boolean) },
  })
    .select('firstName lastName username')
    .lean();
  return {
    ...result,
    rows: result.rows.map(({ actorAccountId, ...entry }) => {
      const actor = actors.find(
        ({ _id }) => String(_id) === String(actorAccountId),
      );
      return {
        ...entry,
        actor:
          actor &&
          ([actor.firstName, actor.lastName].filter(Boolean).join(' ') ||
            actor.username),
      };
    }),
  };
}
