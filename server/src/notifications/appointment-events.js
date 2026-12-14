import { defenseEnabled } from '../config/defense.js';
import { managementEnabled } from './management/config.js';
import { planAppointmentReminders } from './reminder-processing.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { same } from '../appointments/access.js';
import { availabilityDatabaseAllowed } from '../appointments/availability/service.js';
import { fail as appointmentFail } from '../appointments/rules.js';
import { AuditLog } from '../auth/models.js';
import { evaluateRecipient } from './authorization.js';
import { notificationDelivery } from './delivery.js';
import { deliveryPolicy } from './delivery-policy.js';
import {
  appointmentNotificationEventIndexesReady,
  verifyNotificationRuntimeDatabase,
} from './indexes.js';
import { AppointmentNotificationEvent, Notification } from './models.js';
import { notificationMode } from './provider-contract.js';
import {
  channel,
  checked,
  createInput,
  eventRules,
  eventTypes,
  fail,
  identity,
  NotificationError,
  templates,
} from './rules.js';
import {
  findLogicalNotification,
  persistLogicalNotification,
} from './service.js';
import {
  authoritativeEvent,
  eventSystemContext,
  notificationStore,
  receipt,
  sourceStillRelevant,
} from './store.js';
import { eventMessage, renderAppointmentMessage } from './templates.js';

const batch = z.strictObject({ limit: z.int().positive().max(25).optional() });
const range = (placement) =>
  placement && { start: placement.start, end: placement.end };
const equalRange = (first, second) =>
  Boolean(first) === Boolean(second) &&
  (!first || (+first.start === +second.start && +first.end === +second.end));

export const intervalChanged = (previous, current) =>
  !equalRange(previous, current);
export const capturesEvent = (type, change) =>
  eventTypes.includes(type) &&
  change.actorKind === 'ADMIN' &&
  eventRules[type].from.includes(change.from) &&
  change.to === eventRules[type].to &&
  (type !== 'APPOINTMENT_RESCHEDULED' ||
    intervalChanged(change.previous, change.current));

// No application-connected database can activate this phase.
export const appointmentEventsEnabled = (env) =>
  (process.env.NODE_ENV === 'test' || defenseEnabled(env)) &&
  env.APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED === 'true' &&
  notificationMode(env) === 'simulation';

function auditEvent(ctx, event, session, now, outcome) {
  const captured = outcome === 'CAPTURED';
  return AuditLog.create(
    [
      {
        eventType: captured
          ? 'NOTIFICATION_EVENT_CAPTURED'
          : 'NOTIFICATION_EVENT_PROCESSED',
        resourceType: 'APPOINTMENT_NOTIFICATION_EVENT',
        targetReference: event._id,
        actorAccountId: captured ? event.actorId : undefined,
        requestId: ctx.requestId,
        occurredAt: now,
        outcome: outcome === 'MATERIALIZATION_FAILED' ? 'FAILURE' : 'SUCCESS',
        metadata: captured ? { role: 'ADMIN' } : { system: true },
        notificationEventOutcome: outcome,
      },
    ],
    { session },
  );
}

export async function captureAppointmentEvent(env, ctx, row, log, session) {
  const { db } = mongoose.connection;
  if (
    !appointmentEventsEnabled(env) ||
    !availabilityDatabaseAllowed(env, db) ||
    !(await verifyNotificationRuntimeDatabase(env, db)) ||
    !(await appointmentNotificationEventIndexesReady(db))
  )
    appointmentFail('APPOINTMENT_INDEXES_REQUIRED', 503);
  const change = log.appointmentChange;
  const [event] = await AppointmentNotificationEvent.create(
    [
      {
        _id: log._id,
        type: log.eventType,
        ...(managementEnabled(env) && { requiresAccountPermission: true }),
        appointmentId: row._id,
        appointmentReference: row.appointmentId,
        appointmentVersion: change.version,
        patientId: row.patientId,
        recipientId: row.requesterId,
        recipientKind: row.requesterKind,
        guardianId: row.guardianId,
        actorId: log.actorAccountId,
        occurredAt: log.occurredAt,
        previous: range(change.previous),
        current: range(change.current),
        status: 'PENDING',
        availableAt: log.occurredAt,
      },
    ],
    { session },
  );
  await auditEvent(ctx, event, session, log.occurredAt, 'CAPTURED');
  await planAppointmentReminders(env, ctx, event, session);
}

export function appointmentEventProcessing(env, { clock = Date.now } = {}) {
  const { withTransaction, appointmentFor } = notificationStore(env, { clock });
  const policy = () => deliveryPolicy(env);
  const internal = (ctx, work, config = {}) => {
    if (!appointmentEventsEnabled(env)) fail('NOTIFICATION_UNAVAILABLE', 503);
    return withTransaction(ctx, work, { ...config, events: true });
  };

  async function materialize(ctx, id) {
    try {
      return await internal(
        ctx,
        async (options) => {
          const { session, now } = options;
          const event = await AppointmentNotificationEvent.findById(id)
            .session(session)
            .maxTimeMS(2000);
          if (!event) return null;
          if (event.status === 'SUPPRESSED')
            return { status: event.status, reason: event.reason };
          if (event.status === 'MATERIALIZED') {
            const row = await Notification.findById(event.notificationId)
              .session(session)
              .maxTimeMS(2000);
            if (
              !row ||
              row.sourceId !== id ||
              !same(row.recipientId, event.recipientId) ||
              !same(row.appointmentId, event.appointmentId) ||
              row.type !== event.type ||
              row.eventContentVersion !== 1
            )
              fail('NOTIFICATION_IDENTITY_CONFLICT');
            return { status: event.status, notification: receipt(row, true) };
          }

          const finish = async (reason, row) => {
            event.status = row ? 'MATERIALIZED' : 'SUPPRESSED';
            event.completedAt = now;
            event.availableAt = undefined;
            event.reason = reason;
            event.notificationId = row?._id;
            await event.save({ session });
            await auditEvent(
              ctx,
              event,
              session,
              now,
              reason ?? 'MATERIALIZED',
            );
            return {
              status: event.status,
              ...(reason ? { reason } : { notification: receipt(row) }),
            };
          };

          // The write fence is shared with delivery and appointment mutations.
          const appointment = await appointmentFor(
            event.appointmentReference,
            options,
          );
          const current = await authoritativeEvent(
            { sourceId: id, type: event.type },
            appointment,
            session,
            now,
          );
          const change = current.appointmentChange;
          if (
            !same(appointment._id, event.appointmentId) ||
            !same(appointment.patientId, event.patientId) ||
            !same(appointment.requesterId, event.recipientId) ||
            appointment.requesterKind !== event.recipientKind ||
            !same(appointment.guardianId, event.guardianId) ||
            !same(current.actorAccountId, event.actorId) ||
            change.notificationCaptured !== true ||
            !capturesEvent(event.type, change) ||
            change.version !== event.appointmentVersion ||
            +current.occurredAt !== +event.occurredAt ||
            !equalRange(change.previous, event.previous) ||
            !equalRange(change.current, event.current)
          )
            fail('NOTIFICATION_IDENTITY_CONFLICT');

          const candidate = {
            appointmentId: event.appointmentReference,
            patientId: String(event.patientId),
            recipientId: String(event.recipientId),
            sourceEventId: id,
            type: event.type,
            channel,
            template: templates[event.type],
          };
          const previous = await findLogicalNotification(candidate, session);
          if (
            !previous &&
            !(await sourceStillRelevant(
              appointment,
              current,
              event.type,
              options,
            ))
          )
            return finish('SOURCE_OBSOLETE');
          const relation = previous
            ? undefined
            : await evaluateRecipient(
                {
                  ...event.toObject(),
                  channel,
                },
                options,
              );
          if (relation && !relation.eligible) return finish(relation.reason);
          const data = checked(createInput, {
            ...candidate,
            language: previous?.language ?? relation.language,
          });
          renderAppointmentMessage(
            {
              ...eventMessage({
                type: event.type,
                appointmentReference: event.appointmentReference,
                timing: event.current,
              }),
              template: data.template,
              language: data.language,
            },
            policy().messageLimit,
          );
          const { row } = await persistLogicalNotification(
            ctx,
            data,
            appointment,
            current,
            relation,
            options,
            { previous, eventContent: true },
          );
          return finish(undefined, row);
        },
        { retryCounter: true },
      );
    } catch (error) {
      // Failure status is never allowed to overwrite a committed terminal result.
      if (
        error instanceof NotificationError &&
        error.code !== 'NOTIFICATION_DENIED'
      ) {
        await internal(
          ctx,
          async ({ session, now }) => {
            const event = await AppointmentNotificationEvent.findOne({
              _id: id,
              status: { $in: ['PENDING', 'FAILED'] },
            })
              .session(session)
              .maxTimeMS(2000);
            if (!event) return;
            event.status = 'FAILED';
            event.reason = 'MATERIALIZATION_FAILED';
            event.availableAt = new Date(
              +now + policy().retrySeconds[0] * 1000,
            );
            await event.save({ session });
            await auditEvent(
              ctx,
              event,
              session,
              now,
              'MATERIALIZATION_FAILED',
            );
          },
          { foundation: false },
        ).catch(() => undefined);
      }
      throw error;
    }
  }

  // Intended for authenticated internal callers and development commands.
  // No HTTP endpoint is registered for event recovery.
  const authorize = (ctx) =>
    internal(ctx, () => undefined, { foundation: false, lock: false });
  return {
    async afterCommit(id) {
      if (!appointmentEventsEnabled(env)) return;
      const ctx = eventSystemContext();
      const result = await materialize(ctx, id);
      const row = result?.notification;
      if (row?.status === 'PENDING')
        await notificationDelivery(env, { clock }).process(ctx, {
          reference: row.reference,
          version: row.version,
        });
    },
    async recover(ctx, input = {}, keepGoing = () => true) {
      const { limit = policy().batchSize } = checked(batch, input);
      if (limit > policy().batchSize) fail('INVALID_NOTIFICATION_INPUT', 400);
      const ids = await internal(
        ctx,
        ({ session, now }) =>
          AppointmentNotificationEvent.find({
            availableAt: { $type: 'date', $lte: now },
          })
            .select('_id')
            .sort({ availableAt: 1, _id: 1 })
            .limit(limit)
            .session(session)
            .maxTimeMS(2000)
            .lean(),
        { foundation: false, lock: false },
      );
      const system = eventSystemContext();
      const results = [];
      for (const { _id } of ids) {
        if (!keepGoing()) break;
        try {
          results.push(await materialize(system, String(_id)));
        } catch (error) {
          if (!(error instanceof NotificationError)) throw error;
          results.push({ status: 'FAILED', code: error.code });
        }
      }
      return results;
    },
    async recoverEvent(ctx, input) {
      const id = checked(identity, input);
      await authorize(ctx);
      return materialize(eventSystemContext(), id);
    },
  };
}

// One automatic operation per process, with MongoDB as the only backlog.
// Competing commits and interruptions leave their events eligible for recovery.
let automaticProcessing = false;
export function kickAppointmentEvent(processor, id) {
  if (automaticProcessing) return;
  automaticProcessing = true;
  setImmediate(async () => {
    try {
      await processor.afterCommit(id);
    } catch {
      // A pending event, due notification or expired claim is durable.
    } finally {
      automaticProcessing = false;
    }
  });
}
