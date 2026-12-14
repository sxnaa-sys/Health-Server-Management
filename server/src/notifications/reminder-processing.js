import { managementEnabled } from './management/config.js';
import { captureInbox } from './management/inbox.js';
import { requireInboxCapture } from './management/store.js';
import mongoose from 'mongoose';
import { same } from '../appointments/access.js';
import { fail as appointmentFail } from '../appointments/rules.js';
import { AuditLog } from '../auth/models.js';
import { evaluateRecipient } from './authorization.js';
import { reminderIndexesReady } from './indexes.js';
import { Notification } from './models.js';
import { AppointmentReminder } from './reminder-model.js';
import {
  MAX_REMINDER_LATENESS_MINUTES,
  reminderIdentityFor,
  reminderPolicy,
  reminderWindow,
} from './reminder-policy.js';
import {
  channel,
  fail,
  NotificationError,
  reminderType,
  templates,
} from './rules.js';
import {
  findLogicalNotification,
  persistLogicalNotification,
} from './service.js';
import { notificationStore, receipt } from './store.js';
import { eventMessage, renderAppointmentMessage } from './templates.js';

function audit(ctx, row, session, now, actorAccountId) {
  return AuditLog.create(
    [
      {
        eventType: actorAccountId
          ? 'NOTIFICATION_REMINDER_PLANNED'
          : 'NOTIFICATION_REMINDER_PROCESSED',
        resourceType: 'APPOINTMENT_REMINDER',
        targetReference: row.appointmentId,
        actorAccountId,
        outcome: 'SUCCESS',
        requestId: ctx.requestId,
        occurredAt: now,
        metadata: actorAccountId ? { role: 'ADMIN' } : { system: true },
        notificationReminder: {
          id: row._id,
          status: row.status,
          reason: row.reason,
        },
      },
    ],
    { session },
  );
}

export async function requireReminderPlanning(env) {
  if (
    reminderPolicy(env) &&
    !(await reminderIndexesReady(mongoose.connection.db, { planning: true }))
  )
    appointmentFail('APPOINTMENT_INDEXES_REQUIRED', 503);
}

export async function planAppointmentReminders(env, ctx, event, session) {
  if (
    !['APPOINTMENT_CONFIRMED', 'APPOINTMENT_RESCHEDULED'].includes(event.type)
  )
    return;
  const policy = reminderPolicy(env);
  if (!policy) return;
  const { start, end } = event.current;
  const plans = policy.offsets.flatMap((offset) => {
    const window = reminderWindow(
      start,
      event.occurredAt,
      offset,
      policy.lateness,
    );
    if (!window) return [];
    return [
      {
        _id: reminderIdentityFor(event.appointmentId, event._id, offset),
        appointmentId: event.appointmentId,
        appointmentReference: event.appointmentReference,
        sourceEventId: event._id,
        sourceType: event.type,
        scheduleVersion: event.appointmentVersion,
        occurredAt: event.occurredAt,
        start,
        end,
        offset,
        lateness: policy.lateness,
        policyVersion: policy.version,
        ...(managementEnabled(env) && { inboxEligible: true }),
        ...window,
        status: 'SCHEDULED',
        availableAt: window.dueAt,
      },
    ];
  });
  if (!plans.length) return;
  // Ordered writes share the appointment transaction and never run concurrently on its session.
  const rows = await AppointmentReminder.create(plans, {
    session,
    ordered: true,
  });
  for (const row of rows)
    await audit(ctx, row, session, event.occurredAt, event.actorId);
}

export function reminderProcessing(env, { clock = Date.now } = {}) {
  const policy = reminderPolicy(env);
  const { withTransaction, appointmentFor, reminderSource } = notificationStore(
    env,
    { clock },
  );
  async function materialize(ctx, id) {
    if (!policy) fail('NOTIFICATION_UNAVAILABLE', 503);
    return withTransaction(
      ctx,
      async (options) => {
        const { session, now } = options;
        const plan = await AppointmentReminder.findById(id)
          .session(session)
          .maxTimeMS(2000);
        if (!plan) return null;
        if (plan.status === 'MATERIALIZED') {
          const row = await Notification.findById(plan.notificationId)
            .session(session)
            .maxTimeMS(2000);
          if (
            !row ||
            row.type !== reminderType ||
            row.sourceId !== plan._id ||
            !same(row.appointmentId, plan.appointmentId) ||
            row.appointmentVersion !== plan.scheduleVersion ||
            +row.timing?.start !== +plan.start ||
            +row.timing?.end !== +plan.end
          )
            fail('NOTIFICATION_IDENTITY_CONFLICT');
          return { status: plan.status, notification: receipt(row, true) };
        }
        if (!plan.availableAt || plan.availableAt > now)
          return { status: plan.status };
        const appointment = await appointmentFor(
          plan.appointmentReference,
          options,
        );
        const current = await reminderSource(plan, appointment, options);
        const finish = async (status, reason, row) => {
          plan.status = status;
          plan.reason = reason;
          plan.availableAt =
            status === 'BLOCKED'
              ? new Date(Math.min(+now + policy.intervalMs, +plan.expiresAt))
              : undefined;
          plan.completedAt = plan.availableAt ? undefined : now;
          plan.notificationId = row?._id;
          await plan.save({ session });
          await audit(ctx, plan, session, now);
          return {
            status,
            ...(reason && { reason }),
            ...(row && { notification: receipt(row) }),
          };
        };
        if (!current.eligible) {
          if (current.deferred) return finish('BLOCKED', current.reason);
          if (current.reason === 'REMINDER_EXPIRED')
            return finish('EXPIRED', current.reason);
          if (current.reason === 'REMINDER_NOT_DUE')
            return { status: plan.status };
          return finish('CANCELLED', current.reason);
        }
        if (plan.inboxEligible && managementEnabled(env)) {
          await requireInboxCapture(env);
          await captureInbox(
            appointment,
            {
              id: plan._id,
              type: reminderType,
              version: plan.scheduleVersion,
              placement: plan,
              occurredAt: plan.dueAt,
            },
            options,
          );
        }
        const candidate = {
          appointmentId: appointment.appointmentId,
          patientId: String(appointment.patientId),
          recipientId: String(appointment.requesterId),
          sourceEventId: plan._id,
          type: reminderType,
          channel,
          template: templates[reminderType],
        };
        const previous = await findLogicalNotification(candidate, session);
        const relation = await evaluateRecipient(
          {
            ...candidate,
            requiresAccountPermission: plan.inboxEligible,
            recipientKind: appointment.requesterKind,
            guardianId: appointment.guardianId,
            contactBinding: previous?.contactBinding,
          },
          options,
        );
        if (!relation.eligible) return finish('SUPPRESSED', relation.reason);
        const data = {
          ...candidate,
          language: previous?.language ?? relation.language,
        };
        renderAppointmentMessage(
          {
            ...eventMessage({
              ...data,
              appointmentReference: data.appointmentId,
              timing: plan,
            }),
            template: data.template,
            language: data.language,
          },
          policy.messageLimit,
        );
        const { row } = await persistLogicalNotification(
          ctx,
          data,
          appointment,
          current.event,
          relation,
          options,
          {
            previous,
            eventContent: true,
            schedulerAt: plan.dueAt,
          },
        );
        return finish('MATERIALIZED', undefined, row);
      },
      { retryCounter: true, reminders: true, events: true },
    );
  }

  async function processDue(ctx, keepGoing, expired = false) {
    if (!policy) fail('NOTIFICATION_UNAVAILABLE', 503);
    const rows = await withTransaction(
      ctx,
      ({ session, now }) => {
        const filter = expired
          ? { availableAt: { $type: 'date' }, expiresAt: { $lte: now } }
          : {
              // A reminder cannot remain valid beyond the policy ceiling, including
              // schedules planned under an earlier configured tolerance.
              availableAt: {
                $type: 'date',
                $gt: new Date(+now - MAX_REMINDER_LATENESS_MINUTES * 60_000),
                $lte: now,
              },
              expiresAt: { $gt: now },
            };
        return AppointmentReminder.find(filter)
          .select('_id')
          .sort(expired ? { expiresAt: 1, _id: 1 } : { availableAt: 1, _id: 1 })
          .limit(policy.batchSize)
          .session(session)
          .maxTimeMS(2000)
          .lean();
      },
      { lock: false, foundation: false, reminders: true, events: true },
    );
    const results = [];
    for (const row of rows) {
      if (!keepGoing()) break;
      try {
        results.push(await materialize(ctx, row._id));
      } catch (error) {
        if (!(error instanceof NotificationError)) throw error;
        results.push({ code: error.code });
      }
    }
    return results;
  }

  return { processDue, materialize };
}
