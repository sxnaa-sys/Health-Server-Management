import { manilaDate } from '../auth/policy.js';
import { date, rangeDays, shiftDay } from '../scheduling/rules.js';

export const timezone = 'Asia/Manila';
const halfDay = 43_200_000;

function manilaStart(day) {
  const typical = Date.parse(day + 'T00:00:00+08:00');
  if (manilaDate(typical) === day && manilaDate(typical - 1) < day)
    return new Date(typical);

  // Within the supported calendar, Manila offset changes keep the local date
  // ordered. Find its first instant even when the clock skips midnight.
  let before = typical - halfDay;
  let after = typical + halfDay;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (manilaDate(middle) < day) before = middle;
    else after = middle;
  }
  return new Date(after);
}

export const granularities = ['day', 'week', 'month'];

export function reportingPeriod(
  { startDate: start, endDate: end },
  now,
  env,
  { allowFuture = false } = {},
) {
  const today = manilaDate(now);
  const endDate = end ?? today;
  if (!date.safeParse(endDate).success || (!allowFuture && endDate > today))
    return null;
  const startDate =
    start ?? shiftDay(endDate, 1 - env.REPORTING_DEFAULT_RANGE_DAYS);
  if (
    !date.safeParse(startDate).success ||
    startDate > endDate ||
    rangeDays(startDate, endDate) > env.REPORTING_MAX_RANGE_DAYS
  )
    return null;
  return {
    startDate,
    endDate,
    first: manilaStart(startDate),
    after: manilaStart(shiftDay(endDate, 1)),
  };
}

function bucketStart(day, granularity) {
  if (granularity === 'month') return day.slice(0, 7) + '-01';
  if (granularity === 'week') {
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    return shiftDay(day, -((weekday + 6) % 7));
  }
  return day;
}

function nextBucket(start, granularity) {
  if (granularity === 'month') {
    const next = new Date(start + 'T00:00:00Z');
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next.toISOString().slice(0, 10);
  }
  return shiftDay(start, granularity === 'week' ? 7 : 1);
}

export function reportingBuckets(period, granularity, limit) {
  if (!granularities.includes(granularity))
    throw new Error('Invalid reporting granularity.');
  const buckets = [];
  let start = bucketStart(period.startDate, granularity);
  while (start <= period.endDate) {
    if (buckets.length >= limit) return null;
    const next = nextBucket(start, granularity);
    const end = shiftDay(next, -1);
    buckets.push({
      key: start,
      startDate: start < period.startDate ? period.startDate : start,
      endDate: end > period.endDate ? period.endDate : end,
      partial: start < period.startDate || end > period.endDate,
    });
    start = next;
  }
  return buckets;
}
