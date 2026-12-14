import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, test } from 'vitest';
import { reportingBuckets, reportingPeriod } from './calendar.js';
import { reportingSettings, validReportingSettings } from './config.js';
import { publicDefinitions } from './metrics.js';
import { aggregateQuery } from './routes.js';
import {
  normalizeSeries,
  percentage,
  sensitivePartition,
} from './statistics.js';

const settings = Object.fromEntries(
  Object.entries(reportingSettings).map(([key, schema]) => [
    key,
    schema.parse(undefined),
  ]),
);
const now = new Date('2026-12-14T16:00:00.000Z');
const period = (startDate, endDate) =>
  reportingPeriod({ startDate, endDate }, now, settings);

describe('Manila reporting dates', () => {
  it('uses inclusive local calendar days and an exclusive UTC end', () => {
    const result = period('2026-12-15', '2026-12-15');
    expect(result.first.toISOString()).toBe('2026-12-14T16:00:00.000Z');
    expect(result.after.toISOString()).toBe('2026-12-15T16:00:00.000Z');
    const historical = period('1990-05-21', '1990-05-21');
    expect(historical.first.toISOString()).toBe('1990-05-20T16:00:00.000Z');
    expect(historical.after.toISOString()).toBe('1990-05-21T15:00:00.000Z');
  });

  it('defaults to 30 local days including today', () => {
    expect(period()).toMatchObject({
      startDate: '2026-11-16',
      endDate: '2026-12-15',
    });
  });

  it('enforces the inclusive maximum across a leap year', () => {
    expect(period('2024-01-01', '2024-12-31')).not.toBeNull();
    expect(period('2023-12-31', '2024-12-31')).toBeNull();
    expect(period('2025-02-29', '2025-03-01')).toBeNull();
    expect(period(undefined, 'invalid')).toBeNull();
    expect(period('2026-12-15', '2026-12-14')).toBeNull();
    expect(period('2026-12-15', '2026-12-16')).toBeNull();
  });

  it('uses Monday weeks, clips both edges and applies the result limit', () => {
    const selected = period('2024-02-28', '2024-03-05');
    expect(reportingBuckets(selected, 'week', 2)).toEqual([
      {
        key: '2024-02-26',
        startDate: '2024-02-28',
        endDate: '2024-03-03',
        partial: true,
      },
      {
        key: '2024-03-04',
        startDate: '2024-03-04',
        endDate: '2024-03-05',
        partial: true,
      },
    ]);
    expect(reportingBuckets(selected, 'week', 1)).toBeNull();
  });

  it('includes February 29 and rolls months and years correctly', () => {
    const leap = period('2024-02-28', '2024-03-01');
    expect(reportingBuckets(leap, 'day', 3).map(({ key }) => key)).toEqual([
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(
      reportingBuckets(period('2024-12-29', '2025-02-02'), 'month', 3),
    ).toEqual([
      {
        key: '2024-12-01',
        startDate: '2024-12-29',
        endDate: '2024-12-31',
        partial: true,
      },
      {
        key: '2025-01-01',
        startDate: '2025-01-01',
        endDate: '2025-01-31',
        partial: false,
      },
      {
        key: '2025-02-01',
        startDate: '2025-02-01',
        endDate: '2025-02-02',
        partial: true,
      },
    ]);
  });

  it('produces identical periods with different host timezones', () => {
    const program =
      "import { reportingPeriod } from './calendar.js'; process.stdout.write(JSON.stringify(reportingPeriod({}, new Date('2026-12-14T16:00:00Z'), { REPORTING_DEFAULT_RANGE_DAYS: 30, REPORTING_MAX_RANGE_DAYS: 366 })));";
    const run = (TZ) =>
      execFileSync(process.execPath, ['--input-type=module', '-e', program], {
        cwd: fileURLToPath(new URL('.', import.meta.url)),
        env: { ...process.env, TZ },
        encoding: 'utf8',
      });
    expect(run('America/Los_Angeles')).toBe(run('Asia/Manila'));
  });
});

describe('reporting contracts', () => {
  it('lists only safe approved versioned definitions with English and Filipino labels', () => {
    const definitions = publicDefinitions();
    expect(definitions).toHaveLength(11);
    expect(new Set(definitions.map(({ metric }) => metric)).size).toBe(11);
    const versions = new Map([
      ['patient_profiles_registered', 3],
      ['appointment_requests_total', 2],
      ['appointments_scheduled_total', 2],
      ['appointments_completed_total', 2],
    ]);
    for (const item of definitions) {
      expect(item).toMatchObject({
        definitionVersion: versions.get(item.metric) ?? 1,
        label: { en: expect.any(String), fil: expect.any(String) },
        filters: [],
      });
      expect(Object.keys(item).sort()).toEqual(
        [
          'availability',
          'dateRange',
          'definitionVersion',
          'description',
          'filters',
          'granularities',
          'kind',
          'label',
          'metric',
          'unit',
          ...(item.attribution ? ['attribution'] : []),
          ...(item.releasePolicy ? ['releasePolicy'] : []),
        ].sort(),
      );
    }
  });

  test.each([
    { metrics: 'unknown' },
    { metrics: 'patient_profiles_total,patient_profiles_total' },
    { metrics: ['patient_profiles_total'] },
    { metrics: 'patient_profiles_total', grouping: 'unapproved' },
    { metrics: 'patient_profiles_total', startDate: '2025-02-29' },
    { metrics: 'patient_profiles_total', granularity: 'year' },
    { metrics: 'patient_profiles_total,doctor_profiles_total' },
  ])('rejects out-of-contract reporting inputs %#', (input) => {
    expect(aggregateQuery(1).safeParse(input).success).toBe(false);
  });

  it('accepts the allowlisted metric and group and validates configuration coherence', () => {
    expect(
      aggregateQuery(2).parse({
        metrics: 'appointment_requests_total',
        granularity: 'week',
      }).metrics,
    ).toEqual(['appointment_requests_total']);
    expect(validReportingSettings(settings)).toBe(true);
    expect(
      validReportingSettings({ ...settings, REPORTING_MAX_DAILY_BUCKETS: 10 }),
    ).toBe(false);
    expect(
      reportingSettings.REPORTING_SMALL_CELL_THRESHOLD.safeParse(4).success,
    ).toBe(false);
  });

  it('returns explicit zero buckets only when data is available', () => {
    const buckets = reportingBuckets(
      period('2026-12-14', '2026-12-15'),
      'day',
      2,
    );
    const rows = [{ _id: '2026-12-15', value: 3 }];
    expect(normalizeSeries(buckets, rows).map(({ value }) => value)).toEqual([
      0, 3,
    ]);
    expect(
      normalizeSeries(buckets, [], 'unavailable').map(({ value }) => value),
    ).toEqual([null, null]);
  });

  it('returns numerator and denominator, rounds to two digits and identifies zero denominators', () => {
    expect(percentage(2, 3)).toEqual({
      numerator: 2,
      denominator: 3,
      value: 66.67,
      availability: 'available',
    });
    expect(percentage(0, 0)).toEqual({
      numerator: 0,
      denominator: 0,
      value: null,
      availability: 'not_applicable',
    });
    expect(() => percentage(4, 3)).toThrow();
    expect(() => percentage(-1, 3)).toThrow();
  });

  it('withholds all complementary cells and totals for a small positive sensitive group', () => {
    const cells = [
      { key: 'a', value: 4 },
      { key: 'b', value: 18 },
      { key: 'c', value: 0 },
    ];
    expect(sensitivePartition(cells)).toEqual({
      availability: 'unavailable',
      cells: [],
      total: null,
    });
    const result = sensitivePartition(cells, { fixedPartition: true });
    expect(result.availability).toBe('suppressed');
    expect(result.total).toBeNull();
    expect(result.cells.map(({ value }) => value)).toEqual([null, null, null]);
    const safe = sensitivePartition(
      [
        { key: 'a', value: 5 },
        { key: 'b', value: 0 },
      ],
      { fixedPartition: true },
    );
    expect(safe.total).toBe(5);
    expect(safe.cells.map(({ value }) => value)).toEqual([5, 0]);
  });
});
