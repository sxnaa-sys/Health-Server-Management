import { z } from 'zod';
import { manilaDate } from '../../auth/policy.js';
import { objectId } from '../../auth/validation.js';
import { date, rangeDays, toUtcInterval } from '../../scheduling/rules.js';
import { future, interval, timezone, fail } from '../rules.js';

const references = {
  patientProfileId: objectId.transform((value) => value.toLowerCase()),
  serviceRef: z.uuid(),
  preferredDoctorRef: z.uuid().optional(),
};
export const datesQuery = z.strictObject({
  ...references,
  fromDate: date,
  toDate: date,
});
export const dailyQuery = z.strictObject({ ...references, date });
export const proposalQuery = dailyQuery.extend({
  startMinute: z.int().min(0).max(1439),
});

export const limits = {
  assignments: 256,
  doctors: 64,
  rows: 4096,
  queryMs: 2000,
  totalMs: 8000,
};
export const checkBudget = (deadline) => {
  if (performance.now() >= deadline) fail('AVAILABILITY_RETRY', 503);
};
export const checkCount = (rows, maximum = limits.rows) => {
  if (rows.length > maximum) fail('AVAILABILITY_QUERY_LIMIT', 422);
  return rows;
};

export function requestedDates(input, maximum) {
  const from = input.date ?? input.fromDate;
  const until = input.date ?? input.toDate;
  const count = rangeDays(from, until);
  if (count < 1) fail('INVALID_AVAILABILITY_RANGE', 400);
  if (count > maximum) fail('AVAILABILITY_QUERY_LIMIT', 422);
  return { from, until };
}

const minuteMs = 60_000;
const midnight = (day) => +toUtcInterval(day, { start: 0, end: 1440 }).start;

function mergeRanges(ranges) {
  const merged = [];
  for (const range of [...ranges].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )) {
    const last = merged.at(-1);
    if (last && range.start <= last.end)
      last.end = Math.max(last.end, range.end);
    else merged.push({ start: range.start, end: range.end });
  }
  return merged;
}

// Limit blocks to the queried Manila day and keep exact occupied time.
function minuteRanges(reservations, dayStart) {
  return reservations
    .map(({ start, end }) => ({
      start: Math.max(0, (start - dayStart) / minuteMs),
      end: Math.min(1440, (end - dayStart) / minuteMs),
    }))
    .filter(({ start, end }) => start < end);
}

function* freeRanges(usable, busy) {
  let block = 0;
  for (const range of mergeRanges(usable)) {
    let start = range.start;
    while (block < busy.length && busy[block].start < range.end) {
      const occupied = busy[block];
      if (occupied.start > start) yield { start, end: occupied.start };
      start = Math.max(start, occupied.end);
      if (start >= range.end) break;
      block++;
    }
    if (start < range.end) yield { start, end: range.end };
  }
}

export function* startsForDay({
  usable,
  occupied,
  day,
  duration,
  step,
  now,
  proposed,
}) {
  const dayStart = midnight(day);
  const nextMinute = Math.floor((now - dayStart) / minuteMs) + 1;
  const busy = mergeRanges(minuteRanges(occupied, dayStart));
  for (const free of freeRanges(usable, busy)) {
    const earliest = Math.max(free.start, nextMinute);
    if (proposed !== undefined) {
      if (proposed >= earliest && proposed + duration <= free.end)
        yield proposed;
      continue;
    }
    const first = Math.ceil(earliest / step) * step;
    for (let minute = first; minute + duration <= free.end; minute += step)
      yield minute;
  }
}

function localTime(minute) {
  return (
    String(Math.floor(minute / 60)).padStart(2, '0') +
    ':' +
    String(minute % 60).padStart(2, '0')
  );
}

export function slot(day, startMinute, duration) {
  const { start, end } = interval({ date: day, startMinute }, duration);
  return {
    date: day,
    start,
    end,
    localStart: localTime(startMinute),
    localEnd: localTime(startMinute + duration),
  };
}

export function evaluate({
  mode,
  query,
  from,
  until,
  service,
  doctors,
  windows,
  reservations,
  patientBusy,
  step,
  now,
  deadline,
}) {
  const duration = service;
  const today = manilaDate(now);
  const metadata = {
    timezone,
    durationMinutes: duration,
    slotIntervalMinutes: step,
    selectionMode: query.preferredDoctorRef
      ? 'preferred_doctor'
      : 'any_available_doctor',
    evaluatedAt: now,
    requiresApproval: true,
    reservesCapacity: false,
  };
  let outcome = 'AVAILABLE';
  const times = new Set();
  const dates = new Set();
  if (mode === 'proposal') {
    if (query.startMinute % step !== 0) fail('INVALID_AVAILABILITY_GRID', 400);
    future(
      interval({ date: from, startMinute: query.startMinute }, duration),
      now,
    );
  }
  if (until < today) outcome = 'ELAPSED_DATE';
  else if (!doctors.length) outcome = 'NO_ELIGIBLE_DOCTOR';
  else {
    for (const window of windows) {
      checkBudget(deadline);
      for (const { date: day, usable } of window.dates) {
        if (day < today || dates.has(day) || !usable.length) continue;
        const occupied = [
          ...(patientBusy.get(day) ?? []),
          ...(reservations.get(String(window.doctor._id))?.get(day) ?? []),
        ];
        const candidates = startsForDay({
          usable,
          occupied,
          day,
          duration,
          step,
          now,
          proposed: mode === 'proposal' ? query.startMinute : undefined,
        });
        if (mode === 'daily') {
          for (const start of candidates) times.add(start);
        } else if (!candidates.next().done) dates.add(day);
      }
      if (mode === 'proposal' && dates.size) break;
      if (
        mode === 'dates' &&
        dates.size === rangeDays(from < today ? today : from, until)
      )
        break;
    }
    if (!times.size && !dates.size) outcome = 'NO_USABLE_AVAILABILITY';
  }
  if (mode === 'dates')
    return {
      ...metadata,
      outcome,
      fromDate: from,
      toDate: until,
      availableDates: [...dates].sort(),
    };
  if (mode === 'proposal')
    return { ...metadata, outcome, available: dates.size > 0 };
  return {
    ...metadata,
    outcome,
    date: from,
    slots: [...times]
      .sort((a, b) => a - b)
      .map((time) => slot(from, time, duration)),
  };
}
