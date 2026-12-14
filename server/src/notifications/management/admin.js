import { AuditLog } from '../../auth/models.js';
import { manilaDate } from '../../auth/policy.js';
import { shiftDay } from '../../scheduling/rules.js';
import { notificationDelivery } from '../delivery.js';
import { Notification, NotificationAttempt } from '../models.js';
import { notificationMode } from '../provider-contract.js';
import { AppointmentReminder } from '../reminder-model.js';
import { fail, NotificationError, providerReferencePattern } from '../rules.js';
import { notificationManagementStore } from './store.js';

const fields =
  'reference appointmentReference type recipientKind status channel language template createdAt updatedAt finishedAt attemptCount nextAttemptAt reason sourceId timing __v';
const attemptFields =
  'number startedAt finishedAt status outcomeCode simulationReceipt.reference';
const labels = [
  'PENDING',
  'PROCESSING',
  'RETRY_SCHEDULED',
  'SIMULATED',
  'FAILED',
  'SUPPRESSED',
  'CANCELLED',
];
const safeReceipt = (value) =>
  providerReferencePattern.test(value ?? '') ? value : undefined;
export const deliveryState = ({ status, nextAttemptAt }) =>
  status === 'FAILED' && nextAttemptAt ? 'RETRY_SCHEDULED' : status;
const project = (row) => ({
  reference: row.reference,
  appointmentReference: row.appointmentReference,
  type: row.type,
  recipientKind: row.recipientKind,
  channel: row.channel,
  language: row.language,
  status: deliveryState(row),
  createdAt: row.createdAt,
  finishedAt: row.finishedAt,
  attemptCount: row.attemptCount ?? 0,
});

export function manilaRange(input, now, max = 90) {
  const today = manilaDate(now);
  const until = input.until ?? today;
  const from = input.from ?? shiftDay(until, -Math.min(max - 1, 29));
  const day = (date) => new Date(date + 'T00:00:00+08:00');
  const start = day(from);
  const end = day(shiftDay(until, 1));
  if (!(start < end && +end - +start <= max * 86_400_000))
    fail('INVALID_NOTIFICATION_RANGE', 400);
  return { start, end, from, until };
}

export function operationAudit(
  ctx,
  row,
  { now, session },
  action,
  { reason, to, code, outcome = 'SUCCESS', eventType } = {},
) {
  return AuditLog.create(
    [
      {
        eventType: eventType ?? 'NOTIFICATION_PREVIEWED',
        resourceType: 'NOTIFICATION',
        actorAccountId: ctx.principal.userId,
        targetReference: row._id,
        requestId: ctx.requestId,
        occurredAt: now,
        outcome,
        metadata: { role: 'ADMIN' },
        notificationOperation: {
          action,
          from: row.status,
          to,
          reason,
          code,
        },
      },
    ],
    { session },
  );
}

export function adminNotifications(env, clock) {
  const transact = notificationManagementStore(env, clock);
  const use = (ctx, work) =>
    transact('ADMIN', ctx, work, { readiness: 'admin' });
  const simulation = notificationMode(env) === 'simulation';
  const recent = (ctx) => {
    const age = clock() - ctx.mfaVerifiedAt;
    if (
      !Number.isSafeInteger(ctx.mfaVerifiedAt) ||
      !(age >= 0 && age < 300_000)
    )
      fail('MFA_REQUIRED', 403);
    if (!simulation) fail('NOTIFICATION_UNAVAILABLE', 503);
  };
  const rangeFor = (input, now) =>
    manilaRange(input, now, Number(env.NOTIFICATION_MANAGEMENT_MAX_DAYS ?? 90));

  async function find(reference, session) {
    const row = await Notification.findOne({ reference }, fields)
      .session(session)
      .maxTimeMS(2000)
      .lean();
    if (!row) fail('NOTIFICATION_NOT_FOUND', 404);
    return row;
  }

  function notificationFilter(input, range) {
    const { type, status, recipientKind, language, search } = input;
    return {
      createdAt: { $gte: range.start, $lt: range.end },
      ...(type && { type }),
      ...(recipientKind && { recipientKind }),
      ...(language && { language }),
      ...(search &&
        (search.startsWith('MH-N-')
          ? { reference: search }
          : { appointmentReference: search })),
      ...(status &&
        (status === 'RETRY_SCHEDULED'
          ? { status: 'FAILED', nextAttemptAt: { $type: 'date' } }
          : status === 'FAILED'
            ? { status, nextAttemptAt: null }
            : { status })),
    };
  }

  async function stats(model, filter, session, delivery) {
    const grouped = await model
      .aggregate([
        { $match: filter },
        {
          $group: {
            _id: delivery
              ? {
                  $cond: [
                    {
                      $and: [
                        { $eq: ['$status', 'FAILED'] },
                        { $eq: [{ $type: '$nextAttemptAt' }, 'date'] },
                      ],
                    },
                    'RETRY_SCHEDULED',
                    '$status',
                  ],
                }
              : '$status',
            count: { $sum: 1 },
          },
        },
      ])
      .session(session)
      .option({ maxTimeMS: 2000 });
    const values = Object.fromEntries(
      grouped.map(({ _id, count }) => [_id, count]),
    );
    return delivery
      ? {
          total: grouped.reduce((total, row) => total + row.count, 0),
          ...Object.fromEntries(
            labels.map((label) => [label, values[label] ?? 0]),
          ),
        }
      : values;
  }

  return {
    list: (ctx, input) =>
      use(ctx, async ({ now, session }) => {
        const range = rangeFor(input, now);
        const filter = notificationFilter(input, range);
        const rows = await Notification.find(filter, fields)
          .sort({ createdAt: -1, reference: -1 })
          .skip((input.page - 1) * input.limit)
          .limit(input.limit + 1)
          .session(session)
          .maxTimeMS(2000)
          .lean();
        const latest = await NotificationAttempt.aggregate([
          { $match: { notificationId: { $in: rows.map((row) => row._id) } } },
          { $group: { _id: '$notificationId', at: { $max: '$startedAt' } } },
        ])
          .session(session)
          .option({ maxTimeMS: 2000 });
        const timestamps = new Map(
          latest.map((row) => [String(row._id), row.at]),
        );
        return {
          rows: rows.slice(0, input.limit).map((row) => ({
            ...project(row),
            latestAttemptAt: timestamps.get(String(row._id)),
          })),
          hasMore: rows.length > input.limit,
          counts: await stats(Notification, filter, session, true),
          from: range.from,
          until: range.until,
          simulation,
        };
      }),
    detail: (ctx, reference) =>
      use(ctx, async ({ session }) => {
        const row = await find(reference, session);
        const attempts = await NotificationAttempt.find(
          { notificationId: row._id },
          attemptFields,
        )
          .sort({ number: 1 })
          .limit(3)
          .session(session)
          .maxTimeMS(2000)
          .lean();
        return {
          ...project(row),
          version: row.__v,
          sourceId: row.sourceId,
          timing: row.timing && {
            start: row.timing.start,
            end: row.timing.end,
          },
          template: row.template,
          nextAttemptAt: row.nextAttemptAt,
          reason: row.reason,
          canRecover:
            simulation &&
            ['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'].includes(
              deliveryState(row),
            ),
          simulation,
          attempts: attempts.map((item) => ({
            number: item.number,
            startedAt: item.startedAt,
            finishedAt: item.finishedAt,
            status: item.status,
            reason: item.outcomeCode,
            simulatedReference: safeReceipt(item.simulationReceipt?.reference),
          })),
        };
      }),
    schedules: (ctx, input) =>
      use(ctx, async ({ now, session }) => {
        const range = rangeFor(input, now);
        const filter = {
          dueAt: { $gte: range.start, $lt: range.end },
          ...(input.status && { status: input.status }),
          ...(input.offset && { offset: input.offset }),
        };
        const schedules = await AppointmentReminder.find(
          filter,
          '_id appointmentReference sourceEventId offset policyVersion dueAt expiresAt status notificationId reason',
        )
          .sort({ dueAt: -1, _id: -1 })
          .skip((input.page - 1) * input.limit)
          .limit(input.limit + 1)
          .session(session)
          .maxTimeMS(2000)
          .lean();
        const notices = await Notification.find(
          {
            _id: {
              $in: schedules.flatMap((row) =>
                row.notificationId ? [row.notificationId] : [],
              ),
            },
          },
          'reference',
        )
          .session(session)
          .maxTimeMS(2000)
          .lean();
        const references = new Map(
          notices.map((row) => [String(row._id), row.reference]),
        );
        return {
          rows: schedules.slice(0, input.limit).map((row) => ({
            id: row._id,
            appointmentReference: row.appointmentReference,
            sourceId: String(row.sourceEventId),
            offset: row.offset,
            policyVersion: row.policyVersion,
            dueAt: row.dueAt,
            expiresAt: row.expiresAt,
            status: row.status,
            reason: row.reason,
            notificationReference: references.get(String(row.notificationId)),
          })),
          hasMore: schedules.length > input.limit,
          counts: await stats(AppointmentReminder, filter, session, false),
          from: range.from,
          until: range.until,
          simulation,
        };
      }),
    async preview(ctx, reference) {
      recent(ctx);
      const local = notificationDelivery(env, { clock });
      return local.preview(ctx, { reference }, (row, options) =>
        operationAudit(ctx, row, options, 'PREVIEW'),
      );
    },
    async recover(ctx, reference, data) {
      recent(ctx);
      const local = notificationDelivery(env, { clock });
      const initial = await use(ctx, async (options) => {
        const row = await find(reference, options.session);
        await operationAudit(ctx, row, options, 'RECOVER', {
          reason: data.reason,
          eventType: 'NOTIFICATION_RECOVERY_REQUESTED',
        });
        return row;
      });
      let result;
      let rejected;
      try {
        if (initial.__v !== data.version) fail('NOTIFICATION_STALE');
        if (
          !['PENDING', 'PROCESSING', 'RETRY_SCHEDULED'].includes(
            deliveryState(initial),
          )
        )
          fail('NOTIFICATION_RECOVERY_UNAVAILABLE');
        result = await local.recoverExisting(ctx, {
          reference,
          version: data.version,
        });
      } catch (error) {
        if (!(error instanceof NotificationError)) throw error;
        rejected = error;
      }
      await use(ctx, async (options) => {
        const current = await find(reference, options.session);
        await operationAudit(ctx, initial, options, 'RECOVER', {
          reason: data.reason,
          eventType: 'NOTIFICATION_RECOVERY_FINISHED',
          outcome: rejected ? 'DENIED' : 'SUCCESS',
          code: rejected?.code,
          to: current.status,
        });
      });
      if (rejected) throw rejected;
      return { reference, status: result.status, reason: result.reason };
    },
  };
}
