import { managementEnabled } from './management/config.js';
import { assessReview } from '../appointments/reservations.js';
import { AppointmentReminder } from './reminder-model.js';
import { reminderPolicy, reminderTimeReason } from './reminder-policy.js';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { AuditLog } from '../auth/models.js';
import { manilaDate } from '../auth/policy.js';
import { actor, same, source } from '../appointments/access.js';
import { availabilityDatabaseAllowed } from '../appointments/availability/service.js';
import { appointmentReadiness } from '../appointments/indexes.js';
import { Appointment } from '../appointments/models.js';
import { AppointmentError } from '../appointments/rules.js';
import { evaluateRecipient } from './authorization.js';
import {
  appointmentNotificationEventIndexesReady,
  notificationIndexesReady,
  reminderIndexesReady,
  verifyNotificationRuntimeDatabase,
} from './indexes.js';
import { Notification } from './models.js';
import { notificationMode } from './provider-contract.js';
import { eventRules, fail, NotificationError, reminderType } from './rules.js';

const notificationFields =
  'appointmentId patientId requesterId requesterKind guardianId doctorId status scheduled startedAt baseline review serviceId serviceSnapshot __v';
const systemContexts = new WeakSet();
export function eventSystemContext() {
  const ctx = Object.freeze({
    // Reserved lease owner marker only. System audit attribution omits an account.
    principal: Object.freeze({ userId: '000000000000000000000000' }),
    requestId: randomUUID(),
  });
  systemContexts.add(ctx);
  return ctx;
}
export const systemContext = (ctx) => systemContexts.has(ctx);
const unavailable = () => fail('NOTIFICATION_SOURCE_UNAVAILABLE', 404);
export const receipt = (row, replayed = false) => ({
  reference: row.reference,
  appointmentReference: row.appointmentReference,
  version: row.__v,
  status: row.status,
  replayed,
});
const sameTime = (a, b) => +a === +b;
export function sourceIsCurrent(
  appointment,
  event,
  type,
  allowUnrelatedRevisions = false,
) {
  const change = event.appointmentChange;
  if (
    appointment.status !== eventRules[type].to ||
    (allowUnrelatedRevisions
      ? (appointment.__v ?? 0) < change.version
      : (appointment.__v ?? 0) !== change.version)
  )
    return false;
  if (!change.current) return !appointment.scheduled;
  return (
    appointment.scheduled &&
    (allowUnrelatedRevisions ||
      same(appointment.doctorId, change.current.doctorId)) &&
    sameTime(appointment.scheduled.start, change.current.start) &&
    sameTime(appointment.scheduled.end, change.current.end) &&
    appointment.scheduled.date === manilaDate(change.current.start)
  );
}

export async function authoritativeEvent(row, appointment, session, now) {
  const rule = Object.hasOwn(eventRules, row.type) && eventRules[row.type];
  if (!rule) unavailable(); // A reminder cannot be created without a future occurrence authority.
  const event = await AuditLog.findOne({
    _id: row.sourceEventId ?? row.sourceId,
    eventType: row.type,
    resourceType: 'APPOINTMENT',
    targetReference: appointment._id,
    outcome: 'SUCCESS',
  })
    .select('appointmentChange occurredAt actorAccountId')
    .session(session)
    .maxTimeMS(2000)
    .lean();
  const change = event?.appointmentChange;
  const current = change?.current;
  if (
    !change ||
    !rule.from.includes(change.from) ||
    change.to !== rule.to ||
    !Number.isSafeInteger(change.version) ||
    change.version < 1 ||
    !(event.occurredAt instanceof Date && event.occurredAt <= now) ||
    (rule.to === 'CONFIRMED' && !current) ||
    (current && !(current.start < current.end))
  )
    unavailable();
  return event;
}

export async function sourceStillRelevant(appointment, event, type, options) {
  if (!sourceIsCurrent(appointment, event, type, true)) return false;
  if (
    eventRules[type].to !== 'CONFIRMED' ||
    (appointment.__v ?? 0) === event.appointmentChange.version
  )
    return true;
  return !(await AuditLog.exists({
    targetReference: appointment._id,
    resourceType: 'APPOINTMENT',
    outcome: 'SUCCESS',
    eventType: 'APPOINTMENT_RESCHEDULED',
    'appointmentChange.version': { $gt: event.appointmentChange.version },
    $or: [
      { 'appointmentChange.intervalChanged': true },
      {
        'appointmentChange.intervalChanged': { $exists: false },
        $expr: {
          $or: [
            {
              $ne: [
                '$appointmentChange.current.start',
                '$appointmentChange.previous.start',
              ],
            },
            {
              $ne: [
                '$appointmentChange.current.end',
                '$appointmentChange.previous.end',
              ],
            },
          ],
        },
      },
    ],
  })
    .session(options.session)
    .maxTimeMS(2000));
}

export function appendAudit(ctx, row, session, now, eventType, details = {}) {
  return AuditLog.create(
    [
      {
        eventType,
        resourceType: 'NOTIFICATION',
        actorAccountId: systemContext(ctx) ? undefined : ctx.principal.userId,
        targetReference: row._id,
        outcome: 'SUCCESS',
        requestId: ctx.requestId,
        occurredAt: now,
        metadata: systemContext(ctx)
          ? { system: true }
          : { role: ctx.principal.role },
        notificationChange: {
          reference: row.reference,
          appointmentReference: row.appointmentReference,
          ...(row.type === reminderType
            ? { reminderScheduleId: row.sourceId }
            : { sourceEventId: row.sourceId }),
          type: row.type,
          to: row.status,
          version: row.__v,
          template: row.eventContentVersion && row.template,
          ...details,
        },
      },
    ],
    { session },
  );
}

// Explicit operations require the current Administrator MFA proof. Automatic
// event operations use a server-created context confined to the synthetic DB.
export function notificationStore(env, { clock = Date.now } = {}) {
  const connection = mongoose.connection;
  const withTransaction = async (
    ctx,
    work,
    {
      retryCounter = false,
      lock = true,
      delivery = false,
      foundation = true,
      events = false,
      reminders = false,
    } = {},
  ) => {
    try {
      const db = connection.db;
      if (
        notificationMode(env) !== 'simulation' ||
        !env.SESSION_SECRET ||
        !availabilityDatabaseAllowed(env, db) ||
        !(await verifyNotificationRuntimeDatabase(env, db))
      )
        fail('NOTIFICATION_UNAVAILABLE', 503);
      const system = systemContext(ctx);
      if (!system && ctx?.principal?.role !== 'ADMIN')
        fail('NOTIFICATION_DENIED', 403);
      if (
        (foundation &&
          (!(await notificationIndexesReady(db, { delivery })) ||
            !(await appointmentReadiness(db)).ready)) ||
        (events && !(await appointmentNotificationEventIndexesReady(db))) ||
        (reminders && !(await reminderIndexesReady(db)))
      )
        fail('NOTIFICATION_INDEXES_REQUIRED', 503);
      const transaction = () =>
        connection.transaction(
          async (session) => {
            const now = new Date(clock());
            if (
              !system &&
              (!Number.isSafeInteger(ctx.mfaVerifiedAt) ||
                ctx.mfaVerifiedAt < 0 ||
                +now < ctx.mfaVerifiedAt ||
                +now - ctx.mfaVerifiedAt >= 300_000)
            )
              fail('NOTIFICATION_DENIED', 403);
            if (!system) await actor(ctx, session, lock, 2000);
            return work({
              session,
              now,
              lock,
              secret: env.SESSION_SECRET,
              pilot: env.GUARDIAN_REVIEW_ENABLED === 'true',
              accountPermission: managementEnabled(env),
            });
          },
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            maxCommitTimeMS: 10000,
          },
        );
      try {
        return await transaction();
      } catch (error) {
        if (
          retryCounter &&
          error.code === 11000 &&
          error.keyValue?._id === 'MH-N'
        )
          return await transaction();
        throw error;
      }
    } catch (error) {
      if (error instanceof NotificationError) throw error;
      if (error instanceof AppointmentError) fail('NOTIFICATION_DENIED', 403);
      if (error.name === 'VersionError' || error.code === 11000)
        fail('NOTIFICATION_CONFLICT');
      fail('NOTIFICATION_UNAVAILABLE', 503);
    }
  };

  async function appointmentFor(reference, options) {
    const { session, lock } = options;
    const link = await Appointment.findOne({ appointmentId: reference })
      .select('_id')
      .session(session)
      .maxTimeMS(2000)
      .lean();
    const appointment = await source(
      Appointment,
      link?._id,
      notificationFields,
      session,
      lock,
      2000,
    );
    if (!appointment || appointment.appointmentId !== reference) unavailable();
    return appointment;
  }

  async function reminderSource(schedule, appointment, options) {
    const { now, session } = options;
    const unavailable = { eligible: false, reason: 'SOURCE_OBSOLETE' };
    if (
      !schedule ||
      !same(schedule.appointmentId, appointment._id) ||
      schedule.appointmentReference !== appointment.appointmentId ||
      appointment.status !== 'CONFIRMED' ||
      appointment.startedAt
    )
      return unavailable;
    const event = await authoritativeEvent(
      {
        type: schedule.sourceType,
        sourceId: schedule.sourceEventId,
      },
      appointment,
      session,
      now,
    );
    const change = event.appointmentChange;
    if (
      !change.notificationCaptured ||
      change.version !== schedule.scheduleVersion ||
      +event.occurredAt !== +schedule.occurredAt ||
      +change.current?.start !== +schedule.start ||
      +change.current?.end !== +schedule.end ||
      !(await sourceStillRelevant(
        appointment,
        event,
        schedule.sourceType,
        options,
      ))
    )
      return unavailable;
    const reason = reminderTimeReason(schedule, now);
    if (reason) return { eligible: false, reason };
    if (
      !appointment.baseline ||
      (await assessReview(appointment, session, options.lock))
    )
      return {
        eligible: false,
        deferred: true,
        reason: 'REMINDER_REVIEW_REQUIRED',
        expiresAt: schedule.expiresAt,
      };
    return { eligible: true, event, expiresAt: schedule.expiresAt };
  }

  async function eligibilityFor(row, options, delivery = false) {
    const { session, now } = options;
    const obsolete = { eligible: false, reason: 'SOURCE_OBSOLETE' };
    try {
      const appointment = await appointmentFor(
        row.appointmentReference,
        options,
      );
      if (
        !same(row.appointmentId, appointment._id) ||
        !same(row.patientId, appointment.patientId)
      )
        return obsolete;
      if (row.type === reminderType) {
        if (!reminderPolicy(env)) fail('NOTIFICATION_UNAVAILABLE', 503);
        if (
          !(await reminderIndexesReady(connection.db)) ||
          !(await appointmentNotificationEventIndexesReady(connection.db))
        )
          fail('NOTIFICATION_INDEXES_REQUIRED', 503);
        const schedule = await AppointmentReminder.findById(row.sourceId)
          .session(session)
          .maxTimeMS(2000)
          .lean();
        if (
          !schedule ||
          schedule.status !== 'MATERIALIZED' ||
          !same(schedule.notificationId, row._id) ||
          schedule.scheduleVersion !== row.appointmentVersion ||
          !same(appointment.requesterId, row.recipientId) ||
          appointment.requesterKind !== row.recipientKind ||
          !same(appointment.guardianId, row.guardianId) ||
          +row.timing?.start !== +schedule.start ||
          +row.timing?.end !== +schedule.end
        )
          return obsolete;
        const current = await reminderSource(schedule, appointment, options);
        if (!current.eligible) return current;
        const relation = await evaluateRecipient(row, options);
        return { ...relation, expiresAt: current.expiresAt };
      }
      const event = await authoritativeEvent(row, appointment, session, now);
      const placement = event.appointmentChange.current;
      if (
        row.appointmentVersion !== event.appointmentChange.version ||
        Boolean(row.timing) !== Boolean(placement) ||
        (placement &&
          (!sameTime(row.timing.start, placement.start) ||
            !sameTime(row.timing.end, placement.end)))
      )
        return obsolete;
      if (delivery) {
        if (
          row.eventContentVersion === 1 &&
          !(await appointmentNotificationEventIndexesReady(connection.db))
        )
          fail('NOTIFICATION_INDEXES_REQUIRED', 503);
        if (!(await sourceStillRelevant(appointment, event, row.type, options)))
          return obsolete;
      } else if (!sourceIsCurrent(appointment, event, row.type))
        return obsolete;
    } catch (error) {
      if (
        error instanceof NotificationError &&
        error.code === 'NOTIFICATION_SOURCE_UNAVAILABLE'
      )
        return obsolete;
      throw error;
    }
    return evaluateRecipient(row, options);
  }

  const findRow = async (reference, session) => {
    const row = await Notification.findOne({ reference })
      .select('+contactBinding')
      .session(session)
      .maxTimeMS(2000);
    if (!row) fail('NOTIFICATION_NOT_FOUND', 404);
    return row;
  };

  return {
    withTransaction,
    appointmentFor,
    eligibilityFor,
    findRow,
    reminderSource,
  };
}
