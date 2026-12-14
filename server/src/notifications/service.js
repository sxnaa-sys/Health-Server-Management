import { createHash, randomUUID } from 'node:crypto';
import { same } from '../appointments/access.js';
import { allocateCatalogId } from '../catalog/service.js';
import { evaluateRecipient } from './authorization.js';
import { Notification, NotificationAttempt } from './models.js';
import {
  canTransition,
  checked,
  command,
  createInput,
  fail,
  finishInput,
  invalidateInput,
  reminderType,
} from './rules.js';
import {
  appendAudit,
  authoritativeEvent,
  notificationStore,
  receipt,
  sourceIsCurrent,
} from './store.js';

const logicalIdentity = (data) => ({
  sourceKind:
    data.type === reminderType ? 'REMINDER_OCCURRENCE' : 'APPOINTMENT_EVENT',
  sourceId: data.sourceEventId,
  recipientId: data.recipientId,
  type: data.type,
  channel: data.channel,
});

export function findLogicalNotification(data, session) {
  return Notification.findOne(logicalIdentity(data))
    .select('+digest +contactBinding')
    .session(session)
    .maxTimeMS(2000);
}

export async function persistLogicalNotification(
  ctx,
  data,
  appointment,
  event,
  relation,
  { session, now },
  { previous, eventContent = false, schedulerAt } = {},
) {
  const digest = createHash('sha256')
    .update(
      JSON.stringify(eventContent ? { ...data, eventContentVersion: 1 } : data),
    )
    .digest('hex');
  if (previous) {
    if (
      previous.digest !== digest ||
      !same(previous.appointmentId, appointment._id) ||
      previous.appointmentVersion !== event.appointmentChange.version
    )
      fail('NOTIFICATION_IDENTITY_CONFLICT');
    return { row: previous, replayed: true };
  }
  const placement = event.appointmentChange.current;
  const [row] = await Notification.create(
    [
      {
        ...logicalIdentity(data),
        reference: await allocateCatalogId('MH-N', session),
        appointmentReference: data.appointmentId,
        appointmentId: appointment._id,
        appointmentVersion: event.appointmentChange.version,
        patientId: data.patientId,
        recipientKind: relation.recipientKind,
        guardianId: relation.guardianId,
        language: data.language,
        template: data.template,
        ...(eventContent && { eventContentVersion: 1 }),
        ...(placement && {
          timing: { start: placement.start, end: placement.end },
        }),
        contactBinding: relation.contactBinding,
        ...(relation.requiresAccountPermission && {
          requiresAccountPermission: true,
        }),
        digest,
        status: 'PENDING',
        schedulerAt,
        createdAt: now,
        updatedAt: now,
      },
    ],
    { session },
  );
  await appendAudit(ctx, row, session, now, 'NOTIFICATION_CREATED');
  return { row, replayed: false };
}

// Server-only foundation commands. Legacy fixtures require explicit test opt-in.
export function notificationServices(
  env,
  { clock = Date.now, legacyFixtures = false } = {},
) {
  const { withTransaction, appointmentFor, eligibilityFor, findRow } =
    notificationStore(env, { clock });
  const create = async (ctx, input) => {
    const data = checked(createInput, input);
    return withTransaction(
      ctx,
      async (options) => {
        const { session, now } = options;
        const appointment = await appointmentFor(data.appointmentId, options);
        if (!same(appointment.patientId, data.patientId))
          fail('NOTIFICATION_SOURCE_UNAVAILABLE', 404);
        const event = await authoritativeEvent(data, appointment, session, now);
        if (event.appointmentChange.notificationCaptured)
          fail('NOTIFICATION_EVENT_MANAGED');
        const previous = await findLogicalNotification(data, session);
        if (!sourceIsCurrent(appointment, event, data.type))
          fail('NOTIFICATION_SOURCE_OBSOLETE');
        const relation = await evaluateRecipient(
          previous ?? { ...logicalIdentity(data), patientId: data.patientId },
          options,
        );
        if (!relation.eligible) fail('NOTIFICATION_' + relation.reason);
        const result = await persistLogicalNotification(
          ctx,
          data,
          appointment,
          event,
          relation,
          options,
          { previous },
        );
        return receipt(result.row, result.replayed);
      },
      { retryCounter: true },
    );
  };

  const recheck = async (ctx, reference) => {
    const request = checked(command.omit({ version: true }), { reference });
    return withTransaction(
      ctx,
      async (options) => {
        const row = await findRow(request.reference, options.session);
        const { eligible, reason } = await eligibilityFor(
          row,
          options,
          row.eventContentVersion === 1,
        );
        return eligible ? { eligible } : { eligible, reason };
      },
      { lock: false },
    );
  };

  // Explicit simulation records for isolated verification only. These commands
  // never resolve a destination, call a provider, poll, or schedule work.
  const mutate = async (ctx, input, operation, schema) => {
    const data = checked(schema, input);
    return withTransaction(ctx, async (options) => {
      const { session, now } = options;
      const row = await findRow(data.reference, session);
      if (row.__v !== data.version) fail('NOTIFICATION_STALE');
      if (
        row.attemptCount !== undefined ||
        (operation !== 'invalidate' && !legacyFixtures)
      )
        fail('NOTIFICATION_TRANSITION_DENIED');
      const from = row.status;
      const next = operation === 'claim' ? 'PROCESSING' : data.outcome;
      const processing = row.processing;
      if (
        from === 'PROCESSING' &&
        (!same(processing?.ownerId, ctx.principal.userId) ||
          processing.id !== data.claimId)
      )
        fail('NOTIFICATION_CLAIM_DENIED', 403);
      if (
        !canTransition(from, next, {
          interruptible: operation === 'invalidate',
        })
      )
        fail('NOTIFICATION_TRANSITION_DENIED');

      let reason = data.failureCode;
      if (operation !== 'finish' || next === 'SIMULATED') {
        const current = await eligibilityFor(
          row,
          options,
          row.eventContentVersion === 1,
        );
        if (operation === 'invalidate') {
          if (
            current.eligible ||
            (next === 'CANCELLED' && current.reason !== 'SOURCE_OBSOLETE')
          )
            fail('NOTIFICATION_TRANSITION_DENIED');
          reason = current.reason;
        } else if (!current.eligible) fail('NOTIFICATION_' + current.reason);
      }
      let attempt;
      if (operation === 'claim') {
        row.processing = {
          id: randomUUID(),
          ownerId: ctx.principal.userId,
          claimedAt: now,
          attempt: 1,
        };
        [attempt] = await NotificationAttempt.create(
          [
            {
              notificationId: row._id,
              number: row.processing.attempt,
              mode: 'simulation',
              claimId: row.processing.id,
              ownerId: ctx.principal.userId,
              startedAt: now,
              status: 'PROCESSING',
            },
          ],
          { session },
        );
      } else {
        if (processing) {
          attempt = await NotificationAttempt.findOne({
            notificationId: row._id,
            number: processing.attempt,
            claimId: processing.id,
            ownerId: processing.ownerId,
            status: 'PROCESSING',
          })
            .session(session)
            .maxTimeMS(2000);
          if (!attempt) fail('NOTIFICATION_ATTEMPT_UNAVAILABLE');
          attempt.status = next;
          attempt.finishedAt = now;
          attempt.outcomeCode = reason;
          attempt.providerReference = data.providerReference;
          await attempt.save({ session });
        }
        row.processing = undefined;
        row.finishedAt = now;
        row.reason = reason;
      }
      row.status = next;
      row.updatedAt = now;
      await row.save({ session });
      await appendAudit(ctx, row, session, now, 'NOTIFICATION_TRANSITIONED', {
        from,
        reason,
        attempt: attempt?.number,
      });
      if (attempt)
        await appendAudit(
          ctx,
          row,
          session,
          now,
          'NOTIFICATION_ATTEMPT_RECORDED',
          {
            from,
            reason,
            attempt: attempt.number,
          },
        );
      return {
        ...receipt(row),
        ...(row.processing && {
          claimId: row.processing.id,
          attempt: attempt.number,
        }),
      };
    });
  };

  return {
    create,
    recheck,
    invalidate: (ctx, input) =>
      mutate(ctx, input, 'invalidate', invalidateInput),
    ...(legacyFixtures && {
      fixtures: {
        claim: (ctx, input) => mutate(ctx, input, 'claim', command),
        finish: (ctx, input) => mutate(ctx, input, 'finish', finishInput),
      },
    }),
  };
}
