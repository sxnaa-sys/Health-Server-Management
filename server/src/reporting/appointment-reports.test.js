import { describe, expect, it } from 'vitest';
import {
  appointmentDisclosure,
  appointmentOutcomeRates,
  appointmentMetricRelease,
  evaluateAppointmentCells,
  publicAppointmentReports,
} from './appointment-reports.js';
import { reportingBuckets, reportingPeriod } from './calendar.js';

const env = {
  REPORTING_MAX_CATEGORY_BUCKETS: 100,
  REPORTING_SMALL_CELL_THRESHOLD: 5,
  REPORTING_DEFAULT_RANGE_DAYS: 30,
  REPORTING_MAX_RANGE_DAYS: 366,
};
const now = new Date('2026-03-10T10:45:00Z');

describe('appointment cohorts', () => {
  it('calculates the approved original-request and scheduled-cohort percentages', () => {
    expect(
      appointmentOutcomeRates(
        { total: 100, confirmed: 60, rejected: 20, cancelled: 10 },
        { completed: 75, noShow: 15 },
      ),
    ).toEqual({
      request_decision_rate: {
        availability: 'available',
        numerator: 80,
        denominator: 100,
        value: 80,
      },
      confirmation_rate: {
        availability: 'available',
        numerator: 60,
        denominator: 80,
        value: 75,
      },
      completion_outcome_rate: {
        availability: 'available',
        numerator: 75,
        denominator: 90,
        value: 83.33,
      },
      no_show_outcome_rate: {
        availability: 'available',
        numerator: 15,
        denominator: 90,
        value: 16.67,
      },
      cancellation_rate: {
        availability: 'available',
        numerator: 10,
        denominator: 100,
        value: 10,
      },
    });
  });

  it('marks empty denominators as not applicable and incomplete evidence as unavailable', () => {
    const rates = appointmentOutcomeRates({ total: 0 }, { invalid: 1 });
    expect(rates.request_decision_rate).toMatchObject({
      availability: 'not_applicable',
      value: null,
    });
    expect(rates.completion_outcome_rate).toEqual({
      availability: 'unavailable',
      numerator: null,
      denominator: null,
      value: null,
    });
  });
});

describe('appointment disclosure', () => {
  it('withholds complementary cells and counts below five and recognizes true zero internally', () => {
    const partition = evaluateAppointmentCells(
      [{ value: 9 }, { value: 3 }],
      env,
    );
    expect(partition).toMatchObject({
      availability: 'suppressed',
      total: null,
      cells: [{ value: null }, { value: null }],
    });
    expect(evaluateAppointmentCells([{ value: 0 }], env).total).toBe(0);
  });

  it('offers stable bilingual metadata and uses the same report IDs for foundational releases', () => {
    const definitions = publicAppointmentReports();
    expect(definitions).toHaveLength(15);
    expect(new Set(definitions.map((item) => item.reportId)).size).toBe(15);
    for (const definition of definitions) {
      expect(definition.label.en).toBeTruthy();
      expect(definition.label.fil).toBeTruthy();
      expect(definition).not.toHaveProperty('counts');
    }
    for (const report of Object.values(appointmentMetricRelease))
      expect(definitions.some(({ reportId }) => reportId === report)).toBe(
        true,
      );
  });

  it.each([
    ['month', '2026-02-01', '2026-02-28', 'TEMPORAL_RELEASE_WITHHELD'],
    ['month', '2026-02-01', '2026-02-27', 'CANONICAL_CLOSED_MONTH_REQUIRED'],
    ['week', '2026-02-01', '2026-02-28', 'CANONICAL_CLOSED_MONTH_REQUIRED'],
    ['day', '2026-02-01', '2026-02-28', 'CANONICAL_CLOSED_MONTH_REQUIRED'],
    ['month', '2026-01-01', '2026-02-28', 'CANONICAL_CLOSED_MONTH_REQUIRED'],
  ])(
    'exposes no dependent values in a %s request from %s to %s',
    (granularity, startDate, endDate, reason) => {
      const period = reportingPeriod({ startDate, endDate }, now, env);
      const buckets = reportingBuckets(period, granularity, 366);
      const result = appointmentDisclosure(
        'appointment_outcome_rates',
        now,
        { startDate, endDate },
        granularity,
        buckets,
      );
      expect(result).toMatchObject({
        availability: 'unavailable',
        value: null,
        observationCutoff: now,
        reason,
      });
      expect(
        result.rates.every(
          (rate) => rate.counts === null && rate.value === null,
        ),
      ).toBe(true);
      expect(result.buckets.every((bucket) => bucket.value === null)).toBe(
        true,
      );
    },
  );
});
