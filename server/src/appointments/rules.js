import { createHash } from 'node:crypto';
import { z } from 'zod';
import { manilaDate } from '../auth/policy.js';
import { objectId } from '../auth/validation.js';
import { duration } from '../catalog/validation.js';
import { date, toUtcInterval, timezone } from '../scheduling/rules.js';

export const states = Object.freeze([
  'PENDING_APPROVAL',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
  'IN_PROGRESS',
  'COMPLETED',
  'NO_SHOW',
]);
export const publicDecisionReasons = [
  'SERVICE_UNAVAILABLE',
  'SCHEDULING_CONFLICT',
  'REQUEST_INCOMPLETE',
  'PATIENT_REQUEST',
  'OTHER',
];
export const reviewReasons = ['SOURCE_CHANGED', 'AVAILABILITY_INVALID'];
export const reviewSources = [
  'doctor',
  'account',
  'primarySpecialty',
  'service',
  'category',
  'assignment',
  'assignmentId',
  'schedule',
];
export const reserved = Object.freeze(['CONFIRMED', 'IN_PROGRESS']);
export const reservationOverlap = ({ start, end }) => ({
  status: { $in: reserved },
  'scheduled.start': { $lt: end },
  'scheduled.end': { $gt: start },
});
export const actions = Object.freeze({
  approve: {
    from: ['PENDING_APPROVAL'],
    to: 'CONFIRMED',
    roles: ['ADMIN'],
    event: 'APPOINTMENT_CONFIRMED',
  },
  reject: {
    from: ['PENDING_APPROVAL'],
    to: 'REJECTED',
    roles: ['ADMIN'],
    event: 'APPOINTMENT_REJECTED',
  },
  cancel: {
    from: ['PENDING_APPROVAL', 'CONFIRMED'],
    to: 'CANCELLED',
    roles: ['ADMIN', 'PATIENT', 'GUARDIAN'],
    event: 'APPOINTMENT_CANCELLED',
  },
  withdraw: {
    from: ['PENDING_APPROVAL'],
    to: 'CANCELLED',
    roles: ['PATIENT', 'GUARDIAN'],
    event: 'APPOINTMENT_CANCELLED',
  },
  reschedule: {
    from: ['CONFIRMED'],
    to: 'CONFIRMED',
    roles: ['ADMIN'],
    event: 'APPOINTMENT_RESCHEDULED',
  },
  begin: {
    from: ['CONFIRMED'],
    to: 'IN_PROGRESS',
    roles: ['DOCTOR'],
    event: 'APPOINTMENT_STARTED',
  },
  complete: {
    from: ['IN_PROGRESS'],
    to: 'COMPLETED',
    roles: ['DOCTOR'],
    event: 'APPOINTMENT_COMPLETED',
  },
  noShow: {
    from: ['CONFIRMED'],
    to: 'NO_SHOW',
    roles: ['ADMIN', 'DOCTOR'],
    event: 'APPOINTMENT_NO_SHOW',
  },
  resolve: {
    from: ['CONFIRMED'],
    to: 'CONFIRMED',
    roles: ['ADMIN'],
    event: 'APPOINTMENT_REVIEW_RESOLVED',
  },
  review: {
    from: ['CONFIRMED'],
    to: 'CONFIRMED',
    roles: ['ADMIN'],
    event: 'APPOINTMENT_REVIEW_REQUIRED',
  },
});

export class AppointmentError extends Error {
  constructor(code, status = 409) {
    super('Appointment operation unavailable.');
    this.code = code;
    this.status = status;
  }
}
export const fail = (code, status) => {
  throw new AppointmentError(code, status);
};

export const plain = (max) =>
  z
    .string()
    .trim()
    .normalize('NFC')
    .min(1)
    .max(max)
    .refine((value) => !/[<>\p{Cc}\p{Cf}]/u.test(value));
export const local = z.strictObject({
  date,
  startMinute: z.int().min(0).max(1439),
});
const id = objectId.transform((value) => value.toLowerCase());
export const submission = z.strictObject({
  patientId: id,
  serviceId: id,
  preferredDoctorId: id.optional(),
  requested: local,
  reason: plain(500).optional(),
  key: z.uuid().transform((value) => value.toLowerCase()),
});
const decision = z.strictObject({
  version: z.int().nonnegative(),
  confirmed: z.literal(true),
});
const placement = { doctorId: id, scheduled: local };
export const rescheduleReason = z.enum([
  'SCHEDULE_CHANGE',
  'STAFFING_CHANGE',
  'PATIENT_REQUEST',
  'ADMINISTRATIVE_CORRECTION',
  'OTHER',
]);
export const decisions = {
  approve: decision.extend({ ...placement, notes: plain(1000).optional() }),
  reject: decision.extend({
    reason: plain(500),
    notes: plain(1000).optional(),
  }),
  cancel: decision.extend({ reason: plain(500) }),
  withdraw: decision.extend({ reason: plain(500) }),
  reschedule: decision.extend({ ...placement, reason: rescheduleReason }),
  begin: decision,
  complete: decision,
  noShow: decision.extend({ reason: plain(500) }),
  review: decision,
  resolve: decision.extend({ reason: rescheduleReason }),
};
export const digest = (input) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        input.serviceId,
        input.preferredDoctorId ?? null,
        input.requested.date,
        input.requested.startMinute,
        input.reason ?? null,
      ]),
    )
    .digest('hex');

export function interval(input, minutes) {
  if (
    !local.safeParse(input).success ||
    !duration.safeParse(minutes).success ||
    input.startMinute + minutes > 1440
  )
    fail('INVALID_APPOINTMENT_TIME', 400);
  return {
    date: input.date,
    ...toUtcInterval(input.date, {
      start: input.startMinute,
      end: input.startMinute + minutes,
    }),
  };
}

export const future = (range, now) => {
  if (range.start <= now) fail('APPOINTMENT_TIME_ELAPSED');
};
export { overlaps } from '../scheduling/rules.js';
export function acceptsWholeInterval(usable, range, minutes) {
  const { start } = toUtcInterval(range.date, { start: 0, end: 1 });
  let cursor = (range.start - start) / 60000;
  const until = cursor + minutes;
  // Adjacent usable intervals are continuous. A nonworking gap may never be crossed.
  for (const part of usable) {
    if (part.start > cursor) break;
    cursor = Math.max(cursor, part.end);
    if (cursor >= until) return true;
  }
  return false;
}
export function validStoredInterval(value, minutes) {
  if (
    !(value?.start instanceof Date) ||
    !(value?.end instanceof Date) ||
    !Number.isFinite(+value.start) ||
    !Number.isFinite(+value.end) ||
    !date.safeParse(value.date).success ||
    !duration.safeParse(minutes).success ||
    manilaDate(value.start) !== value.date
  )
    return false;
  const start = toUtcInterval(value.date, { start: 0, end: 1440 });
  return (
    +value.start % 60000 === 0 &&
    +value.end === +value.start + minutes * 60000 &&
    value.start >= start.start &&
    value.end <= start.end
  );
}
export { timezone };
