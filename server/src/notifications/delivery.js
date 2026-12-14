import { reminderPolicy } from './reminder-policy.js';
import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { same, source } from '../appointments/access.js';
import { deliveryPolicy, retryAt } from './delivery-policy.js';
import { Notification, NotificationAttempt } from './models.js';
import {
  canTransition,
  checked,
  command,
  fail,
  NotificationError,
  reminderType,
  uid,
} from './rules.js';
import {
  prepareSimulation,
  scenarioInput,
  simulationMessage,
} from './simulator.js';
import { appendAudit, notificationStore, receipt } from './store.js';
import { eventMessage, renderAppointmentMessage } from './templates.js';

const execution = command.extend({ claimId: uid, attempt: z.int().positive() });
const batch = z.strictObject({ limit: z.int().positive().max(25).optional() });
const referenceInput = command.pick({ reference: true });
const expired = (processing, now) =>
  processing?.leaseUntil instanceof Date && processing.leaseUntil <= now;

function ownership(ctx, data, row, now) {
  const current = row.processing;
  if (
    row.status !== 'PROCESSING' ||
    !current ||
    !same(current.ownerId, ctx.principal.userId) ||
    current.id !== data.claimId ||
    current.attempt !== data.attempt ||
    row.__v !== data.version ||
    !(current.leaseUntil instanceof Date && current.leaseUntil > now)
  )
    fail('NOTIFICATION_CLAIM_DENIED', 403);
}
function version(row, input) {
  if (row.__v !== input.version) fail('NOTIFICATION_STALE');
}

function claimView(row) {
  return {
    ...receipt(row),
    claimId: row.processing.id,
    attempt: row.processing.attempt,
    leaseUntil: row.processing.leaseUntil,
  };
}

const simulationView = (attempt, replayed) => ({
  attempt: attempt.number,
  outcome: attempt.simulationReceipt.outcome,
  simulatedReference: attempt.simulationReceipt.reference,
  executedAt: attempt.simulationReceipt.executedAt,
  replayed,
});

function plan(row, attempt, options, scenario, policy) {
  // Derive a synthetic token from internal references, never from a destination
  // supplied by the caller or by copying any part of the mobile number.
  const token =
    'fixture_' +
    createHmac('sha256', options.secret)
      .update(
        JSON.stringify([
          'manito-simulation-destination',
          String(row.recipientId),
          row.contactBinding,
        ]),
      )
      .digest('hex')
      .slice(0, 32);
  return prepareSimulation(
    {
      reference: row.reference,
      claimId: row.processing?.id ?? attempt.claimId,
      attempt: attempt.number,
      attemptId: String(attempt._id),
      mode: attempt.mode,
      destination: { kind: 'synthetic', token },
      message: { template: row.template, language: row.language },
    },
    scenario,
    policy,
    row.eventContentVersion === 1 ? eventMessage(row) : undefined,
  );
}

async function attemptFor(row, session, processing = true) {
  const number = processing ? row.processing?.attempt : row.attemptCount;
  if (!number) fail('NOTIFICATION_ATTEMPT_UNAVAILABLE');
  const attempt = await NotificationAttempt.findOne({
    notificationId: row._id,
    number,
  })
    .session(session)
    .maxTimeMS(2000);
  if (
    !attempt ||
    attempt.mode !== 'simulation' ||
    number !== row.attemptCount ||
    (processing && attempt.status !== 'PROCESSING')
  )
    fail('NOTIFICATION_ATTEMPT_UNAVAILABLE');
  if (
    attempt.simulationReceipt &&
    attempt.simulationReceipt.reference !== 'sim_00000000' + String(attempt._id)
  )
    fail('NOTIFICATION_RECEIPT_CONFLICT');
  return attempt;
}

function setClaim(row, ctx, now, policy, attempt) {
  row.processing = {
    id: randomUUID(),
    ownerId: ctx.principal.userId,
    claimedAt: now,
    leaseUntil: new Date(+now + policy.leaseSeconds * 1000),
    attempt,
  };
  row.updatedAt = now;
}

async function close(ctx, row, attempt, options, outcome) {
  const { session, now } = options;
  const from = row.status;
  if (attempt) {
    attempt.status = outcome.attemptStatus ?? outcome.status;
    attempt.outcomeCode = outcome.attemptReason ?? outcome.reason;
    attempt.finishedAt = now;
    attempt.providerReference = outcome.providerReference;
    await attempt.save({ session });
  }
  row.status = outcome.status;
  row.processing = undefined;
  row.finishedAt = now;
  row.updatedAt = now;
  row.reason = outcome.reason;
  row.nextAttemptAt = outcome.nextAttemptAt;
  row.schedulerAt =
    row.type === reminderType && row.nextAttemptAt
      ? (outcome.schedulerAt ?? row.nextAttemptAt)
      : undefined;
  await row.save({ session });
  const details = {
    from,
    reason: row.reason,
    attempt: attempt?.number,
    nextAttemptAt: row.nextAttemptAt,
  };
  await appendAudit(
    ctx,
    row,
    session,
    now,
    'NOTIFICATION_TRANSITIONED',
    details,
  );
  if (attempt)
    await appendAudit(
      ctx,
      row,
      session,
      now,
      'NOTIFICATION_ATTEMPT_RECORDED',
      details,
    );
  return {
    ...receipt(row),
    ...(attempt && { attempt: attempt.number }),
    ...(row.reason && { reason: row.reason }),
    ...(row.nextAttemptAt && { nextAttemptAt: row.nextAttemptAt }),
    ...(attempt?.simulationReceipt && {
      outcome: attempt.simulationReceipt.outcome,
    }),
  };
}

// This service has no transport, polling loop, external provider, or public
// entry point. Choosing a scenario is a trusted harness construction option.
export function notificationDelivery(env, { clock = Date.now, scenario } = {}) {
  const selected = checked(scenarioInput, scenario);
  const policy = deliveryPolicy(env);
  const { withTransaction, findRow, eligibilityFor } = notificationStore(env, {
    clock,
  });
  const transact = (ctx, work, lock = true) =>
    withTransaction(ctx, work, { delivery: true, lock });

  const eligibility = (row, options) => eligibilityFor(row, options, true);
  const deferredUntil = (now, expiry) =>
    new Date(Math.min(+now + reminderPolicy(env).intervalMs, +expiry));

  async function defer(ctx, row, current, { now, session }) {
    if (row.status !== 'PROCESSING') {
      row.schedulerAt = new Date(
        Math.max(
          +deferredUntil(now, current.expiresAt),
          +(row.nextAttemptAt ?? 0),
        ),
      );
      await row.save({ session });
      await appendAudit(
        ctx,
        row,
        session,
        now,
        'NOTIFICATION_REMINDER_DEFERRED',
        {
          from: row.status,
          nextAttemptAt: row.schedulerAt,
        },
      );
    }
    return { ...receipt(row), deferred: true, reason: current.reason };
  }

  function outcomeTime(row, options) {
    const now = new Date(clock());
    if (!(row.processing.leaseUntil > now))
      fail('NOTIFICATION_CLAIM_DENIED', 403);
    return { ...options, now };
  }

  async function settleReceipt(ctx, row, attempt, options) {
    const durable = attempt.simulationReceipt;
    if (!durable) fail('NOTIFICATION_RECEIPT_REQUIRED');
    if (durable.outcome === 'SIMULATED') {
      return close(ctx, row, attempt, outcomeTime(row, options), {
        status: 'SIMULATED',
        providerReference: durable.reference,
      });
    }
    let schedulerAt;
    const due = retryAt(policy, attempt.number, durable, durable.executedAt);
    if (due) {
      const current = await eligibility(row, options);
      if (
        (!current.eligible && !current.deferred) ||
        (current.expiresAt && due >= current.expiresAt)
      )
        return close(ctx, row, attempt, outcomeTime(row, options), {
          status: 'SUPPRESSED',
          reason:
            current.expiresAt && due >= current.expiresAt
              ? 'REMINDER_EXPIRED'
              : current.reason,
          attemptStatus: 'FAILED',
          attemptReason: durable.failureCode,
        });
      if (current.deferred)
        schedulerAt = new Date(
          Math.max(+due, +deferredUntil(options.now, current.expiresAt)),
        );
    }
    return close(ctx, row, attempt, outcomeTime(row, options), {
      status: 'FAILED',
      reason: durable.failureCode,
      nextAttemptAt: due,
      schedulerAt,
    });
  }

  const take = async (ctx, input, replay = false) => {
    const data = checked(command, input);
    return transact(ctx, async (options) => {
      const { session, now } = options;
      const row = await findRow(data.reference, session);
      if (replay && row.status === 'SIMULATED' && row.attemptCount) {
        const attempt = await attemptFor(row, session, false);
        if (
          !attempt.simulationReceipt ||
          plan(row, attempt, options, selected, policy).digest !==
            attempt.simulationReceipt.digest
        )
          fail('NOTIFICATION_RECEIPT_CONFLICT');
        return { ...receipt(row, true), ...simulationView(attempt, true) };
      }
      version(row, data);
      const from = row.status;
      const retryable = from === 'FAILED' && row.nextAttemptAt instanceof Date;
      if (!canTransition(from, 'PROCESSING', { retryable }))
        fail('NOTIFICATION_TRANSITION_DENIED');
      if (retryable && row.nextAttemptAt > now)
        fail('NOTIFICATION_RETRY_NOT_DUE');
      const current = await eligibility(row, options);
      if (current.deferred) return defer(ctx, row, current, options);
      if (current.reason === 'REMINDER_NOT_DUE')
        fail('NOTIFICATION_RETRY_NOT_DUE');
      if (!current.eligible)
        return close(ctx, row, null, options, {
          status: 'SUPPRESSED',
          reason: current.reason,
        });
      if (retryable) {
        const previous = await attemptFor(row, session, false);
        if (
          previous.status !== 'FAILED' ||
          !previous.simulationReceipt ||
          !retryAt(
            policy,
            previous.number,
            previous.simulationReceipt,
            previous.simulationReceipt.executedAt,
          )
        ) {
          if (
            previous.status === 'FAILED' &&
            previous.number >= policy.maxAttempts
          )
            return close(ctx, row, null, options, {
              status: 'FAILED',
              reason: row.reason,
            });
          fail('NOTIFICATION_ATTEMPT_UNAVAILABLE');
        }
      }
      simulationMessage(row.language, policy.messageLimit);
      const number = (row.attemptCount ?? 0) + 1;
      if (number > policy.maxAttempts) fail('NOTIFICATION_ATTEMPT_LIMIT');
      setClaim(row, ctx, now, policy, number);
      row.attemptCount = number;
      row.status = 'PROCESSING';
      row.finishedAt = undefined;
      row.nextAttemptAt = undefined;
      row.schedulerAt = undefined;
      row.reason = undefined;
      await row.save({ session });
      await NotificationAttempt.create(
        [
          {
            notificationId: row._id,
            number,
            mode: 'simulation',
            ownerId: row.processing.ownerId,
            claimId: row.processing.id,
            startedAt: now,
            status: 'PROCESSING',
          },
        ],
        { session },
      );
      await appendAudit(ctx, row, session, now, 'NOTIFICATION_TRANSITIONED', {
        from,
        attempt: number,
      });
      await appendAudit(
        ctx,
        row,
        session,
        now,
        'NOTIFICATION_ATTEMPT_RECORDED',
        { from, attempt: number },
      );
      return claimView(row);
    });
  };

  const execute = async (ctx, input) => {
    const data = checked(execution, input);
    return transact(ctx, async (options) => {
      const { session, now } = options;
      const row = await findRow(data.reference, session);
      ownership(ctx, data, row, now);
      const attempt = await attemptFor(row, session);
      const prepared = plan(row, attempt, options, selected, policy);
      if (attempt.simulationReceipt) {
        if (attempt.simulationReceipt.digest !== prepared.digest)
          fail('NOTIFICATION_RECEIPT_CONFLICT');
        return simulationView(attempt, true);
      }
      const current = await eligibility(row, options);
      if (current.deferred) return defer(ctx, row, current, options);
      if (current.reason === 'REMINDER_NOT_DUE')
        fail('NOTIFICATION_RETRY_NOT_DUE');
      if (!current.eligible)
        return close(ctx, row, attempt, outcomeTime(row, options), {
          status: 'SUPPRESSED',
          reason: current.reason,
        });
      // A write to the same parent as lease/claim changes creates a conflict
      // with competing recovery while keeping the active claim version stable.
      await source(Notification, row._id, '_id', session, true);
      const executionOptions = outcomeTime(row, options);
      const executedAt = executionOptions.now;
      if (current.expiresAt && executedAt >= current.expiresAt)
        return close(ctx, row, attempt, executionOptions, {
          status: 'SUPPRESSED',
          reason: 'REMINDER_EXPIRED',
        });
      const { outcome, failureCode } = prepared.deliver();
      attempt.simulationReceipt = {
        digest: prepared.digest,
        reference: prepared.reference,
        outcome,
        failureCode,
        executedAt,
      };
      await attempt.save({ session });
      await appendAudit(
        ctx,
        row,
        session,
        now,
        'NOTIFICATION_SIMULATION_RECORDED',
        {
          from: row.status,
          attempt: attempt.number,
          reason: failureCode,
        },
      );
      return simulationView(attempt, false);
    });
  };

  const settle = async (ctx, input) => {
    const data = checked(execution, input);
    return transact(ctx, async (options) => {
      const row = await findRow(data.reference, options.session);
      ownership(ctx, data, row, options.now);
      const attempt = await attemptFor(row, options.session);
      return settleReceipt(ctx, row, attempt, options);
    });
  };

  const recover = async (ctx, input) => {
    const data = checked(command, input);
    return transact(ctx, async (options) => {
      const { session, now } = options;
      const row = await findRow(data.reference, session);
      version(row, data);
      if (row.status !== 'PROCESSING' || !expired(row.processing, now))
        fail('NOTIFICATION_RECOVERY_UNAVAILABLE');
      const attempt = await attemptFor(row, session);
      let blocked;
      if (!attempt.simulationReceipt) {
        const current = await eligibility(row, options);
        blocked = current.deferred && current;
        if (current.reason === 'REMINDER_NOT_DUE')
          fail('NOTIFICATION_RETRY_NOT_DUE');
        if (!current.eligible && !blocked)
          return close(ctx, row, attempt, options, {
            status: 'SUPPRESSED',
            reason: current.reason,
          });
      }
      setClaim(row, ctx, now, policy, attempt.number);
      await row.save({ session });
      await appendAudit(
        ctx,
        row,
        session,
        now,
        'NOTIFICATION_CLAIM_RECOVERED',
        {
          from: 'PROCESSING',
          attempt: attempt.number,
        },
      );
      if (attempt.simulationReceipt)
        return settleReceipt(ctx, row, attempt, options);
      if (blocked) return defer(ctx, row, blocked, options);
      return claimView(row);
    });
  };

  const cancel = async (ctx, input) => {
    const data = checked(command, input);
    return transact(ctx, async (options) => {
      const row = await findRow(data.reference, options.session);
      version(row, data);
      // Active owners must use their explicit claim; an expired claim goes
      // through recovery, including inspection of any durable receipt.
      if (
        !canTransition(row.status, 'CANCELLED', {
          retryable: !!row.nextAttemptAt,
        })
      )
        fail('NOTIFICATION_TRANSITION_DENIED');
      return close(ctx, row, null, options, {
        status: 'CANCELLED',
        reason: 'EXPLICIT_CANCELLATION',
      });
    });
  };

  const cancelClaim = async (ctx, input) => {
    const data = checked(execution, input);
    return transact(ctx, async (options) => {
      const row = await findRow(data.reference, options.session);
      ownership(ctx, data, row, options.now);
      const attempt = await attemptFor(row, options.session);
      if (attempt.simulationReceipt)
        fail('NOTIFICATION_RECEIPT_REQUIRES_RECONCILIATION');
      return close(ctx, row, attempt, outcomeTime(row, options), {
        status: 'CANCELLED',
        reason: 'EXPLICIT_CANCELLATION',
      });
    });
  };

  const runClaim = async (ctx, claimed) => {
    if (!claimed.claimId) return claimed;
    const command = {
      reference: claimed.reference,
      version: claimed.version,
      claimId: claimed.claimId,
      attempt: claimed.attempt,
    };
    const result = await execute(ctx, command);
    return result.status === 'SUPPRESSED' || result.deferred
      ? result
      : settle(ctx, command);
  };

  const process = async (ctx, input) =>
    runClaim(ctx, await take(ctx, input, true));

  async function scheduledBatch(ctx, category, keepGoing) {
    if (!reminderPolicy(env)) fail('NOTIFICATION_UNAVAILABLE', 503);
    const candidates = await withTransaction(
      ctx,
      ({ session, now }) => {
        const event = {
          sourceKind: 'APPOINTMENT_EVENT',
          eventContentVersion: 1,
        };
        const eligible = {
          reminders: [
            { schedulerAt: { $type: 'date', $lte: now } },
            { schedulerAt: 1, reference: 1 },
          ],
          pending: [
            { ...event, status: 'PENDING' },
            { nextAttemptAt: 1, reference: 1 },
          ],
          retries: [
            { ...event, status: 'FAILED', nextAttemptAt: { $lte: now } },
            { nextAttemptAt: 1, reference: 1 },
          ],
          leases: [
            {
              eventContentVersion: 1,
              status: 'PROCESSING',
              'processing.leaseUntil': { $lte: now },
            },
            { 'processing.leaseUntil': 1, reference: 1 },
          ],
        };
        const [filter, order] = eligible[category];
        return Notification.find(filter)
          .select('reference __v')
          .sort(order)
          .limit(policy.batchSize)
          .session(session)
          .maxTimeMS(2000)
          .lean();
      },
      { delivery: true, reminders: true, events: true, lock: false },
    );
    const results = [];
    for (const row of candidates) {
      if (!keepGoing()) break;
      const input = { reference: row.reference, version: row.__v };
      try {
        results.push(
          category === 'leases'
            ? await runClaim(ctx, await recover(ctx, input))
            : await process(ctx, input),
        );
      } catch (error) {
        if (!(error instanceof NotificationError)) throw error;
        results.push({ code: error.code });
      }
    }
    return results;
  }

  const processBatch = async (ctx, input = {}) => {
    const { limit = policy.batchSize } = checked(batch, input);
    if (limit > policy.batchSize) fail('INVALID_NOTIFICATION_INPUT', 400);
    const candidates = await transact(
      ctx,
      async ({ session, now }) => {
        const first = (filter) =>
          Notification.find(filter)
            .select('reference nextAttemptAt __v')
            .sort({ nextAttemptAt: 1, reference: 1 })
            .limit(limit)
            .session(session)
            .maxTimeMS(2000)
            .lean();
        const pending = await first({ status: 'PENDING' });
        const due = await first({
          status: 'FAILED',
          nextAttemptAt: { $lte: now },
        });
        return [...pending, ...due]
          .sort(
            (a, b) =>
              (+a.nextAttemptAt || 0) - (+b.nextAttemptAt || 0) ||
              a.reference.localeCompare(b.reference),
          )
          .slice(0, limit);
      },
      false,
    );
    const results = [];
    for (const row of candidates) {
      try {
        results.push(
          await process(ctx, { reference: row.reference, version: row.__v }),
        );
      } catch (error) {
        if (!(error instanceof NotificationError)) throw error;
        results.push({ reference: row.reference, code: error.code });
      }
    }
    return results;
  };

  async function recoverExisting(ctx, input) {
    const data = checked(command, input);
    const candidate = await transact(
      ctx,
      async ({ session }) => {
        const row = await findRow(data.reference, session);
        version(row, data);
        if (row.status === 'PROCESSING') {
          const attempt = await attemptFor(row, session);
          if (attempt.simulationReceipt) return { processing: true };
        }
        if (
          row.eventContentVersion === 1 &&
          (row.type === reminderType
            ? !reminderPolicy(env)
            : env.APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED !== 'true')
        )
          fail('NOTIFICATION_UNAVAILABLE', 503);
        return { processing: row.status === 'PROCESSING' };
      },
      false,
    );
    return candidate.processing
      ? runClaim(ctx, await recover(ctx, data))
      : process(ctx, data);
  }

  const preview = async (ctx, input, auditPreview) => {
    const { reference } = checked(referenceInput, input);
    return transact(
      ctx,
      async (options) => {
        const { session } = options;
        const row = await findRow(reference, session);
        await auditPreview?.(row, options);
        const attempt = row.attemptCount
          ? await NotificationAttempt.findOne({
              notificationId: row._id,
              number: row.attemptCount,
            })
              .session(session)
              .maxTimeMS(2000)
              .lean()
          : null;
        return {
          ...receipt(row),
          mode: 'simulation',
          recipientKind: row.recipientKind,
          maskedDestination: 'fixture ••••',
          language: row.language,
          message:
            row.eventContentVersion === 1
              ? renderAppointmentMessage(
                  {
                    ...eventMessage(row),
                    language: row.language,
                    template: row.template,
                  },
                  policy.messageLimit,
                )
              : simulationMessage(row.language, policy.messageLimit),
          scheduledManila:
            row.timing &&
            new Intl.DateTimeFormat(
              row.language === 'fil' ? 'fil-PH' : 'en-PH',
              {
                timeZone: 'Asia/Manila',
                dateStyle: 'medium',
                timeStyle: 'short',
              },
            ).format(row.timing.start),
          attempt: row.attemptCount ?? 0,
          maxAttempts: policy.maxAttempts,
          outcome: attempt?.simulationReceipt?.outcome,
          simulatedReference: attempt?.simulationReceipt?.reference,
          nextAttemptAt: row.nextAttemptAt,
          reason: row.reason,
          claimedAt: row.processing?.claimedAt,
          executedAt: attempt?.simulationReceipt?.executedAt,
          finishedAt: row.finishedAt,
          updatedAt: row.updatedAt,
        };
      },
      false,
    );
  };

  return {
    claim: (ctx, input) => take(ctx, input),
    execute,
    settle,
    recover,
    recoverExisting,
    cancel,
    cancelClaim,
    process,
    processBatch,
    scheduledBatch,
    preview,
  };
}
