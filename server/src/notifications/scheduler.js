import mongoose from 'mongoose';
import { availabilityDatabaseAllowed } from '../appointments/availability/service.js';
import { appointmentEventProcessing } from './appointment-events.js';
import { notificationDelivery } from './delivery.js';
import { verifyNotificationRuntimeDatabase } from './indexes.js';
import { reminderPolicy } from './reminder-policy.js';
import { reminderProcessing } from './reminder-processing.js';
import { fail, NotificationError } from './rules.js';
import { eventSystemContext } from './store.js';

export function notificationScheduler(
  env,
  { clock = Date.now, scenario, onCycle = () => undefined } = {},
) {
  const policy = reminderPolicy(env);
  if (!policy) return null;
  const reminders = reminderProcessing(env, { clock });
  const events = appointmentEventProcessing(env, { clock });
  const delivery = notificationDelivery(env, { clock, scenario });
  let inFlight;
  let timer;
  let started = false;
  let stopping = false;
  const keepGoing = () => !stopping;

  async function cycle() {
    const ctx = eventSystemContext();
    const results = {};
    const categories = [
      ['appointmentEvents', () => events.recover(ctx, {}, keepGoing)],
      ['expiredPlans', () => reminders.processDue(ctx, keepGoing, true)],
      ['reminderPlans', () => reminders.processDue(ctx, keepGoing)],
      ...['leases', 'reminders', 'pending', 'retries'].map((name) => [
        name,
        () => delivery.scheduledBatch(ctx, name, keepGoing),
      ]),
    ];
    for (const [name, process] of categories) {
      if (stopping) break;
      try {
        const outcomes = await process();
        results[name] = {};
        for (const item of outcomes) {
          const key =
            item?.code ??
            (item?.deferred ? 'BLOCKED' : item?.status) ??
            'SKIPPED';
          results[name][key] = (results[name][key] ?? 0) + 1;
        }
      } catch (error) {
        results[name] = {
          error:
            error instanceof NotificationError
              ? error.code
              : 'NOTIFICATION_SCHEDULER_FAILURE',
        };
      }
    }
    return results;
  }

  function runCycle() {
    if (stopping || !started) return Promise.resolve({});
    inFlight ??= cycle().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  }

  function tick() {
    if (stopping) return;
    runCycle()
      .then(onCycle)
      .catch(() => undefined)
      .finally(() => {
        if (!stopping) timer = setTimeout(tick, policy.intervalMs);
      });
  }

  return {
    async start() {
      if (started || stopping) return;
      const { db } = mongoose.connection;
      if (
        !availabilityDatabaseAllowed(env, db) ||
        !(await verifyNotificationRuntimeDatabase(env, db))
      )
        fail('NOTIFICATION_UNAVAILABLE', 503);
      if (started || stopping) return;
      started = true;
      tick();
      return inFlight;
    },
    runCycle,
    async stop() {
      stopping = true;
      clearTimeout(timer);
      await inFlight;
    },
  };
}
