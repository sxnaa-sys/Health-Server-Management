import { describe, expect, it } from 'vitest';
import { reportingSettings } from './config.js';
import {
  demographicPlan,
  evaluateDemographicPartition,
  publicPatientReports,
  registrationResult,
  geographicCatalog,
  withheldDemographic,
} from './patient-reports.js';

const settings = Object.fromEntries(
  Object.entries(reportingSettings).map(([key, schema]) => [
    key,
    schema.parse(undefined),
  ]),
);
const now = new Date('2026-12-12T16:00:00.000Z');
const month = {
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  timezone: 'Asia/Manila',
};
const age = () =>
  demographicPlan('patient_age_distribution', '2026-12-13', [], 100);
const counts = (entries) =>
  Object.entries(entries).map(([_id, value]) => ({ _id, value }));

describe('Patient reporting release policies', () => {
  it('publishes a complete closed month at threshold and preserves a real zero', () => {
    expect(
      registrationResult(
        month,
        'month',
        now,
        counts({ '2026-11-01': 5 }),
        settings,
      ),
    ).toMatchObject({
      availability: 'available',
      result: 5,
      buckets: [{ value: 5 }],
    });
    expect(registrationResult(month, 'month', now, [], settings).result).toBe(
      0,
    );
  });

  it.each([1, 4])(
    'withholds the total and bucket when the monthly count is %d',
    (amount) => {
      const result = registrationResult(
        month,
        'month',
        now,
        counts({ '2026-11-01': amount }),
        settings,
      );
      expect(result).toMatchObject({
        availability: 'suppressed',
        result: null,
        buckets: [{ value: null }],
      });
    },
  );

  it.each([
    ['day', month],
    ['week', month],
    ['month', { ...month, startDate: '2026-11-02' }],
    ['month', { ...month, startDate: '2026-10-01' }],
    ['month', { ...month, startDate: '2026-12-01', endDate: '2026-12-13' }],
  ])(
    'withholds noncanonical %s requests and all derived observations',
    (granularity, range) => {
      const result = registrationResult(
        range,
        granularity,
        now,
        counts({ '2026-11-01': 30 }),
        settings,
      );
      expect(result.result).toBeNull();
      expect(result.availability).toBe('unavailable');
      expect(result.buckets.every((bucket) => bucket.value === null)).toBe(
        true,
      );
    },
  );

  it('includes unknown profiles in the all-profile denominator, and distinguishes zero', () => {
    const result = evaluateDemographicPartition(
      age().categories,
      counts({
        age_0_4: 60,
        age_5_12: 30,
        unknown: 10,
      }),
      5,
    );
    expect(result.total).toBe(100);
    expect(
      result.cells.filter((row) => row.value).map((row) => row.percentage),
    ).toEqual([60, 30, 10]);
    expect(result.cells.find((row) => row.key === 'age_13_17').percentage).toBe(
      0,
    );
    const empty = evaluateDemographicPartition(age().categories, [], 5);
    expect(empty.total).toBe(0);
    expect(
      empty.cells.every(
        (row) =>
          row.value === 0 &&
          row.percentage === null &&
          row.percentageAvailability === 'not_applicable',
      ),
    ).toBe(true);
  });

  it('withholds all cells, percentages and the denominator when small cells could be reconstructed', () => {
    const output = evaluateDemographicPartition(
      age().categories,
      counts({
        age_0_4: 42,
        age_5_12: 35,
        age_13_17: 3,
        age_18_24: 20,
      }),
      5,
    );
    expect(output.total).toBeNull();
    expect(
      output.cells.every(
        (row) => row.value === null && row.percentage === null,
      ),
    ).toBe(true);
  });

  it('keeps publicly visible metadata uniform across repeated sensitive reports', () => {
    const view = (entries) =>
      withheldDemographic(
        'patient_age_distribution',
        '2026-12-13',
        age(),
        counts(entries),
        settings,
      );
    expect(view({ age_0_4: 9, unknown: 5 })).toEqual(
      view({ age_0_4: 10, unknown: 4 }),
    );
    expect(view({}).denominator.count).toBeNull();
    expect(view({}).categories.at(-1).key).toBe('unknown');
  });

  it('lists each report with stable bilingual labels and respects the configured output cap', async () => {
    const reports = publicPatientReports();
    expect(new Set(reports.map((report) => report.reportId)).size).toBe(7);
    expect(reports.every(({ label }) => label.en && label.fil)).toBe(true);
    expect(
      demographicPlan('patient_age_distribution', '2026-12-13', [], 7),
    ).toBeNull();
    const places = await geographicCatalog();
    expect(places.version).toBe('2026-Q3');
    expect(
      demographicPlan(
        'patient_municipality_distribution',
        '2026-12-13',
        places,
        100,
      ),
    ).toBeNull();
    expect(
      demographicPlan(
        'patient_municipality_distribution',
        '2026-12-13',
        places,
        2000,
      )?.categories.find(({ key }) => key === '0500511000'),
    ).toMatchObject({ label: { en: 'Manito', fil: 'Manito' } });
  });
});
