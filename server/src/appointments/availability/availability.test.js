import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../config/env.js';
import {
  evaluateDay,
  toUtcInterval,
  weekdays,
} from '../../scheduling/rules.js';
import { reserved } from '../rules.js';
import {
  datesQuery,
  evaluate,
  requestedDates,
  slot,
  startsForDay,
} from './rules.js';

const day = '2032-02-29';
const now = new Date('2032-02-28T00:00:00Z');
const range = (start, end) => ({ start, end });
const booked = (start, end) => toUtcInterval(day, range(start, end));
const starts = (usable, options = {}) => [
  ...startsForDay({
    day,
    now,
    usable,
    occupied: [],
    duration: 35,
    step: 15,
    ...options,
  }),
];
const window = (id, usable, date = day) => ({
  doctor: { _id: id },
  dates: [{ date, usable }],
});
const input = (windows, extra = {}) => ({
  windows,
  doctors: windows.map(({ doctor }) => doctor),
  query: {},
  from: day,
  until: day,
  service: 35,
  reservations: new Map(),
  patientBusy: new Map(),
  now,
  step: 15,
  deadline: Infinity,
  ...extra,
});

describe('availability slot calculation', () => {
  it('aligns to a whole-minute Manila grid even when work starts between points', () => {
    expect(starts([range(490, 555), range(785, 850)])).toEqual([
      495, 510, 795, 810,
    ]);
    expect(starts([range(490, 555)], { step: 20 })).toEqual([500, 520]);
    expect(starts([range(490, 555)], { duration: 70 })).toEqual([]);
  });

  it('uses the entire interval and half-open boundaries, including adjacent work', () => {
    const usable = [range(480, 500), range(500, 600), range(630, 700)];
    expect(
      starts(usable, {
        duration: 30,
        occupied: [booked(510, 540), booked(570, 575), booked(610, 640)],
      }),
    ).toEqual([480, 540, 645, 660]);
    expect(
      starts([range(480, 499), range(500, 520)], { duration: 30 }),
    ).toEqual([]);
  });

  it('uses schedule versions, breaks, partial and full leave, and replacements', () => {
    const hours = {
      work: [range(480, 600), range(780, 840)],
      breaks: [range(510, 525)],
    };
    const weekly = {
      from: day,
      until: null,
      state: 'CURRENT',
      days: Object.fromEntries(weekdays.map((item) => [item, hours])),
    };
    const options = { operational: true, review: false };
    const exception = { from: day, until: day, state: 'ACTIVE' };
    expect(starts(evaluateDay(day, [weekly], [], options).usable)).toEqual([
      525, 540, 555, 780, 795,
    ]);
    expect(
      starts(
        evaluateDay(
          day,
          [weekly],
          [{ ...exception, type: 'PARTIAL_DAY', interval: range(540, 570) }],
          options,
        ).usable,
      ),
    ).toEqual([780, 795]);
    expect(
      starts(
        evaluateDay(
          day,
          [weekly],
          [{ ...exception, type: 'FULL_DAY' }],
          options,
        ).usable,
      ),
    ).toEqual([]);
    expect(
      starts(
        evaluateDay(
          day,
          [weekly],
          [
            {
              ...exception,
              type: 'REPLACEMENT',
              hours: { work: [range(600, 660)], breaks: [] },
            },
          ],
          options,
        ).usable,
      ),
    ).toEqual([600, 615]);
    expect(
      evaluateDay(day, [weekly], [], { ...options, review: true }).usable,
    ).toEqual([]);
  });

  it('handles Manila midnight, elapsed minutes, alternative overlapping slots and exact duration', () => {
    expect(
      starts([range(0, 90)], { now: new Date('2032-02-28T16:00:00Z') }),
    ).toEqual([15, 30, 45]);
    expect(starts([range(1380, 1440)], { duration: 60 })).toEqual([1380]);
    expect(slot(day, 1380, 60)).toEqual({
      date: day,
      start: new Date('2032-02-29T15:00:00Z'),
      end: new Date('2032-02-29T16:00:00Z'),
      localStart: '23:00',
      localEnd: '24:00',
    });
  });

  it('deduplicates combined options and never stitches two Doctors together', () => {
    const windows = [
      window('one', [range(480, 542)]),
      window('two', [range(500, 545), range(555, 575)]),
      window('three', [range(575, 600)]),
    ];
    const result = evaluate(input(windows, { mode: 'daily' }));
    expect(result.slots.map(({ localStart }) => localStart)).toEqual([
      '08:00',
      '08:15',
      '08:30',
    ]);
    expect(result).toMatchObject({
      selectionMode: 'any_available_doctor',
      requiresApproval: true,
      reservesCapacity: false,
    });
    expect(result).not.toHaveProperty('doctors');
    const preferred = evaluate(
      input(windows.slice(1, 2), {
        mode: 'daily',
        query: { preferredDoctorRef: 'fixture' },
      }),
    );
    expect(preferred.slots.map(({ localStart }) => localStart)).toEqual([
      '08:30',
    ]);
    expect(preferred.selectionMode).toBe('preferred_doctor');
  });

  it('shares Patient and Doctor reservation logic with dates and proposal validation', () => {
    const windows = [
      window('one', [range(480, 600)]),
      window('two', [range(480, 600)]),
    ];
    const options = {
      patientBusy: new Map([[day, [booked(480, 510)]]]),
      reservations: new Map().set(
        'one',
        new Map().set(day, [booked(525, 600)]),
      ),
    };
    const daily = evaluate(input(windows, { ...options, mode: 'daily' }));
    expect(daily.slots.map(({ localStart }) => localStart)).toEqual([
      '08:30',
      '08:45',
      '09:00',
      '09:15',
    ]);
    expect(
      evaluate(input(windows, { ...options, mode: 'dates' })).availableDates,
    ).toEqual([day]);
    expect(
      evaluate(
        input(windows, {
          ...options,
          mode: 'proposal',
          query: { startMinute: 480 },
        }),
      ).available,
    ).toBe(false);
    expect(
      evaluate(
        input(windows, {
          ...options,
          mode: 'proposal',
          query: { startMinute: 510 },
        }),
      ).available,
    ).toBe(true);
    expect(() =>
      evaluate(
        input(windows, { mode: 'proposal', query: { startMinute: 511 } }),
      ),
    ).toThrow(expect.objectContaining({ code: 'INVALID_AVAILABILITY_GRID' }));
    expect(reserved).toEqual(['CONFIRMED', 'IN_PROGRESS']);
  });

  it('distinguishes elapsed, unstaffed and fully occupied dates without exposing identifiers', () => {
    const result = (windows, extra) =>
      evaluate(input(windows, { mode: 'dates', ...extra }));
    expect(result([], { now: new Date('2032-03-01T00:00:00Z') }).outcome).toBe(
      'ELAPSED_DATE',
    );
    expect(result([]).outcome).toBe('NO_ELIGIBLE_DOCTOR');
    const windows = [window('secret', [range(480, 540)])];
    const full = result(windows, {
      patientBusy: new Map([[day, [booked(480, 540)]]]),
    });
    expect(full).toMatchObject({
      outcome: 'NO_USABLE_AVAILABILITY',
      availableDates: [],
    });
    expect(JSON.stringify(full)).not.toContain('secret');
  });

  it('validates configured bounds, real dates, leap days and inclusive month/year crossings', () => {
    const env = parseEnv({});
    expect([
      env.APPOINTMENT_SLOT_INTERVAL_MINUTES,
      env.APPOINTMENT_AVAILABILITY_MAX_DAYS,
    ]).toEqual([15, 31]);
    for (const value of [0, 4, 121, 1.5, 'nonnumeric'])
      expect(() =>
        parseEnv({ APPOINTMENT_SLOT_INTERVAL_MINUTES: value }),
      ).toThrow();
    expect(() => parseEnv({ APPOINTMENT_AVAILABILITY_MAX_DAYS: 32 })).toThrow();
    expect(
      requestedDates({ fromDate: '2031-12-20', toDate: '2032-01-19' }, 31),
    ).toEqual({ from: '2031-12-20', until: '2032-01-19' });
    expect(() =>
      requestedDates({ fromDate: '2031-12-20', toDate: '2032-01-20' }, 31),
    ).toThrow(expect.objectContaining({ code: 'AVAILABILITY_QUERY_LIMIT' }));
    expect(() =>
      requestedDates({ fromDate: '2032-01-01', toDate: '2031-12-31' }, 31),
    ).toThrow(expect.objectContaining({ code: 'INVALID_AVAILABILITY_RANGE' }));
    const query = {
      patientProfileId: '507f1f77bcf86cd799439011',
      serviceRef: 'fa10986b-e641-4d51-90bd-c26751f5bcbf',
      fromDate: day,
      toDate: day,
    };
    expect(datesQuery.safeParse(query).success).toBe(true);
    expect(
      datesQuery.safeParse({ ...query, fromDate: '2031-02-29' }).success,
    ).toBe(false);
    expect(
      datesQuery.safeParse({ ...query, slotIntervalMinutes: 1 }).success,
    ).toBe(false);
  });

  it('preserves systematic duration, alignment and non-overlap invariants', () => {
    const usable = [range(490, 610), range(640, 740), range(780, 1000)];
    const occupied = [booked(500, 539), booked(701, 732), booked(881, 910)];
    for (const step of [5, 7, 15, 30, 120]) {
      for (const duration of [1, 11, 37, 95, 245]) {
        const options = {
          step,
          duration,
          occupied,
          now: new Date('2032-02-29T00:12:21Z'),
        };
        const expected = Array.from(
          { length: Math.ceil(1440 / step) },
          (_, index) => index * step,
        ).filter((minute) => {
          const { start, end } = booked(minute, minute + duration);
          return (
            start > options.now &&
            usable.some(
              (work) => minute >= work.start && minute + duration <= work.end,
            ) &&
            occupied.every((busy) => start >= busy.end || end <= busy.start)
          );
        });
        expect(starts(usable, options)).toEqual(expected);
      }
    }
  });
});
