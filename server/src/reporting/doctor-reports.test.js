import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { reportingBuckets, reportingPeriod } from './calendar.js';
import {
  calculateCapacity,
  calculateScheduleDay,
  intersectCapacity,
  unionIntervals,
} from './doctor-capacity.js';
import { doctorDisclosure, publicDoctorReports } from './doctor-reports.js';
import { calculateOutcomes, elapsedDuration } from './doctor-workload.js';
import { percentWithEvidence, privateMeasure } from './doctor-statistics.js';

const minute = 60_000;
const day = '2026-12-15';
const when = (offset) =>
  new Date(+new Date(day + 'T00:00:00+08:00') + offset * minute);
const interval = (start, end) => ({ start, end });
const utc = (start, end) => interval(+when(start), +when(end));
const base = {
  from: day,
  until: null,
  timezone: 'Asia/Manila',
  state: 'CURRENT',
  days: { tue: { work: [interval(480, 1020)], breaks: [interval(720, 780)] } },
};
const exception = {
  from: day,
  until: day,
  timezone: 'Asia/Manila',
  type: 'PARTIAL_DAY',
  state: 'ACTIVE',
  interval: interval(840, 960),
};
const now = when(800);
const period = {
  startDate: day,
  endDate: day,
  first: when(0),
  after: when(1440),
};
const env = { REPORTING_DEFAULT_RANGE_DAYS: 30, REPORTING_MAX_RANGE_DAYS: 366 };
const mid = (rows) => rows.map((row) => [row.start, row.end]);
const threshold = 5;
const identifier = () => new Types.ObjectId();

describe('Doctor capacity in Manila calendar time', () => {
  it('unions overlapping and adjacent intervals without losing per-Doctor time', () => {
    expect(
      mid(
        unionIntervals([
          interval(5, 10),
          interval(1, 4),
          interval(4, 6),
          interval(15, 20),
        ]),
      ),
    ).toEqual([
      [1, 10],
      [15, 20],
    ]);
    expect(() => unionIntervals([interval(5, 4)])).toThrow();
  });

  it('distinguishes gross, scheduled breaks, net capacity and effective exceptions', () => {
    const result = calculateScheduleDay(day, [base], [exception], true, false);
    expect(result.base).toEqual({
      gross: 540 * minute,
      scheduledBreak: 60 * minute,
      net: 480 * minute,
    });
    expect(result.effective).toEqual([
      utc(480, 720),
      utc(780, 840),
      utc(960, 1020),
    ]);
    expect(
      calculateScheduleDay(day, [base], [exception], true, true).usable,
    ).toEqual([]);
  });

  it('intersects a legacy partial break with working time and withholds an invalid effective schedule', () => {
    const legacy = {
      ...base,
      days: {
        tue: { work: [interval(480, 600)], breaks: [interval(450, 510)] },
      },
    };
    expect(calculateScheduleDay(day, [legacy], [], true, false)).toMatchObject({
      base: { scheduledBreak: 30 * minute, net: 90 * minute },
      effective: null,
      usable: null,
    });
  });

  it('preserves the operational exception order and cancellation date', () => {
    const full = { ...exception, type: 'FULL_DAY', until: '2026-12-16' };
    const replacement = {
      ...exception,
      type: 'REPLACEMENT',
      hours: { work: [interval(900, 1200)], breaks: [] },
    };
    expect(
      calculateScheduleDay(day, [base], [full, replacement], true, false)
        .effective,
    ).toEqual([]);
    const cancelled = {
      ...full,
      state: 'CANCELLED',
      cancelledFrom: '2026-12-16',
    };
    expect(
      calculateScheduleDay(day, [base], [cancelled], true, false).effective,
    ).toEqual([]);
    const nextBase = {
      ...base,
      days: { wed: { work: [interval(480, 600)], breaks: [] } },
    };
    expect(
      calculateScheduleDay('2026-12-16', [nextBase], [cancelled], true, false)
        .effective,
    ).toHaveLength(1);
    expect(
      calculateScheduleDay(day, [base], [replacement], true, false).effective,
    ).toEqual([utc(900, 1200)]);
    expect(
      calculateScheduleDay(
        day,
        [base],
        [exception, { ...exception, interval: interval(900, 1000) }],
        true,
        false,
      ).effective,
    ).toBeNull();
  });

  it('distinguishes a known non-working day, missing schedule and competing versions', () => {
    const empty = { ...base, days: { tue: { work: [], breaks: [] } } };
    expect(calculateScheduleDay(day, [empty], [], true, false).base.gross).toBe(
      0,
    );
    expect(calculateScheduleDay(day, [], [], true, false).base).toBeNull();
    expect(
      calculateScheduleDay(day, [base, empty], [], true, false).effective,
    ).toBeNull();
  });

  it('clips reservations to working time and future remaining time, without using all booked time as occupancy', () => {
    const working = calculateScheduleDay(
      day,
      [base],
      [exception],
      true,
      false,
    ).effective;
    const result = intersectCapacity(
      working,
      [utc(660, 810), utc(960, 1020)],
      period,
      now,
    );
    expect(result).toEqual({
      effective: 360 * minute,
      reserved: 210 * minute,
      reservedWorking: 150 * minute,
      unreserved: 210 * minute,
      remaining: 30 * minute,
    });
  });

  it('weights aggregate rates by duration and separates historical recorded evidence', () => {
    const doctors = Array.from({ length: 10 }, () => ({ _id: identifier() }));
    const schedules = doctors.map((doctor, i) => ({
      ...base,
      doctorId: doctor._id,
      days: { tue: { work: [interval(480, i < 5 ? 960 : 600)], breaks: [] } },
    }));
    const reservations = doctors.map((doctor, i) => ({
      _id: identifier(),
      doctorId: doctor._id,
      scheduled: { date: day, start: when(480), end: when(i < 5 ? 720 : 600) },
      serviceSnapshot: { duration: i < 5 ? 240 : 120 },
    }));
    const measured = calculateCapacity(
      doctors,
      schedules,
      [],
      reservations,
      period,
      now,
      false,
      threshold,
    );
    expect(measured.occupancyRate.value).toBe(60);
    expect(measured.unreservedRate.value).toBe(40);
    const recorded = calculateCapacity(
      doctors,
      schedules,
      [],
      reservations,
      period,
      now,
      true,
      threshold,
    );
    expect(recorded.effective.value).toBe(3000 * minute);
    expect(recorded.occupancyRate).toMatchObject({
      availability: 'unavailable',
      value: null,
    });
  });

  it('rejects overlapping reservations from different logical appointments', () => {
    const id = identifier();
    const reserve = (start, end) => ({
      _id: identifier(),
      doctorId: id,
      scheduled: { date: day, start: when(start), end: when(end) },
      serviceSnapshot: { duration: end - start },
    });
    const result = calculateCapacity(
      [{ _id: id }],
      [{ ...base, doctorId: id }],
      [],
      [reserve(500, 560), reserve(530, 600)],
      period,
      now,
      false,
      threshold,
    );
    expect(result.reserved.availability).toBe('unavailable');
    expect(result.reservedWorking.availability).toBe('unavailable');
  });
});

function terminal(duration, kind = 'COMPLETED') {
  const doctorId = identifier();
  const scheduled = { start: when(480), end: when(510) };
  const evidence = { current: { ...scheduled, doctorId } };
  const row = {
    status: kind,
    scheduled,
    startedAt: when(480),
    completedAt: when(480 + (duration ?? 30)),
  };
  row.history = [
    ...(duration === null || kind === 'NO_SHOW'
      ? []
      : [
          {
            eventType: 'APPOINTMENT_STARTED',
            occurredAt: row.startedAt,
            appointmentChange: {
              ...evidence,
              from: 'CONFIRMED',
              to: 'IN_PROGRESS',
              actorKind: 'DOCTOR',
            },
          },
        ]),
    {
      eventType:
        kind === 'COMPLETED' ? 'APPOINTMENT_COMPLETED' : 'APPOINTMENT_NO_SHOW',
      occurredAt: kind === 'COMPLETED' ? row.completedAt : when(550),
      appointmentChange: {
        ...evidence,
        from: kind === 'COMPLETED' ? 'IN_PROGRESS' : 'CONFIRMED',
        to: kind,
        actorKind: 'DOCTOR',
      },
    },
  ];
  return row;
}

describe('Historical Doctor outcomes and coverage', () => {
  it('uses consistent cohorts and actual elapsed duration instead of scheduled minutes', () => {
    const completed = Array.from({ length: 5 }, () =>
      [20, 35, 45, 30, null].map((time) => terminal(time)),
    ).flat();
    const noShows = Array.from({ length: 5 }, () => terminal(null, 'NO_SHOW'));
    const result = calculateOutcomes(
      [...completed, ...noShows],
      period,
      now,
      threshold,
      false,
    );
    expect(result.durationTotal.value).toBe(650 * minute);
    expect(result.durationMean.value).toBe(32.5 * minute);
    expect(result.durationCoverage).toMatchObject({
      numerator: 20,
      denominator: 25,
      value: 80,
    });
    expect(result.completionRate.value).toBe(83.33);
    expect(result.noShowRate.value).toBe(16.67);
  });

  it('accepts coherent zero duration and rejects reversed, missing or contradictory evidence', () => {
    const row = terminal(0);
    const complete = {
      occurred: row.completedAt,
      doctorId: String(row.history[0].appointmentChange.current.doctorId),
      scheduled: row.scheduled,
    };
    expect(elapsedDuration(row, complete, now)).toBe(0);
    expect(
      elapsedDuration({ ...row, startedAt: when(490) }, complete, now),
    ).toBeNull();
    expect(elapsedDuration({ ...row, history: [] }, complete, now)).toBeNull();
    expect(
      calculateOutcomes(
        [{ ...row, history: [] }],
        period,
        now,
        threshold,
        false,
      ).completed.availability,
    ).toBe('unavailable');
    expect(
      calculateOutcomes([], period, now, threshold, false).completionRate
        .availability,
    ).toBe('not_applicable');
  });

  it('suppresses small contributor populations and complementary numerator subsets', () => {
    expect(
      privateMeasure(40 * 60 * minute, 1, undefined, threshold).availability,
    ).toBe('suppressed');
    expect(privateMeasure(10, 5, 4, threshold).availability).toBe('suppressed');
    expect(percentWithEvidence(0, 0, 0, 0, threshold).availability).toBe(
      'not_applicable',
    );
    const rows = [
      ...Array.from({ length: 5 }, () => terminal(30)),
      terminal(null, 'NO_SHOW'),
    ];
    const outcome = calculateOutcomes(rows, period, now, threshold, false);
    expect(outcome.completionRate.value).toBeNull();
    expect(outcome.noShowRate.denominator).toBeNull();
  });
});

describe('Doctor reporting public contract', () => {
  it('keeps stable withheld projections and allows future dates only when the contract opts in', () => {
    const future = { startDate: '2026-12-16', endDate: '2026-12-17' };
    expect(reportingPeriod(future, now, env)).toBeNull();
    expect(
      reportingPeriod(future, now, env, { allowFuture: true }).endDate,
    ).toBe('2026-12-17');
    const result = doctorDisclosure('doctor_availability', {
      period,
      now,
      granularity: 'day',
      buckets: reportingBuckets(period, 'day', 1),
    });
    expect(result.availability).toBe('unavailable');
    expect(result.measures.every(({ value }) => value === null)).toBe(true);
    expect(publicDoctorReports()).toHaveLength(3);
  });
});
