import mongoose from 'mongoose';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { ScheduleException, WeeklySchedule } from './models.js';
import { exceptionConflict, shiftDay, timezone } from './rules.js';

export class ScheduleError extends Error {
  constructor(code, status = 409) {
    super('Doctor scheduling operation unavailable.');
    this.code = code;
    this.status = status;
  }
}
const fail = (code = 'SCHEDULE_CONFLICT', status) => {
  throw new ScheduleError(code, status);
};

export function scheduleAudit(
  ctx,
  eventType,
  { doctorId, recordId, actionReason, session } = {},
) {
  return AuditLog.create(
    [
      {
        eventType,
        resourceType: 'DOCTOR_SCHEDULE',
        targetReference: doctorId,
        scheduleRecordId: recordId,
        actorAccountId: ctx.principal.userId,
        metadata: { role: ctx.principal.role },
        requestId: ctx.requestId,
        occurredAt: new Date(ctx.clock()),
        actionReason,
        outcome: eventType === 'SCHEDULE_ACCESS_DENIED' ? 'DENIED' : 'SUCCESS',
      },
    ],
    { session },
  );
}

export function overlapRange(from, until) {
  return {
    ...(until && { from: { $lte: until } }),
    $or: [{ until: null }, { until: { $gte: from } }],
  };
}

async function mutation(ctx, doctorId, revision, work, existingSession) {
  const execute = async (session) => {
    if (
      ctx.principal.role !== 'ADMIN' ||
      !ctx.principal.mfaVerified ||
      !(await User.exists({
        _id: ctx.principal.userId,
        role: 'ADMIN',
        status: 'ACTIVE',
        mfaEnabled: true,
      }).session(session))
    )
      fail('ACCESS_DENIED', 403);
    const doctor = await DoctorProfile.findOneAndUpdate(
      {
        _id: doctorId,
        archivedAt: { $exists: false },
        ...(revision === 0
          ? {
              $or: [
                { scheduleRevision: 0 },
                { scheduleRevision: { $exists: false } },
              ],
            }
          : { scheduleRevision: revision }),
      },
      { $inc: { scheduleRevision: 1 } },
      { session, returnDocument: 'after', timestamps: false },
    );
    if (!doctor) {
      const current = await DoctorProfile.findById(doctorId)
        .select('archivedAt')
        .session(session);
      if (!current) fail('SCHEDULE_NOT_FOUND', 404);
      fail(current.archivedAt ? 'DOCTOR_ARCHIVED' : 'SCHEDULE_CONFLICT');
    }
    return work(doctor, session, manilaDate(new Date(ctx.clock())));
  };
  return existingSession
    ? execute(existingSession)
    : mongoose.connection.transaction(execute);
}

export async function validateScheduleProposal(
  doctorId,
  input,
  today,
  session,
) {
  if (input.from <= today) fail('SCHEDULE_FUTURE_REQUIRED', 400);
  let replaced;
  if (input.replaces) {
    replaced = await WeeklySchedule.findOne({
      doctorId,
      _id: input.replaces.id,
      __v: input.replaces.version,
      state: { $ne: 'WITHDRAWN' },
    }).session(session);
    if (
      !replaced ||
      input.from < replaced.from ||
      (replaced.until && input.from > shiftDay(replaced.until, 1))
    )
      fail();
  }
  const range = overlapRange(input.from, input.until);
  if (
    await WeeklySchedule.exists({
      doctorId,
      state: { $ne: 'WITHDRAWN' },
      ...range,
      ...(replaced && { _id: { $ne: replaced._id } }),
    }).session(session)
  )
    fail();
  return replaced;
}

export async function validateExceptionProposal(
  doctorId,
  input,
  today,
  session,
) {
  if (input.from < today) fail('SCHEDULE_PAST_DATE', 400);
  const until = input.until ?? input.from;
  const existing = await ScheduleException.find({
    doctorId,
    from: { $lte: until },
    until: { $gte: input.from },
    $or: [
      { cancelledFrom: { $exists: false } },
      { cancelledFrom: { $gt: input.from } },
    ],
  })
    .select('from until type interval cancelledFrom')
    .session(session)
    .maxTimeMS(4000)
    .lean();
  const conflict = exceptionConflict(input, existing);
  if (conflict) fail(conflict === 'CONFLICT' ? 'SCHEDULE_CONFLICT' : conflict);
  return until;
}

export function createSchedule(ctx, doctorId, input, existingSession) {
  return mutation(
    ctx,
    doctorId,
    input.revision,
    async (_doctor, session, today) => {
      const replaced = await validateScheduleProposal(
        doctorId,
        input,
        today,
        session,
      );
      if (replaced) {
        if (replaced.originalUntil === undefined)
          replaced.originalUntil = replaced.until;
        replaced.state =
          input.from === replaced.from ? 'WITHDRAWN' : 'SUPERSEDED';
        if (replaced.state !== 'WITHDRAWN')
          replaced.until = shiftDay(input.from, -1);
        replaced.supersededAt = new Date(ctx.clock());
        replaced.supersededBy = ctx.principal.userId;
        replaced.increment();
        await replaced.save({ session });
        await scheduleAudit(ctx, 'SCHEDULE_SUPERSEDED', {
          doctorId,
          recordId: replaced._id,
          session,
        });
      }
      const [row] = await WeeklySchedule.create(
        [
          {
            doctorId,
            from: input.from,
            until: input.until,
            days: input.days,
            timezone,
            createdBy: ctx.principal.userId,
            state: 'CURRENT',
          },
        ],
        { session },
      );
      await scheduleAudit(ctx, 'SCHEDULE_CREATED', {
        doctorId,
        recordId: row._id,
        session,
      });
      return { id: row._id };
    },
    existingSession,
  );
}

export function createException(ctx, doctorId, input, existingSession) {
  return mutation(
    ctx,
    doctorId,
    input.revision,
    async (_doctor, session, today) => {
      const until = await validateExceptionProposal(
        doctorId,
        input,
        today,
        session,
      );
      const [row] = await ScheduleException.create(
        [
          {
            doctorId,
            from: input.from,
            until,
            type: input.type,
            reason: input.reason,
            notes: input.notes,
            interval: input.interval,
            hours: input.hours,
            state: 'ACTIVE',
            timezone,
            createdBy: ctx.principal.userId,
          },
        ],
        { session },
      );
      await scheduleAudit(ctx, 'SCHEDULE_EXCEPTION_CREATED', {
        doctorId,
        recordId: row._id,
        actionReason: input.reason,
        session,
      });
      return { id: row._id };
    },
    existingSession,
  );
}

export function cancelException(ctx, doctorId, exceptionId, input) {
  return mutation(
    ctx,
    doctorId,
    input.revision,
    async (_doctor, session, today) => {
      const row = await ScheduleException.findOne({
        doctorId,
        _id: exceptionId,
      }).session(session);
      if (!row) fail('SCHEDULE_NOT_FOUND', 404);
      if (
        row.__v !== input.version ||
        row.state !== 'ACTIVE' ||
        row.until <= today
      )
        fail();
      row.set({
        state: 'CANCELLED',
        cancelledFrom: row.from > today ? row.from : shiftDay(today, 1),
        cancelledAt: new Date(ctx.clock()),
        cancelledBy: ctx.principal.userId,
        cancellationReason: input.reason,
      });
      row.increment();
      await row.save({ session });
      await scheduleAudit(ctx, 'SCHEDULE_EXCEPTION_CANCELLED', {
        doctorId,
        recordId: row._id,
        actionReason: input.reason,
        session,
      });
      return { id: row._id };
    },
  );
}

export function reviewSchedule(ctx, doctorId, input) {
  return mutation(ctx, doctorId, input.revision, async (doctor, session) => {
    if (!doctor.scheduleReviewRequired) fail();
    doctor.scheduleReviewRequired = false;
    await doctor.save({ session, timestamps: false });
    await scheduleAudit(ctx, 'SCHEDULE_REVIEWED', { doctorId, session });
    return { reviewed: true };
  });
}
