import { describe, expect, it } from 'vitest';
import { manilaDate } from '../auth/policy.js';
import {
  applies,
  calendarInput,
  day,
  date,
  evaluateDay,
  exceptionConflict,
  exceptionInput,
  interval,
  rangeDays,
  shiftDay,
  subtract,
  toUtcInterval,
  week,
  weekday,
  weekdays,
  weeklyInput,
} from './rules.js';

const period = (start, end) => ({ start, end });
const hours = (work = [], breaks = []) => ({ work, breaks });
const empty = () => Object.fromEntries(weekdays.map((key) => [key, hours()]));
const monday = '2028-02-28';
const weekRow = {
  from: monday,
  until: '2028-03-02',
  state: 'CURRENT',
  days: {
    ...empty(),
    mon: hours([period(480, 960)], [period(720, 780)]),
  },
};
const block = (type, fields = {}) => ({
  from: monday,
  until: monday,
  state: 'ACTIVE',
  type,
  ...fields,
});

describe('Manila scheduling contracts', () => {
  it('normalizes multiple adjacent intervals and rejects invalid boundaries', () => {
    expect(
      day.parse(
        hours(
          [period(21, 1440), period(0, 21)],
          [period(0, 1), period(23, 31)],
        ),
      ),
    ).toEqual(
      hours([period(0, 21), period(21, 1440)], [period(0, 1), period(23, 31)]),
    );
    for (const value of [
      period(10, 10),
      period(1439, 0),
      period(1440, 1440),
      period(-1, 20),
      period(10.5, 22),
      { start: '08:00', end: '09:00' },
    ])
      expect(interval.safeParse(value).success).toBe(false);
    for (const value of [
      hours([period(1, 5), period(4, 9)]),
      hours([period(1, 5), period(1, 5)]),
      hours([period(1, 5), period(5, 10)], [period(3, 6)]),
      hours([period(1, 10)], [period(3, 6), period(4, 7)]),
    ])
      expect(day.safeParse(value).success).toBe(false);
    expect(week.safeParse(empty()).success).toBe(true);
    expect(week.safeParse({ mon: hours() }).success).toBe(false);
  });
  it('handles gaps, future schedule selection and inclusive date periods', () => {
    expect(applies(weekRow, weekRow.until)).toBe(true);
    expect(applies(weekRow, shiftDay(weekRow.until, 1))).toBe(false);
    expect(
      evaluateDay('2028-02-27', [weekRow], [], { operational: true }).state,
    ).toBe('NO_SCHEDULE');
    expect(
      evaluateDay('2028-02-29', [weekRow], [], { operational: true }).state,
    ).toBe('NON_WORKING');
    expect(
      weeklyInput.safeParse({
        revision: 0,
        confirmed: true,
        days: empty(),
        from: '2028-03-01',
        until: monday,
      }).success,
    ).toBe(false);
    expect(
      calendarInput.safeParse({ from: monday, until: '2028-04-02' }).success,
    ).toBe(false);
  });
  it('subtracts work across boundaries without merging or returning negative intervals', () => {
    expect(
      subtract(
        [period(20, 60), period(65, 90)],
        [period(0, 30), period(35, 40), period(55, 70), period(90, 100)],
      ),
    ).toEqual([period(30, 35), period(40, 55), period(70, 90)]);
    expect(subtract([period(5, 11)], [period(5, 11)])).toEqual([]);
    expect(subtract([], [period(5, 11)])).toEqual([]);
    expect(
      evaluateDay(
        monday,
        [
          {
            ...weekRow,
            days: { ...empty(), mon: hours([period(1, 2)], [period(1, 2)]) },
          },
        ],
        [],
        { operational: true },
      ).state,
    ).toBe('NON_WORKING');
  });
  it('applies full-day, replacement, and partial rules in deterministic order', () => {
    const replacement = block('REPLACEMENT', {
      hours: hours([period(800, 960)], [period(830, 840)]),
    });
    const partial = block('PARTIAL_DAY', { interval: period(880, 940) });
    const leave = block('FULL_DAY', { until: '2028-03-02' });
    const result = (rows) =>
      evaluateDay(monday, [weekRow], rows, { operational: true });
    expect(result([replacement, partial]).effective).toEqual([
      period(800, 830),
      period(840, 880),
      period(940, 960),
    ]);
    expect(result([replacement, partial, leave]).effective).toEqual([]);
    expect(
      result([
        replacement,
        { ...leave, cancelledFrom: monday, state: 'CANCELLED' },
      ]).replacement,
    ).toBe(true);
    expect(
      result([block('PARTIAL_DAY', { interval: period(1000, 1100) })]).noEffect,
    ).toBe(true);
    expect(
      evaluateDay(monday, [], [replacement], { operational: true }).state,
    ).toBe('WORKING');
    expect(
      evaluateDay(
        '2028-02-29',
        [weekRow],
        [{ ...replacement, from: '2028-02-29', until: '2028-02-29' }],
        { operational: true },
      ).state,
    ).toBe('WORKING');
    expect(result([replacement, replacement]).state).toBe('INTEGRITY');
    expect(
      evaluateDay(monday, [weekRow, weekRow], [], { operational: true }).state,
    ).toBe('INTEGRITY');
  });
  it('preserves configured times when operational, service, or review gates deny usable intervals', () => {
    for (const state of [
      { operational: false },
      { operational: true, review: true },
      { operational: true, service: false },
    ]) {
      const result = evaluateDay(monday, [weekRow], [], state);
      expect(result.configured).toEqual([period(480, 960)]);
      expect(result.effective).toEqual([period(480, 720), period(780, 960)]);
      expect(result.usable).toEqual([]);
    }
  });
  it('requires acknowledgment for full-day precedence and denies redundant exceptions', () => {
    const partial = block('PARTIAL_DAY', { interval: period(10, 20) });
    const leave = block('FULL_DAY', { until: '2028-03-02' });
    expect(exceptionConflict(leave, [partial])).toBe('ACKNOWLEDGE_PARTIAL');
    expect(
      exceptionConflict({ ...leave, acknowledgePartial: true }, [partial]),
    ).toBeUndefined();
    expect(exceptionConflict(leave, [leave])).toBe('CONFLICT');
    expect(exceptionConflict(partial, [leave])).toBe('CONFLICT');
    expect(
      exceptionConflict({ ...partial, interval: period(20, 25) }, [partial]),
    ).toBeUndefined();
    expect(exceptionConflict(partial, [partial])).toBe('CONFLICT');
    expect(
      exceptionInput.safeParse({
        ...leave,
        state: undefined,
        revision: 0,
        confirmed: true,
        reason: 'LEAVE',
        until: '2029-03-03',
      }).success,
    ).toBe(false);
  });
  it('uses the Manila date boundary and calendar arithmetic independently of host timezone', () => {
    expect(manilaDate(new Date('2028-02-28T15:59:59Z'))).toBe(monday);
    expect(manilaDate(new Date('2028-02-28T16:00:00Z'))).toBe('2028-02-29');
    expect(date.safeParse('2027-02-29').success).toBe(false);
    expect(shiftDay('2027-12-31', 1)).toBe('2028-01-01');
    expect(shiftDay(monday, 2)).toBe('2028-03-01');
    expect(weekday(monday)).toBe('mon');
    expect(rangeDays(monday, '2028-03-01')).toBe(3);
    const utc = toUtcInterval('2028-03-01', period(480, 960));
    expect(utc.start.toISOString()).toBe('2028-03-01T00:00:00.000Z');
    expect(utc.end.toISOString()).toBe('2028-03-01T08:00:00.000Z');
  });
});
