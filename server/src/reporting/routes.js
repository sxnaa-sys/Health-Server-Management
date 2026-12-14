import { reportingSelections } from '@manito/shared';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../middleware/errors.js';
import { reportingSessionValid, hasRecentStaffMfa } from '../auth/session.js';
import { notificationRuntimeDatabaseAllowed } from '../notifications/indexes.js';
import { date } from '../scheduling/rules.js';
import { validateRequest } from '../validators/request.js';
import { granularities } from './calendar.js';
import { registry } from './metrics.js';
import { demographicIds } from './patient-reports.js';
import {
  activityReports,
  outcomeReport,
  serviceReports,
} from './appointment-reports.js';
import {
  reportingEnabled,
  ReportingError,
  reportingService,
} from './service.js';

const empty = z.strictObject({});
const root = '/admin/reporting';
const minute = 60_000;
const maximumTracked = 1024;

export function aggregateQuery(maximum) {
  return z.strictObject({
    metrics: z
      .string()
      .max(480)
      .transform((value) => value.split(','))
      .pipe(
        z
          .array(z.enum([...registry.keys()]))
          .min(1)
          .max(maximum)
          .refine((metrics) => new Set(metrics).size === metrics.length),
      ),
    startDate: date.optional(),
    endDate: date.optional(),
    granularity: z.enum(granularities).optional(),
  });
}

export function mountReporting(router, { env, clock, authenticated }) {
  if (!reportingEnabled(env)) return;
  const service = reportingService(env, clock);
  // Reporting writes are limited to access audits. This quota is intentionally
  // process-local and never consumes the durable booking, login or SMS buckets.
  const clients = new Map();
  const error = (res, status, code) =>
    sendError(res, status, code, 'Reporting operation unavailable.');
  const throttle = (req, res, next) => {
    const now = clock();
    const key = req.principal.userId;
    let bucket = clients.get(key);
    if (!bucket || now >= bucket.until) {
      if (!bucket && clients.size >= maximumTracked) {
        for (const [id, entry] of clients)
          if (now >= entry.until) clients.delete(id);
        if (clients.size >= maximumTracked)
          return error(res, 429, 'RATE_LIMIT_EXCEEDED');
      }
      bucket = { until: now + minute, count: 0 };
      clients.set(key, bucket);
    }
    if (bucket.count >= env.REPORTING_REQUESTS_PER_MINUTE) {
      res.set(
        'Retry-After',
        String(Math.max(1, Math.ceil((bucket.until - now) / 1000))),
      );
      return error(res, 429, 'RATE_LIMIT_EXCEEDED');
    }
    bucket.count += 1;
    next();
  };
  const protectedRoute = [
    (_req, res, next) =>
      notificationRuntimeDatabaseAllowed(env, mongoose.connection.db)
        ? next()
        : error(res, 503, 'REPORTING_UNAVAILABLE'),
    ...authenticated,
    (req, res, next) =>
      req.principal.role === 'ADMIN' &&
      req.principal.mfaVerified &&
      !req.principal.localAdminPassword
        ? next()
        : error(res, 403, 'REPORTING_DENIED'),
    throttle,
  ];
  const failure = (res, item) =>
    item instanceof ReportingError
      ? error(res, item.status, item.code)
      : error(res, 503, 'REPORTING_UNAVAILABLE');
  const noStore = (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  };
  const context = (req, requiresRecentMfa = false) => ({
    principal: req.principal,
    requestId: req.requestId,
    verifySession: async (budget) => {
      let deadline;
      try {
        const remaining = budget();
        const session = await Promise.race([
          new Promise((resolve, reject) =>
            req.sessionStore.get(req.sessionID, (error, record) =>
              error ? reject(error) : resolve(record),
            ),
          ),
          new Promise((_, reject) => {
            deadline = setTimeout(
              () => reject(new ReportingError('REPORTING_TIMEOUT', 503)),
              remaining,
            );
          }),
        ]);
        if (
          !reportingSessionValid(
            session,
            req.principal,
            clock(),
            requiresRecentMfa,
          )
        )
          throw new ReportingError(
            requiresRecentMfa ? 'REPORTING_EXPORT_DENIED' : 'REPORTING_DENIED',
            403,
          );
      } finally {
        clearTimeout(deadline);
      }
    },
  });
  function route(path, schema, work) {
    router.get(
      root + path,
      noStore,
      ...protectedRoute,
      validateRequest('query', schema),
      async (req, res) => {
        try {
          const data = await work(context(req), res.locals.validated.query);
          return res.json({ ok: true, data });
        } catch (item) {
          return failure(res, item);
        }
      },
    );
  }
  route('/metrics', empty, service.definitions);
  route(
    '/patients/registrations',
    aggregateQuery(env.REPORTING_MAX_METRICS_PER_REQUEST).omit({
      metrics: true,
    }),
    service.registrations,
  );
  route(
    '/patients/demographics',
    z.strictObject({
      report: z.enum(demographicIds).default('patient_age_distribution'),
    }),
    service.demographics,
  );
  const periodQuery = aggregateQuery(
    env.REPORTING_MAX_METRICS_PER_REQUEST,
  ).omit({ metrics: true });
  route(
    '/appointments/activity',
    periodQuery.extend({
      report: z
        .enum(Object.keys(activityReports))
        .default('appointment_request_activity'),
    }),
    service.appointments,
  );
  route('/appointments/outcomes', periodQuery, (ctx, input) =>
    service.appointments(ctx, { ...input, report: outcomeReport }),
  );
  route(
    '/services/utilization',
    periodQuery.extend({
      report: z
        .enum(Object.keys(serviceReports))
        .default('healthcare_service_utilization'),
    }),
    service.appointments,
  );
  route('/doctors/workload', periodQuery, (ctx, input) =>
    service.doctors(ctx, { ...input, report: 'doctor_workload' }),
  );
  route('/doctors/availability', periodQuery, (ctx, input) =>
    service.doctors(ctx, { ...input, report: 'doctor_availability' }),
  );
  route('/doctors/consultation-duration', periodQuery, (ctx, input) =>
    service.doctors(ctx, { ...input, report: 'doctor_consultation_duration' }),
  );
  route(
    '/aggregate',
    aggregateQuery(env.REPORTING_MAX_METRICS_PER_REQUEST),
    service.aggregate,
  );
  const selections = new Map(
    reportingSelections.map((item) => [item.id, item]),
  );
  const exportBody = periodQuery
    .extend({
      report: z.enum([...selections.keys()]),
      locale: z.enum(['en', 'fil']),
    })
    .refine(({ report, startDate, endDate, granularity }) =>
      selections.get(report).dated
        ? Boolean(startDate) === Boolean(endDate)
        : !startDate && !endDate && !granularity,
    );
  const exports = new Map();
  let rendering = 0;
  const burst = 3;
  const concurrent = 2;
  const requestReport = (ctx, selection, input) => {
    const query = { ...selection.input, ...input };
    switch (selection.route) {
      case 'aggregate':
        return service.aggregate(ctx, query);
      case 'registrations':
        return service.registrations(ctx, query);
      case 'demographics':
        return service.demographics(ctx, query);
      case 'appointments/outcomes':
        return service.appointments(ctx, { ...query, report: outcomeReport });
      default:
        return selection.area === 'doctors'
          ? service.doctors(ctx, { ...query, report: selection.id })
          : service.appointments(ctx, query);
    }
  };
  function render(path, format, type, extension) {
    router.post(
      root + path,
      noStore,
      ...protectedRoute,
      validateRequest('query', empty),
      (req, res, next) =>
        req.hasDuplicateReportFields
          ? error(res, 400, 'VALIDATION_ERROR')
          : next(),
      validateRequest('body', exportBody),
      async (req, res) => {
        if (!hasRecentStaffMfa(req.session?.auth, clock()))
          return error(res, 403, 'MFA_REQUIRED');
        const key = req.principal.userId;
        const now = clock();
        for (const [owner, quota] of exports)
          if (quota.until <= now && !quota.running) exports.delete(owner);
        const quota = exports.get(key) ?? {
          until: now + minute,
          count: 0,
          running: false,
        };
        if (quota.until <= now && !quota.running)
          Object.assign(quota, { until: now + minute, count: 0 });
        if (
          rendering >= concurrent ||
          quota.running ||
          quota.count >= burst ||
          (!exports.has(key) && exports.size >= maximumTracked)
        ) {
          res.set(
            'Retry-After',
            String(Math.max(1, Math.ceil((quota.until - now) / 1000))),
          );
          return error(res, 429, 'REPORTING_EXPORT_LIMIT');
        }
        quota.running = true;
        quota.count++;
        exports.set(key, quota);
        rendering++;
        const cancellation = new AbortController();
        const cancel = () => {
          if (!res.writableEnded)
            cancellation.abort(
              new ReportingError('REPORTING_EXPORT_CANCELLED', 503),
            );
        };
        res.once('close', cancel);
        if (res.destroyed) cancel();
        const { report, locale, ...input } = res.locals.validated.body;
        try {
          const selection = selections.get(report);
          const document = await requestReport(
            {
              ...context(req, true),
              export: {
                selection,
                format,
                locale,
                signal: cancellation.signal,
              },
            },
            selection,
            input,
          );
          return res
            .set({
              'Cache-Control': 'no-store',
              'Content-Type': type,
              'Content-Disposition':
                'attachment; filename="manito-' +
                report +
                '.' +
                extension +
                '"',
              'X-Content-Type-Options': 'nosniff',
            })
            .send(document);
        } catch (item) {
          if (!res.destroyed) return failure(res, item);
          return undefined;
        } finally {
          res.off('close', cancel);
          rendering--;
          quota.running = false;
        }
      },
    );
  }
  render('/export/csv', 'csv', 'text/csv; charset=utf-8', 'csv');
  render('/export/pdf', 'pdf', 'application/pdf', 'pdf');
  render('/print', 'print', 'text/html; charset=utf-8', 'html');
}
