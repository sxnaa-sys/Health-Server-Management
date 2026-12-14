import { z } from 'zod';

const bounded = (fallback, max, min = 1) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

export const reportingSettings = {
  REPORTING_ENABLED: z.enum(['true', 'false']).default('false'),
  REPORTING_DEFAULT_RANGE_DAYS: bounded(30, 366),
  REPORTING_MAX_RANGE_DAYS: bounded(366, 366),
  REPORTING_MAX_DAILY_BUCKETS: bounded(366, 366),
  REPORTING_QUERY_TIMEOUT_MS: bounded(5000, 5000),
  REPORTING_MAX_METRICS_PER_REQUEST: bounded(10, 10),
  REPORTING_MAX_CATEGORY_BUCKETS: bounded(100, 100),
  REPORTING_SMALL_CELL_THRESHOLD: bounded(5, 100, 5),
  REPORTING_REQUESTS_PER_MINUTE: bounded(12, 60),
};

export function validReportingSettings(env) {
  return (
    env.REPORTING_DEFAULT_RANGE_DAYS <= env.REPORTING_MAX_RANGE_DAYS &&
    env.REPORTING_DEFAULT_RANGE_DAYS <= env.REPORTING_MAX_DAILY_BUCKETS
  );
}
