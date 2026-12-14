import { manilaDate } from '../auth/policy.js';
import { reservationOverlap, reserved } from '../appointments/rules.js';
import {
  applies,
  date,
  evaluateDay,
  interval,
  shiftDay,
  subtract,
  toUtcInterval,
  weekday,
} from '../scheduling/rules.js';
import {
  percentWithEvidence,
  privateMeasure,
  totalMeasure,
  suppressRelated,
} from './doctor-statistics.js';

export const workloadLimits = Object.freeze({
  doctors: 128,
  rows: 2000,
  doctorDays: 8000,
});

export const validInstant = (value) =>
  value instanceof Date && Number.isFinite(+value);

export function unionIntervals(input) {
  const ordered = [...input].sort((a, b) => a.start - b.start || a.end - b.end);
  const result = [];
  for (const { start, end } of ordered) {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start >= end
    )
      throw new Error('Invalid interval evidence.');
    const last = result.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else result.push({ start, end });
  }
  return result;
}

export function intersectIntervals(left, right) {
  const cells = [];
  let a = 0;
  let b = 0;
  while (a < left.length && b < right.length) {
    const start = Math.max(left[a].start, right[b].start);
    const end = Math.min(left[a].end, right[b].end);
    if (start < end) cells.push({ start, end });
    if (left[a].end < right[b].end) a++;
    else b++;
  }
  return cells;
}

export const durationOf = (rows) =>
  rows.reduce((sum, row) => sum + row.end - row.start, 0);
const validDate = (value) => date.safeParse(value).success;
const projection = {
  doctorId: 1,
  from: 1,
  until: 1,
  state: 1,
  timezone: 1,
};
const unsupportedDate = (field, optional = false) => ({
  $cond: [
    { $eq: [{ $type: field }, 'string'] },
    {
      $ne: [
        field,
        {
          $dateToString: {
            format: '%Y-%m-%d',
            onNull: '',
            date: {
              $dateFromString: {
                dateString: field,
                format: '%Y-%m-%d',
                onError: null,
              },
            },
          },
        },
      ],
    },
    optional
      ? { $not: [{ $in: [{ $type: field }, ['null', 'missing']] }] }
      : true,
  ],
});
const dateScope = (period) => ({
  // Include malformed date evidence so it cannot silently become a valid zero.
  $or: [
    {
      from: { $lte: period.endDate },
      $or: [{ until: null }, { until: { $gte: period.startDate } }],
    },
    {
      $expr: {
        $or: [
          unsupportedDate('$from'),
          unsupportedDate('$until', true),
          {
            $and: [
              { $eq: [{ $type: '$until' }, 'string'] },
              { $gt: ['$from', '$until'] },
            ],
          },
        ],
      },
    },
  ],
});

export function scheduleSourcePipeline(ids, period, exceptions) {
  return [
    {
      $match: {
        doctorId: { $in: ids },
        ...dateScope(period),
        ...(exceptions ? {} : { state: { $ne: 'WITHDRAWN' } }),
      },
    },
    { $limit: workloadLimits.rows + 1 },
    {
      $project: {
        ...projection,
        ...(exceptions
          ? { type: 1, interval: 1, hours: 1, cancelledFrom: 1 }
          : { days: 1 }),
      },
    },
  ];
}

export function reservationSourcePipeline(ids, period) {
  return [
    {
      $match: {
        doctorId: { $in: ids },
        status: { $in: reserved },
        $or: [
          reservationOverlap({ start: period.first, end: period.after }),
          {
            $expr: {
              $or: [
                { $ne: [{ $type: '$scheduled.start' }, 'date'] },
                { $ne: [{ $type: '$scheduled.end' }, 'date'] },
                { $gte: ['$scheduled.start', '$scheduled.end'] },
              ],
            },
          },
        ],
      },
    },
    { $limit: workloadLimits.rows + 1 },
    { $project: { doctorId: 1, scheduled: 1, 'serviceSnapshot.duration': 1 } },
  ];
}

function validScope(row, exception) {
  return (
    row.timezone === 'Asia/Manila' &&
    validDate(row.from) &&
    (exception || row.until != null
      ? validDate(row.until) && row.from <= row.until
      : true) &&
    (!exception ||
      (row.state === 'ACTIVE' && row.cancelledFrom === undefined) ||
      (row.state === 'CANCELLED' &&
        validDate(row.cancelledFrom) &&
        row.cancelledFrom >= row.from))
  );
}

function minuteIntervals(day, source) {
  return unionIntervals(
    source.map((row) => {
      const { start, end } = toUtcInterval(day, row);
      return { start: +start, end: +end };
    }),
  );
}

export function calculateScheduleDay(
  day,
  versions,
  exceptions,
  operational,
  review,
) {
  if (
    versions.some((row) => !validScope(row, false)) ||
    exceptions.some((row) => !validScope(row, true))
  )
    return { base: null, effective: null, usable: null };
  const applicable = versions.filter((row) => applies(row, day));
  const configured = applicable[0]?.days?.[weekday(day)];
  let base = null;
  if (
    applicable.length === 1 &&
    Array.isArray(configured?.work) &&
    Array.isArray(configured.breaks) &&
    ['CURRENT', 'SUPERSEDED'].includes(applicable[0].state) &&
    [...configured.work, ...configured.breaks].every(
      (slot) => interval.safeParse(slot).success,
    )
  ) {
    const work = minuteIntervals(day, configured.work);
    const breaks = intersectIntervals(
      work,
      minuteIntervals(day, configured.breaks),
    );
    const gross = durationOf(work);
    const scheduledBreak = durationOf(breaks);
    base = { gross, scheduledBreak, net: gross - scheduledBreak };
  }
  const evaluated = evaluateDay(day, versions, exceptions, {
    operational,
    review,
  });
  const reliable =
    evaluated.state !== 'INTEGRITY' &&
    evaluated.state !== 'NO_SCHEDULE' &&
    (base !== null || evaluated.replacement || evaluated.fullDay);
  return {
    base,
    effective: reliable ? minuteIntervals(day, evaluated.effective) : null,
    usable: reliable ? minuteIntervals(day, evaluated.usable) : null,
  };
}

function normalizeReservations(rows) {
  const seen = new Map();
  for (const { _id, scheduled, serviceSnapshot } of rows) {
    if (
      !validInstant(scheduled?.start) ||
      !validInstant(scheduled?.end) ||
      scheduled.start >= scheduled.end ||
      manilaDate(scheduled.start) !== scheduled.date ||
      manilaDate(new Date(+scheduled.end - 1)) !== scheduled.date ||
      !Number.isSafeInteger(serviceSnapshot?.duration) ||
      serviceSnapshot.duration <= 0 ||
      +scheduled.end - +scheduled.start !== serviceSnapshot.duration * 60_000
    )
      return null;
    const cell = { start: +scheduled.start, end: +scheduled.end };
    const old = seen.get(String(_id));
    if (old && (old.start !== cell.start || old.end !== cell.end)) return null;
    seen.set(String(_id), cell);
  }
  const intervals = [...seen.values()];
  const combined = unionIntervals(intervals);
  if (durationOf(intervals) !== durationOf(combined)) return null;
  return { combined, individual: intervals };
}

export function intersectCapacity(working, reservations, period, now) {
  const range = [{ start: +period.first, end: +period.after }];
  const effective = intersectIntervals(working, range);
  const reserved = intersectIntervals(reservations, range);
  const reservedWorking = intersectIntervals(effective, reserved);
  const unreserved = subtract(effective, reserved);
  const remaining =
    +now < +period.after
      ? intersectIntervals(unreserved, [
          { start: Math.max(+now, +period.first), end: +period.after },
        ])
      : [];
  const measures = {
    effective: durationOf(effective),
    reserved: durationOf(reserved),
    reservedWorking: durationOf(reservedWorking),
    unreserved: durationOf(unreserved),
    remaining: durationOf(remaining),
  };
  if (measures.reservedWorking + measures.unreserved !== measures.effective)
    throw new Error('Inconsistent working capacity.');
  return measures;
}

function groupByDoctor(rows) {
  const result = new Map();
  for (const row of rows) {
    const key = String(row.doctorId);
    const group = result.get(key) ?? [];
    group.push(row);
    result.set(key, group);
  }
  return result;
}

const fields = [
  'gross',
  'scheduledBreak',
  'net',
  'effective',
  'reserved',
  'reservedWorking',
  'unreserved',
  'remaining',
];
export function calculateCapacity(
  doctors,
  versions,
  exceptions,
  reservedRows,
  period,
  now,
  historical,
  threshold,
) {
  const byVersion = groupByDoctor(versions);
  const byException = groupByDoctor(exceptions);
  const byReservation = groupByDoctor(reservedRows);
  const result = [];
  for (const doctor of doctors) {
    const id = String(doctor._id);
    const weekly = byVersion.get(id) ?? [];
    const overrides = byException.get(id) ?? [];
    if (historical && !weekly.length && !overrides.length) continue;
    const measured = { gross: 0, scheduledBreak: 0, net: 0 };
    const spans = [];
    let validBase = true;
    let validEffective = true;
    for (
      let day = period.startDate;
      day <= period.endDate;
      day = shiftDay(day, 1)
    ) {
      const intervals = calculateScheduleDay(
        day,
        weekly,
        overrides,
        !historical,
        doctor.scheduleReviewRequired === true,
      );
      if (intervals.base) {
        for (const metric of ['gross', 'scheduledBreak', 'net'])
          measured[metric] += intervals.base[metric];
      } else validBase = false;
      const selected = historical ? intervals.effective : intervals.usable;
      if (selected) spans.push(...selected);
      else validEffective = false;
    }
    if (!validBase)
      for (const key of ['gross', 'scheduledBreak', 'net'])
        measured[key] = null;
    const reservations = historical
      ? null
      : normalizeReservations(byReservation.get(id) ?? []);
    const working = validEffective ? unionIntervals(spans) : [];
    const available =
      reservations && validEffective
        ? intersectCapacity(working, reservations.combined, period, now)
        : {
            effective: validEffective
              ? durationOf(unionIntervals(spans))
              : null,
            reserved: reservations
              ? durationOf(
                  intersectIntervals(reservations.combined, [
                    { start: +period.first, end: +period.after },
                  ]),
                )
              : null,
            reservedWorking: null,
            unreserved: null,
            remaining: null,
          };
    result.push({
      ...measured,
      ...available,
      appointments:
        reservations?.individual.filter(
          ({ start, end }) => start < +period.after && end > +period.first,
        ).length ?? 0,
      workingAppointments:
        reservations && validEffective
          ? reservations.individual.filter(
              (cell) =>
                intersectIntervals(
                  intersectIntervals(
                    [cell],
                    [{ start: +period.first, end: +period.after }],
                  ),
                  working,
                ).length,
            ).length
          : 0,
    });
  }
  const totals = Object.fromEntries(
    fields.map((key) => [
      key,
      historical && !result.length
        ? null
        : totalMeasure(result.map((row) => row[key])),
    ]),
  );
  const measures = Object.fromEntries(
    fields.map((key) => [
      key,
      privateMeasure(
        totals[key],
        result.filter((row) => row[key] > 0).length,
        ['reserved', 'reservedWorking'].includes(key)
          ? result.reduce(
              (count, row) =>
                count +
                (key === 'reservedWorking'
                  ? row.workingAppointments
                  : row.appointments),
              0,
            )
          : undefined,
        threshold,
      ),
    ]),
  );
  for (const [key, field] of [
    ['occupancyRate', 'reservedWorking'],
    ['unreservedRate', 'unreserved'],
  ])
    measures[key] = percentWithEvidence(
      totals[field],
      totals.effective,
      result.filter((row) => row.effective > 0).length,
      undefined,
      threshold,
    );
  suppressRelated(measures, ['gross', 'scheduledBreak', 'net']);
  suppressRelated(measures, [
    'effective',
    'reserved',
    'reservedWorking',
    'unreserved',
    'remaining',
    'occupancyRate',
    'unreservedRate',
  ]);
  return measures;
}
