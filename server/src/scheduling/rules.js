import { APP_TIMEZONE } from '@manito/shared';
import { z } from 'zod';
import { reason } from '../patients/fields.js';
import { objectId } from '../auth/validation.js';
import { scheduleExceptionReasons } from '../auth/policy.js';

export const timezone = APP_TIMEZONE;
export const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const dayMs = 86_400_000;
export const date = z.iso
  .date()
  .refine((value) => value >= '1900-01-01' && value < '9999-01-01');
const dayNumber = (value) => Date.parse(value + 'T00:00:00Z') / dayMs;
export const shiftDay = (value, offset) =>
  new Date((dayNumber(value) + offset) * dayMs).toISOString().slice(0, 10);
export const rangeDays = (from, until) =>
  dayNumber(until) - dayNumber(from) + 1;
export const weekday = (value) =>
  weekdays[(new Date(dayNumber(value) * dayMs).getUTCDay() + 6) % 7];
export const toUtcInterval = (value, { start, end }) => {
  const midnight = Date.parse(value + 'T00:00:00+08:00');
  return {
    start: new Date(midnight + start * 60_000),
    end: new Date(midnight + end * 60_000),
  };
};
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const order = (rows) =>
  [...rows].sort((a, b) => a.start - b.start || a.end - b.end);
const disjoint = (rows) =>
  order(rows).every((row, i, sorted) => !i || !overlaps(sorted[i - 1], row));
export const interval = z
  .strictObject({
    start: z.int().min(0).max(1439),
    end: z.int().min(1).max(1440),
  })
  .refine(({ start, end }) => start < end);
export const day = z
  .strictObject({
    work: z.array(interval).max(12),
    breaks: z.array(interval).max(12),
  })
  .refine(
    ({ work, breaks }) =>
      disjoint(work) &&
      disjoint(breaks) &&
      breaks.every((pause) =>
        work.some(
          (period) => period.start <= pause.start && pause.end <= period.end,
        ),
      ),
  )
  .transform(({ work, breaks }) => ({
    work: order(work),
    breaks: order(breaks),
  }));
export const week = z.strictObject(
  Object.fromEntries(weekdays.map((key) => [key, day])),
);
export const revision = z.int().nonnegative();
export const weeklyInput = z
  .strictObject({
    revision,
    confirmed: z.literal(true),
    from: date,
    until: date.nullable(),
    days: week,
    replaces: z.strictObject({ id: objectId, version: revision }).optional(),
  })
  .refine(({ from, until }) => !until || from <= until);
export const types = ['FULL_DAY', 'PARTIAL_DAY', 'REPLACEMENT'];
const common = {
  revision,
  confirmed: z.literal(true),
  from: date,
  reason: z.enum(scheduleExceptionReasons),
  notes: z.string().trim().max(1000).optional(),
};
export const exceptionInput = z
  .discriminatedUnion('type', [
    z.strictObject({
      ...common,
      type: z.literal('FULL_DAY'),
      until: date,
      acknowledgePartial: z.boolean().default(false),
    }),
    z.strictObject({ ...common, type: z.literal('PARTIAL_DAY'), interval }),
    z.strictObject({
      ...common,
      type: z.literal('REPLACEMENT'),
      hours: day.refine(({ work }) => work.length > 0),
    }),
  ])
  .refine(
    (input) =>
      input.type !== 'FULL_DAY' ||
      (rangeDays(input.from, input.until) >= 1 &&
        rangeDays(input.from, input.until) <= 366),
  );
export const cancellationInput = z.strictObject({
  revision,
  version: revision,
  confirmed: z.literal(true),
  reason,
});
export const reviewInput = z.strictObject({
  revision,
  confirmed: z.literal(true),
});
export const calendarInput = z
  .strictObject({
    from: date,
    until: date.optional(),
    service: objectId.optional(),
  })
  .refine(
    ({ from, until = from }) =>
      rangeDays(from, until) >= 1 && rangeDays(from, until) <= 31,
  );

export function subtract(work, exclusions) {
  return order(work).flatMap((period) => {
    const parts = [];
    let next = period.start;
    for (const { start, end } of order(exclusions)) {
      if (end <= next || start >= period.end) continue;
      if (start > next) parts.push({ start: next, end: start });
      next = Math.max(next, end);
    }
    if (next < period.end) parts.push({ start: next, end: period.end });
    return parts;
  });
}

export function applies(row, value) {
  return (
    row.from <= value &&
    (!row.until || value <= row.until) &&
    row.state !== 'WITHDRAWN' &&
    (!row.cancelledFrom || value < row.cancelledFrom)
  );
}

export function exceptionConflict(input, current) {
  const from = input.from;
  const until = input.until ?? from;
  const matching = current.filter(
    (row) =>
      row.from <= until &&
      row.until >= from &&
      (!row.cancelledFrom || row.cancelledFrom > from),
  );
  if (input.type === 'REPLACEMENT')
    return matching.some(({ type }) => type === 'REPLACEMENT')
      ? 'CONFLICT'
      : undefined;
  if (input.type === 'PARTIAL_DAY')
    return matching.some(
      (row) =>
        row.type === 'FULL_DAY' ||
        (row.type === 'PARTIAL_DAY' && overlaps(input.interval, row.interval)),
    )
      ? 'CONFLICT'
      : undefined;
  if (matching.some(({ type }) => type === 'FULL_DAY')) return 'CONFLICT';
  if (
    !input.acknowledgePartial &&
    matching.some(({ type }) => type === 'PARTIAL_DAY')
  )
    return 'ACKNOWLEDGE_PARTIAL';
}

export function evaluateDay(
  value,
  versions,
  exceptions,
  { operational, review, service },
) {
  const base = {
    date: value,
    configured: [],
    breaks: [],
    partial: [],
    effective: [],
    operationalIntervals: [],
    usable: [],
    fullDay: false,
    replacement: false,
    operational,
    review,
    service,
  };
  const applicable = versions.filter((row) => applies(row, value));
  const active = exceptions.filter((row) => applies(row, value));
  const replacements = active.filter(({ type }) => type === 'REPLACEMENT');
  const partial = active
    .filter(({ type }) => type === 'PARTIAL_DAY')
    .map((row) => row.interval);
  const fullDays = active.filter(({ type }) => type === 'FULL_DAY');
  const config = replacements.length
    ? replacements[0].hours
    : applicable[0]?.days?.[weekday(value)];
  const checked = config && day.safeParse(config);
  if (
    applicable.length > 1 ||
    replacements.length > 1 ||
    fullDays.length > 1 ||
    applicable.some(
      ({ state }) => !['CURRENT', 'SUPERSEDED'].includes(state),
    ) ||
    active.some(
      ({ type, state, cancelledFrom }) =>
        !types.includes(type) ||
        !['ACTIVE', 'CANCELLED'].includes(state) ||
        (state === 'CANCELLED' && !date.safeParse(cancelledFrom).success),
    ) ||
    partial.some((value) => !interval.safeParse(value).success) ||
    !disjoint(partial) ||
    ((applicable.length || replacements.length) && !checked?.success)
  )
    return { ...base, state: 'INTEGRITY' };
  const { work = [], breaks = [] } = checked?.data ?? {};
  const afterBreaks = subtract(work, breaks);
  const fullDay = fullDays.length > 0;
  const effective = fullDay ? [] : subtract(afterBreaks, partial);
  const operationalIntervals = operational && !review ? effective : [];
  return {
    ...base,
    configured: work,
    breaks,
    partial: order(partial),
    fullDay,
    replacement: replacements.length > 0,
    effective,
    operationalIntervals,
    state: fullDay
      ? 'LEAVE'
      : !config
        ? 'NO_SCHEDULE'
        : effective.length
          ? 'WORKING'
          : 'NON_WORKING',
    noEffect:
      !fullDay &&
      partial.some(
        (pause) => !afterBreaks.some((period) => overlaps(period, pause)),
      ),
    period: applicable[0] && {
      from: applicable[0].from,
      until: applicable[0].until,
    },
    usable: service === false ? [] : operationalIntervals,
  };
}
