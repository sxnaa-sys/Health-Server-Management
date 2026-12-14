import { defenseEnabled } from '../config/defense.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { deliveryPolicy } from './delivery-policy.js';
import { notificationMode } from './provider-contract.js';
import { fail } from './rules.js';

const minutes = 60_000;
export const MAX_REMINDER_LATENESS_MINUTES = 1440;
const number = (fallback, max) =>
  z
    .string()
    .regex(/^[1-9][0-9]{0,5}$/)
    .refine((value) => Number(value) <= max)
    .default(String(fallback));

export const reminderSettings = {
  NOTIFICATION_SCHEDULER_ENABLED: z.enum(['true', 'false']).default('false'),
  NOTIFICATION_SCHEDULER_INTERVAL_SECONDS: number(60, 3600),
  NOTIFICATION_REMINDER_FIRST_OFFSET_MINUTES: number(1440, 10080),
  NOTIFICATION_REMINDER_SECOND_OFFSET_MINUTES: number(120, 10080),
  NOTIFICATION_REMINDER_MAX_LATENESS_MINUTES: number(
    30,
    MAX_REMINDER_LATENESS_MINUTES,
  ),
};

export function validReminderSettings(env) {
  return (
    env.NOTIFICATION_REMINDER_FIRST_OFFSET_MINUTES !==
      env.NOTIFICATION_REMINDER_SECOND_OFFSET_MINUTES &&
    (env.NOTIFICATION_SCHEDULER_ENABLED !== 'true' ||
      (env.APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED === 'true' &&
        notificationMode(env) === 'simulation'))
  );
}

export function reminderPolicy(env) {
  const parsed = z.object(reminderSettings).safeParse(env);
  if (!parsed.success || !validReminderSettings({ ...env, ...parsed.data }))
    fail('NOTIFICATION_SCHEDULER_CONFIGURATION', 503);
  if (parsed.data.NOTIFICATION_SCHEDULER_ENABLED !== 'true') return null;
  if (process.env.NODE_ENV !== 'test' && !defenseEnabled(env))
    fail('NOTIFICATION_SCHEDULER_CONFIGURATION', 503);
  const settings = parsed.data;
  return {
    ...deliveryPolicy(env),
    intervalMs: Number(settings.NOTIFICATION_SCHEDULER_INTERVAL_SECONDS) * 1000,
    offsets: [
      Number(settings.NOTIFICATION_REMINDER_FIRST_OFFSET_MINUTES),
      Number(settings.NOTIFICATION_REMINDER_SECOND_OFFSET_MINUTES),
    ],
    lateness: Number(settings.NOTIFICATION_REMINDER_MAX_LATENESS_MINUTES),
    version: 1,
  };
}

export function reminderIdentityFor(appointment, event, offset) {
  const bytes = createHash('sha256')
    .update(JSON.stringify([String(appointment), String(event), offset]))
    .digest();
  bytes[6] = (bytes[6] & 15) | 128;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex', 0, 16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

export function reminderWindow(start, occurredAt, offset, lateness) {
  const dueAt = new Date(+start - offset * minutes);
  if (dueAt < occurredAt) return null;
  return {
    dueAt,
    expiresAt: new Date(Math.min(+start, +dueAt + lateness * minutes)),
  };
}

export function reminderTimeReason(schedule, now) {
  if (now >= schedule.expiresAt || now >= schedule.start)
    return 'REMINDER_EXPIRED';
  if (now < schedule.dueAt) return 'REMINDER_NOT_DUE';
}
