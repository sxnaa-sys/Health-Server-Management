import { createHash } from 'node:crypto';
import { z } from 'zod';
import { objectId } from '../../auth/validation.js';
import { date, rangeDays, shiftDay, weekday } from '../../scheduling/rules.js';
import {
  decisions,
  local,
  rescheduleReason,
  states,
  plain,
  publicDecisionReasons,
} from '../rules.js';

const alternative = z.strictObject({
  confirmed: z.literal(true),
  reason: rescheduleReason,
});
const key = z.uuid().transform((value) => value.toLowerCase());
const notice = {
  publicReason: z.enum(publicDecisionReasons),
  notes: plain(1000).optional(),
};
export const adminDecisions = {
  approve: decisions.approve
    .omit({ scheduled: true })
    .extend({ key, alternative: alternative.optional() }),
  reject: decisions.reject.omit({ reason: true }).extend({ key, ...notice }),
  cancel: decisions.cancel.omit({ reason: true }).extend({ key, ...notice }),
  reschedule: decisions.reschedule.extend({
    key,
    alternative: alternative.optional(),
  }),
  resolve: decisions.resolve.extend({ key }),
  noShow: decisions.noShow.extend({ key }),
};

export const commandDigest = (action, data) =>
  createHash('sha256')
    .update(JSON.stringify([action, data]))
    .digest('hex');
const page = z
  .string()
  .regex(/^[1-9]\d?$/)
  .transform(Number)
  .pipe(z.int().max(50))
  .default(1);
const id = objectId.transform((value) => value.toLowerCase());
const filters = {
  status: z.enum(states).optional(),
  service: id.optional(),
  preferred: id.optional(),
  doctor: id.optional(),
  review: z.enum(['yes', 'no']).optional(),
};
export const search = z
  .string()
  .trim()
  .normalize('NFC')
  .max(100)
  .regex(/^[\p{L}\p{M}\p{N} .’'-]+$/u);
export const listQuery = z
  .strictObject({
    ...filters,
    search: search.optional(),
    from: date.optional(),
    until: date.optional(),
    page,
    group: z.enum(['all', 'pending', 'review']).default('all'),
    sort: z.enum(['time', 'newest', 'oldest']).optional(),
  })
  .refine(
    ({ from, until }) =>
      !from ||
      !until ||
      (rangeDays(from, until) > 0 && rangeDays(from, until) <= 366),
  );
export const calendarQuery = z.strictObject({
  ...filters,
  date,
  view: z.enum(['daily', 'weekly']).default('daily'),
});
export const activityQuery = z.strictObject({ page });
export const candidateQuery = z
  .strictObject({
    date: local.shape.date.optional(),
    startMinute: z
      .string()
      .regex(/^\d{1,4}$/)
      .transform(Number)
      .pipe(local.shape.startMinute)
      .optional(),
  })
  .refine(
    (value) => (value.startMinute === undefined) === (value.date === undefined),
  );

export function calendarBounds(day, view) {
  if (view === 'daily') return { from: day, until: day };
  const from = shiftDay(
    day,
    -['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].indexOf(weekday(day)),
  );
  return { from, until: shiftDay(from, 6) };
}
