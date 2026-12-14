import mongoose from 'mongoose';
import { z } from 'zod';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { activeDoctorAccount, doctorEligible } from '../catalog/eligibility.js';
import { manilaDate } from '../auth/policy.js';
import { objectId } from '../auth/validation.js';
import { reason, reference, schemaOptions } from '../patients/fields.js';
import {
  date,
  exceptionConflict,
  exceptionInput,
  revision,
  weeklyInput,
} from '../scheduling/rules.js';
import {
  createException,
  createSchedule,
  overlapRange,
  ScheduleError,
  validateExceptionProposal,
  validateScheduleProposal,
} from '../scheduling/service.js';

const states = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'];
const types = ['WEEKLY', 'FULL_DAY', 'PARTIAL_DAY', 'REPLACEMENT'];
const { Schema } = mongoose;
export const proposal = z.union([
  weeklyInput.extend({ type: z.literal('WEEKLY') }),
  exceptionInput.refine((input) => input.notes === undefined),
]);
export const submission = z.strictObject({
  proposal,
  reason: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((value) => !/\p{Cc}/u.test(value.replace(/[\r\n\t]/g, ''))),
});
export const decision = z.strictObject({
  version: revision,
  confirmed: z.literal(true),
});
export const rejection = decision.extend({ reason });
const schema = new Schema(
  {
    doctorId: { ...reference('DoctorProfile'), immutable: true },
    submittedBy: { ...reference('User'), immutable: true },
    type: { type: String, required: true, enum: types, immutable: true },
    from: { type: String, required: true, immutable: true },
    until: { type: String, default: null, immutable: true },
    proposal: {
      type: Schema.Types.Mixed,
      required: true,
      immutable: true,
      validate: (input) => proposal.safeParse(input).success,
    },
    reason: {
      type: String,
      required: true,
      maxlength: 500,
      select: false,
      immutable: true,
    },
    baseRevision: { type: Number, required: true, min: 0, immutable: true },
    status: { type: String, required: true, enum: states },
    decidedBy: reference('User', false),
    decidedAt: Date,
    decisionReason: { type: String, enum: reason.options },
    resultId: Schema.Types.ObjectId,
  },
  schemaOptions,
);
schema.index({ doctorId: 1, createdAt: -1, _id: -1 });
schema.index({ status: 1, createdAt: -1, _id: -1 });
schema.index({ doctorId: 1, status: 1, from: 1 });
export const AvailabilityRequest = mongoose.model(
  'AvailabilityRequest',
  schema,
  'doctor_availability_requests',
);

const unavailable = (code = 'SCHEDULE_CONFLICT', status = 409) => {
  throw new ScheduleError(code, status);
};
const same = (a, b) => String(a) === String(b);

export function proposalsConflict(left, right) {
  if (left.type === 'WEEKLY' || right.type === 'WEEKLY') {
    return (
      left.type === right.type &&
      (!left.until || right.from <= left.until) &&
      (!right.until || left.from <= right.until)
    );
  }
  const [candidate, existing] =
    right.type === 'FULL_DAY' ? [right, left] : [left, right];
  return Boolean(
    exceptionConflict(candidate, [
      { ...existing, until: existing.until ?? existing.from },
    ]),
  );
}

export function availabilityAudit(
  ctx,
  event,
  targetReference,
  session,
  actionReason,
) {
  return AuditLog.create(
    [
      {
        eventType: 'AVAILABILITY_' + event,
        outcome: event === 'ACCESS_DENIED' ? 'DENIED' : 'SUCCESS',
        resourceType: 'AVAILABILITY_REQUEST',
        targetReference,
        actorAccountId: ctx.principal.userId,
        metadata: { role: ctx.principal.role },
        requestId: ctx.requestId,
        occurredAt: new Date(ctx.clock()),
        actionReason,
      },
    ],
    { session },
  );
}

const today = (ctx) => manilaDate(new Date(ctx.clock()));
export function checkProposal(doctorId, input, day, session) {
  return input.type === 'WEEKLY'
    ? validateScheduleProposal(doctorId, input, day, session)
    : validateExceptionProposal(doctorId, input, day, session);
}

export async function submitRequest(
  ctx,
  { proposal: input, reason: explanation },
) {
  return mongoose.connection.transaction(async (session) => {
    const doctor = await DoctorProfile.findOneAndUpdate(
      { accountId: ctx.principal.userId, archivedAt: { $exists: false } },
      { $inc: { availabilityRequestRevision: 1 } },
      { session, returnDocument: 'after', timestamps: false },
    ).select(
      'doctorId displayName professionalTitle primarySpecialtyId +licenseNumber scheduleRevision',
    );
    if (
      !doctor?.doctorId ||
      !doctor.displayName ||
      !doctor.professionalTitle ||
      !doctor.primarySpecialtyId ||
      !doctor.licenseNumber
    )
      unavailable('PROFILE_INCOMPLETE');
    if (
      !(await User.exists({
        _id: ctx.principal.userId,
        ...activeDoctorAccount,
      }).session(session))
    )
      unavailable('ACCESS_DENIED', 403);
    if ((doctor.scheduleRevision ?? 0) !== input.revision) unavailable();
    const until =
      input.type === 'WEEKLY' ? input.until : (input.until ?? input.from);
    const existing = await AvailabilityRequest.find({
      doctorId: doctor._id,
      status: 'PENDING',
      ...overlapRange(input.from, until),
    })
      .select('proposal')
      .maxTimeMS(4000)
      .session(session)
      .lean();
    if (existing.some((row) => proposalsConflict(input, row.proposal)))
      unavailable('PENDING_PROPOSAL_CONFLICT');
    await checkProposal(doctor.id, input, today(ctx), session);
    const [row] = await AvailabilityRequest.create(
      [
        {
          doctorId: doctor._id,
          submittedBy: ctx.principal.userId,
          type: input.type,
          from: input.from,
          until,
          baseRevision: input.revision,
          proposal: input,
          reason: explanation,
          status: 'PENDING',
        },
      ],
      { session },
    );
    await availabilityAudit(ctx, 'SUBMITTED', row._id, session);
    return { id: row.id };
  });
}

export function decideRequest(ctx, requestId, action, input) {
  return mongoose.connection.transaction(async (session) => {
    const withdraw = action === 'WITHDRAWN';
    const role = withdraw ? 'DOCTOR' : 'ADMIN';
    if (
      ctx.principal.role !== role ||
      !ctx.principal.mfaVerified ||
      !(await User.exists({
        _id: ctx.principal.userId,
        role,
        status: 'ACTIVE',
        mfaEnabled: true,
      }).session(session))
    )
      unavailable('ACCESS_DENIED', 403);
    const row = await AvailabilityRequest.findOne({
      _id: requestId,
      ...(withdraw && { submittedBy: ctx.principal.userId }),
    }).session(session);
    if (!row) unavailable('SCHEDULE_NOT_FOUND', 404);
    const doctor = await DoctorProfile.findById(row.doctorId)
      .select('accountId scheduleRevision scheduleReviewRequired')
      .session(session);
    if (!doctor || (withdraw && !same(doctor.accountId, ctx.principal.userId)))
      unavailable('SCHEDULE_NOT_FOUND', 404);
    if (row.status !== 'PENDING' || row.__v !== input.version) unavailable();
    // Write the request before the schedule so racing terminal decisions take the same lock.
    row.set({
      status: action,
      decidedBy: ctx.principal.userId,
      decidedAt: new Date(ctx.clock()),
      decisionReason: input.reason,
    });
    row.increment();
    await row.save({ session });
    if (action === 'APPROVED') {
      if ((doctor.scheduleRevision ?? 0) !== row.baseRevision) unavailable();
      if (
        doctor.scheduleReviewRequired ||
        !(await doctorEligible(doctor, session))
      )
        unavailable('DOCTOR_INELIGIBLE');
      const parsed = proposal.safeParse(row.proposal);
      if (
        !parsed.success ||
        parsed.data.type !== row.type ||
        parsed.data.revision !== row.baseRevision
      )
        unavailable();
      const apply = row.type === 'WEEKLY' ? createSchedule : createException;
      const result = await apply(ctx, doctor.id, parsed.data, session);
      row.resultId = result.id;
      await row.save({ session });
    }
    await availabilityAudit(ctx, action, row._id, session, input.reason);
    return { id: row.id, status: action };
  });
}

const search = z.string().trim().max(120).optional();
export const requestQuery = z
  .strictObject({
    page: z.coerce.number().int().min(1).max(999).default(1),
    search,
    type: z.enum(types).optional(),
    status: z.enum(states).optional(),
    from: date.optional(),
    until: date.optional(),
    doctor: objectId.optional(),
  })
  .refine(({ from, until }) => !from || !until || from <= until);
const oid = (id) => new mongoose.Types.ObjectId(id);
const regex = (input) => ({
  $regex: input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  $options: 'i',
});
const identity = {
  $lookup: {
    from: DoctorProfile.collection.name,
    localField: 'doctorId',
    foreignField: '_id',
    as: 'doctor',
    pipeline: [
      {
        $project: {
          displayName: 1,
          doctorId: 1,
          scheduleRevision: 1,
          scheduleReviewRequired: 1,
          archivedAt: 1,
        },
      },
    ],
  },
};
const summary = {
  type: 1,
  from: 1,
  until: 1,
  status: 1,
  createdAt: 1,
  __v: 1,
  decidedAt: 1,
  decisionReason: 1,
  doctor: { $first: '$doctor' },
};

export async function requestList(query, doctor, admin) {
  const fixed = admin ? {} : { doctorId: doctor._id };
  const range =
    query.from || query.until
      ? overlapRange(query.from ?? '1900-01-01', query.until)
      : {};
  const { page, search: term } = query;
  const [result] = await AvailabilityRequest.aggregate([
    { $match: fixed },
    {
      $facet: {
        ...(admin && {
          counts: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
        }),
        rows: [
          {
            $match: {
              ...range,
              ...(query.type && { type: query.type }),
              ...(query.status && { status: query.status }),
              ...(admin && query.doctor && { doctorId: oid(query.doctor) }),
            },
          },
          ...(admin ? [identity] : []),
          ...(term
            ? [
                {
                  $match: {
                    $or: [
                      {
                        $expr: {
                          $regexMatch: {
                            input: { $toString: '$_id' },
                            regex: regex(term).$regex,
                            options: 'i',
                          },
                        },
                      },
                      ...(admin
                        ? [
                            { 'doctor.displayName': regex(term) },
                            { 'doctor.doctorId': regex(term) },
                          ]
                        : []),
                    ],
                  },
                },
              ]
            : []),
          { $sort: { createdAt: -1, _id: -1 } },
          { $skip: (page - 1) * 20 },
          { $limit: 21 },
          {
            $project: admin
              ? summary
              : Object.fromEntries(
                  Object.entries(summary).filter(([key]) => key !== 'doctor'),
                ),
          },
        ],
      },
    },
  ]).option({ maxTimeMS: 4000 });
  return {
    page,
    hasNext: result.rows.length > 20,
    rows: result.rows.slice(0, 20),
    ...(admin && {
      counts: Object.fromEntries(
        states.map((state) => [
          state,
          result.counts.find((row) => row._id === state)?.count ?? 0,
        ]),
      ),
    }),
  };
}

export async function requestDetail(id, doctor) {
  const [row] = await AvailabilityRequest.aggregate([
    { $match: { _id: oid(id), ...(doctor && { doctorId: doctor._id }) } },
    identity,
    {
      $project: {
        ...summary,
        baseRevision: 1,
        proposal: 1,
        reason: 1,
        resultId: 1,
      },
    },
  ]).option({ maxTimeMS: 4000 });
  if (!row) unavailable('SCHEDULE_NOT_FOUND', 404);
  if (doctor) delete row.doctor;
  return row;
}
