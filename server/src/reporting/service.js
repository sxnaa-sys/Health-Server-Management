import { listCollectionNames } from '../auth/indexes.js';
import { defenseEnabled } from '../config/defense.js';
import { presentReport } from '@manito/shared';
import mongoose from 'mongoose';
import { actor, source } from '../appointments/access.js';
import { availabilityDatabaseAllowed } from '../appointments/availability/service.js';
import { Appointment } from '../appointments/models.js';
import { AppointmentError } from '../appointments/rules.js';
import {
  AuditLog,
  DoctorProfile,
  PatientProfile,
  User,
} from '../auth/models.js';
import { doctorProfileComplete } from '../catalog/eligibility.js';
import { manilaDate } from '../auth/policy.js';
import { Specialty } from '../catalog/models.js';
import { verifyNotificationRuntimeDatabase } from '../notifications/indexes.js';
import { Notification } from '../notifications/models.js';
import { normalizeSeries } from './statistics.js';
import { publicDefinitions, registry } from './metrics.js';
import { reportingIndexesReady } from './indexes.js';
import { reportingBuckets, reportingPeriod, timezone } from './calendar.js';
import {
  demographicPlan,
  patientReportLabels,
  publicPatientReports,
  registrationCreationPipeline,
  registrationReport,
  registrationReportVersion,
  registrationResult,
  geographicCatalog,
  withheldDemographic,
} from './patient-reports.js';

import {
  appointmentDisclosure,
  appointmentMetricRelease,
  appointmentReportCalculation,
  evaluateAppointmentCells,
  getAppointmentReport,
  outcomeReport,
  publicAppointmentReports,
} from './appointment-reports.js';

import { ScheduleException, WeeklySchedule } from '../scheduling/models.js';
import {
  doctorDisclosure,
  doctorReportCalculation,
  publicDoctorReports,
} from './doctor-reports.js';

import { generateReport } from './export-formats.js';

function reportDiscovery() {
  return {
    metrics: publicDefinitions(),
    patientReports: publicPatientReports(),
    patientReportLabels,
    appointmentReports: publicAppointmentReports(),
    doctorReports: publicDoctorReports(),
  };
}

export const reportingEnabled = (env) =>
  (process.env.NODE_ENV === 'test' || defenseEnabled(env)) &&
  env.REPORTING_ENABLED === 'true';

export class ReportingError extends Error {
  constructor(code, status) {
    super('Reporting operation unavailable.');
    this.code = code;
    this.status = status;
  }
}
const fail = (code, status = 503) => {
  throw new ReportingError(code, status);
};

function lookup(model, field, as, filter = {}) {
  return {
    $lookup: {
      from: model.collection.name,
      localField: field,
      foreignField: '_id',
      as,
      pipeline: [{ $match: filter }, { $project: { _id: 1 } }],
    },
  };
}

export function metricPipeline(definition, period, granularity) {
  if (definition.evidence === 'patient_creation')
    return registrationCreationPipeline(period, granularity);
  if (definition.kind === 'current')
    return [
      { $match: definition.match },
      ...definition.stages,
      { $count: 'value' },
    ];
  const stages = [
    {
      $match: {
        ...definition.match,
        [definition.timestamp]: {
          $type: 'date',
          $gte: period.first,
          $lt: period.after,
        },
      },
    },
    {
      $match: {
        $expr: { $eq: [{ $type: '$' + definition.timestamp }, 'date'] },
      },
    },
    {
      $project: {
        _id: 0,
        entity: '$' + (definition.distinct ?? '_id'),
        occurred: '$' + definition.timestamp,
      },
    },
  ];
  if (definition.distinct) {
    stages.push({
      $group: { _id: '$entity', occurred: { $min: '$occurred' } },
    });
    if (definition.evidence === 'receipt')
      stages.push(lookup(Notification, '_id', 'parent'));
    else stages.push(lookup(Appointment, '_id', 'parent'));
  }
  const start = {
    $dateTrunc: {
      date: '$occurred',
      unit: granularity,
      timezone,
      ...(granularity === 'week' && { startOfWeek: 'monday' }),
    },
  };
  stages.push(
    {
      $group: {
        _id: { $dateToString: { date: start, format: '%Y-%m-%d', timezone } },
        value: { $sum: definition.distinct ? { $size: '$parent' } : 1 },
        ...(definition.distinct && {
          invalid: {
            $sum: { $cond: [{ $eq: [{ $size: '$parent' }, 0] }, 1, 0] },
          },
        }),
      },
    },
    { $sort: { _id: 1 } },
  );
  return stages;
}

export function simulationEvidenceGap(period, now) {
  const timestamp = '$simulationReceipt.executedAt';
  const validTime = (field) => ({ $eq: [{ $type: field }, 'date'] });
  return [
    {
      $match: {
        mode: 'simulation',
        $or: [
          { status: 'SIMULATED' },
          { 'simulationReceipt.outcome': 'SIMULATED' },
        ],
      },
    },
    {
      $match: {
        $expr: {
          $or: [
            {
              $and: [
                { $eq: ['$simulationReceipt.outcome', 'SIMULATED'] },
                {
                  $or: [
                    { $not: [validTime(timestamp)] },
                    { $gt: [timestamp, now] },
                    { $ne: [{ $type: '$notificationId' }, 'objectId'] },
                  ],
                },
              ],
            },
            {
              $and: [
                { $eq: ['$status', 'SIMULATED'] },
                {
                  $ne: [
                    { $ifNull: ['$simulationReceipt.outcome', 'missing'] },
                    'SIMULATED',
                  ],
                },
                {
                  $or: [
                    { $not: [validTime('$finishedAt')] },
                    {
                      $and: [
                        { $gte: ['$finishedAt', period.first] },
                        { $lt: ['$finishedAt', period.after] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    { $limit: 1 },
    { $project: { _id: 0, missing: { $literal: true } } },
  ];
}

function sourcesFor(metrics) {
  return [
    ...new Set(
      metrics.flatMap((key) => {
        const definition = registry.get(key);
        if (key === 'doctor_schedule')
          return [
            DoctorProfile.collection.name,
            User.collection.name,
            Specialty.collection.name,
            WeeklySchedule.collection.name,
            ScheduleException.collection.name,
          ];
        if (key === 'doctor_reservations') return [Appointment.collection.name];
        if (key === 'doctor_outcomes')
          return [Appointment.collection.name, AuditLog.collection.name];
        if (key === 'appointment_current_source')
          return [Appointment.collection.name];
        if (key === 'appointment_lifecycle')
          return [Appointment.collection.name, AuditLog.collection.name];
        return [
          definition.model.collection.name,
          ...(definition.evidence === 'completion'
            ? [Appointment.collection.name]
            : []),
          ...(definition.evidence === 'receipt'
            ? [Notification.collection.name]
            : []),
          ...(key === 'doctor_profiles_eligible'
            ? [User.collection.name, Specialty.collection.name]
            : []),
        ];
      }),
    ),
  ];
}

export function reportingService(env, clock = Date.now) {
  const connection = mongoose.connection;
  const use = async (ctx, operation, input, work) => {
    if (
      ctx.principal?.role !== 'ADMIN' ||
      !ctx.principal.mfaVerified ||
      ctx.principal.localAdminPassword
    )
      fail('REPORTING_DENIED', 403);
    const { db } = connection;
    const delivery = ctx.export;
    const deadline = performance.now() + env.REPORTING_QUERY_TIMEOUT_MS;
    const budget = () => {
      delivery?.signal?.throwIfAborted();
      const left = Math.floor(deadline - performance.now());
      if (left < 1) fail('REPORTING_TIMEOUT');
      return left;
    };
    let session;
    let authorized = false;
    let auditPeriod;
    const verifyRelease = async () => {
      await ctx.verifySession(budget);
      const account = await source(
        User,
        ctx.principal.userId,
        'role status mfaEnabled securityVersion adminLocalOnly',
        undefined,
        false,
        budget(),
      );
      if (
        account?.role !== 'ADMIN' ||
        account.status !== 'ACTIVE' ||
        account.securityVersion !== ctx.principal.securityVersion ||
        account.mfaEnabled !== true ||
        account.adminLocalOnly
      )
        fail('REPORTING_DENIED', 403);
      budget();
    };
    const audit = (outcome, failure, auditSession) =>
      AuditLog.create(
        [
          {
            eventType: 'REPORTING_ACCESSED',
            resourceType: 'REPORTING',
            actorAccountId: ctx.principal.userId,
            requestId: ctx.requestId,
            occurredAt: new Date(clock()),
            outcome,
            metadata: { role: 'ADMIN' },
            reportingAccess: {
              operation: delivery ? 'REPORT_EXPORT' : operation,
              ...(delivery && {
                format: delivery.format,
                locale: delivery.locale,
              }),
              metrics: (delivery
                ? [delivery.selection.id]
                : (input?.metrics ?? [])
              ).map((metric) => ({
                metric,
                definitionVersion:
                  registry.get(metric)?.definitionVersion ??
                  (metric === registrationReport
                    ? registrationReportVersion
                    : 1),
              })),
              ...auditPeriod,
              failure,
            },
          },
        ],
        { session: auditSession },
      );

    try {
      if (
        !reportingEnabled(env) ||
        !availabilityDatabaseAllowed(env, db) ||
        !(await verifyNotificationRuntimeDatabase(env, db))
      )
        fail('REPORTING_UNAVAILABLE');
      session = await connection.startSession();
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        maxCommitTimeMS: budget(),
      });
      await actor(ctx, session, false, budget());
      authorized = true;
      const now = new Date(clock());
      const query = (model, pipeline) =>
        model
          .aggregate(pipeline)
          .session(session)
          .option({ maxTimeMS: budget(), allowDiskUse: false })
          .exec();
      const requireSources = async (metricIds) => {
        const required = sourcesFor(metricIds);
        const collections = await listCollectionNames(db, {
          maxTimeMS: budget(),
        });
        if (
          required.some((name) => !collections.has(name)) ||
          !(await reportingIndexesReady(db, metricIds, budget()))
        )
          fail('REPORTING_INDEXES_REQUIRED');
      };
      const payload = await work({
        query,
        budget,
        now,
        requireSources,
        setPeriod: (period) => {
          auditPeriod = period;
        },
      });
      budget();
      const response = {
        ...payload,
        generatedAt: new Date(clock()).toISOString(),
        timezone,
      };
      let document;
      if (delivery) {
        try {
          const projection = presentReport(
            delivery.selection,
            response,
            reportDiscovery(),
          );
          document = await generateReport(
            delivery.format,
            projection,
            delivery.locale,
            budget,
            delivery.signal,
          );
        } catch (error) {
          const cause = error.code ?? error.message;
          const code = [
            'REPORTING_EXPORT_LIMIT',
            'REPORTING_EXPORT_CANCELLED',
            'REPORTING_TIMEOUT',
          ].includes(cause)
            ? cause
            : 'REPORTING_EXPORT_GENERATION';
          fail(code);
        }
      }
      await verifyRelease();
      try {
        await audit('SUCCESS', undefined, session);
      } catch {
        fail('REPORTING_AUDIT_UNAVAILABLE');
      }
      budget();
      try {
        await session.commitTransaction();
      } catch (error) {
        if (error?.hasErrorLabel?.('UnknownTransactionCommitResult'))
          fail('REPORTING_COMMIT_UNCERTAIN');
        throw error;
      }
      await verifyRelease();
      return delivery
        ? document
        : { ...response, generatedAt: new Date(clock()) };
    } catch (error) {
      if (session?.inTransaction())
        await session.abortTransaction().catch(() => {});
      const safe =
        error instanceof ReportingError
          ? error
          : error instanceof AppointmentError
            ? new ReportingError('REPORTING_DENIED', 403)
            : new ReportingError(
                error.code === 'REPORTING_DOCTOR_SCOPE_LIMIT'
                  ? error.code
                  : error.code === 50 || performance.now() >= deadline
                    ? 'REPORTING_TIMEOUT'
                    : 'REPORTING_UNAVAILABLE',
                503,
              );
      if (authorized && safe.code !== 'REPORTING_AUDIT_UNAVAILABLE') {
        try {
          await audit('FAILURE', safe.code);
        } catch {
          fail('REPORTING_AUDIT_UNAVAILABLE');
        }
      }
      throw safe;
    } finally {
      await session?.endSession();
    }
  };

  function readPeriod(input, now, setPeriod, options) {
    const period = reportingPeriod(input, now, env, options);
    if (!period) fail('REPORTING_INVALID_PERIOD', 400);
    const granularity = input.granularity ?? 'day';
    const buckets = reportingBuckets(
      period,
      granularity,
      env.REPORTING_MAX_DAILY_BUCKETS,
    );
    if (!buckets) fail('REPORTING_BUCKET_LIMIT', 400);
    const scope = {
      startDate: period.startDate,
      endDate: period.endDate,
      timezone,
    };
    setPeriod({
      startDate: scope.startDate,
      endDate: scope.endDate,
      granularity,
    });
    return { period, scope, granularity, buckets };
  }

  async function getRegistration(period, scope, granularity, now, query) {
    const preview = registrationResult(scope, granularity, now, [], env);
    if (preview.availability === 'unavailable') return preview;
    const definition = registry.get('patient_profiles_registered');
    const rows = await query(
      definition.model,
      metricPipeline(definition, period, granularity),
    );
    return registrationResult(scope, granularity, now, rows, env);
  }

  return {
    definitions: (ctx) => use(ctx, 'METRICS', undefined, reportDiscovery),
    doctors: (ctx, { report, ...input }) =>
      use(
        ctx,
        'DOCTOR_REPORT',
        { metrics: [report] },
        async ({ query, now, requireSources, budget, setPeriod }) => {
          const capacity = report === 'doctor_availability';
          const dated = readPeriod(input, now, setPeriod, {
            allowFuture: capacity,
          });
          const currentCapacity =
            capacity && dated.period.startDate >= manilaDate(now);
          await requireSources(
            capacity
              ? [
                  'doctor_schedule',
                  ...(currentCapacity ? ['doctor_reservations'] : []),
                ]
              : [
                  'doctor_outcomes',
                  ...(report === 'doctor_workload'
                    ? ['appointments_scheduled_total']
                    : []),
                ],
          );
          await doctorReportCalculation(report, {
            ...dated,
            now,
            query,
            budget,
            env,
          });
          return doctorDisclosure(report, {
            ...dated,
            period: dated.scope,
            now,
          });
        },
      ),
    appointments: (ctx, { report, ...input }) =>
      use(
        ctx,
        'APPOINTMENT_REPORT',
        { metrics: [report] },
        async ({ query, now, requireSources, setPeriod }) => {
          const definition = getAppointmentReport(report);
          const current = definition.dateAttribution === 'current_state';
          if (
            current &&
            (input.startDate || input.endDate || input.granularity)
          )
            fail('REPORTING_PERIOD_NOT_APPLICABLE', 400);
          const dated = current ? {} : readPeriod(input, now, setPeriod);
          let sources = [
            definition.metric ??
              (report === 'healthcare_service_demand'
                ? 'appointment_requests_total'
                : 'appointment_current_source'),
          ];
          if (report === outcomeReport)
            sources = [
              'appointment_requests_total',
              'appointments_scheduled_total',
              'appointment_lifecycle',
            ];
          else if (definition.dateAttribution === 'event_occurrence')
            sources = [
              ...(definition.metric ? [definition.metric] : []),
              'appointment_lifecycle',
            ];
          await requireSources(sources);
          if (
            definition.metric &&
            definition.metric !== 'appointments_completed_total'
          ) {
            const metric = registry.get(definition.metric);
            evaluateAppointmentCells(
              await query(
                metric.model,
                metricPipeline(metric, dated.period, dated.granularity),
              ),
              env,
            );
          } else {
            await appointmentReportCalculation(
              report,
              { ...dated, now },
              query,
              env,
            );
          }
          return appointmentDisclosure(
            report,
            now,
            dated.scope,
            dated.granularity,
            dated.buckets,
          );
        },
      ),
    registrations: (ctx, input) =>
      use(
        ctx,
        'PATIENT_REPORT',
        { metrics: [registrationReport] },
        async ({ query, now, requireSources, setPeriod }) => {
          const { period, scope, granularity } = readPeriod(
            input,
            now,
            setPeriod,
          );
          await requireSources(['patient_profiles_registered']);
          return getRegistration(period, scope, granularity, now, query);
        },
      ),
    demographics: (ctx, { report }) =>
      use(
        ctx,
        'PATIENT_REPORT',
        { metrics: [report] },
        async ({ query, now, requireSources }) => {
          await requireSources(['patient_profiles_total']);
          const referenceDate = manilaDate(now);
          const catalog =
            report === 'patient_municipality_distribution' ||
            report === 'patient_barangay_distribution' ||
            report === 'patient_demographic_data_quality'
              ? await geographicCatalog()
              : [];
          const plan = demographicPlan(
            report,
            referenceDate,
            catalog,
            env.REPORTING_MAX_CATEGORY_BUCKETS,
          );
          const rows = plan ? await query(PatientProfile, plan.pipeline) : [];
          return withheldDemographic(report, referenceDate, plan, rows, env);
        },
      ),
    aggregate: (ctx, input) =>
      use(
        ctx,
        'AGGREGATE',
        input,
        async ({ query, now, requireSources, setPeriod }) => {
          const withPeriod = input.metrics.some(
            (key) => registry.get(key).kind === 'period',
          );
          if (
            !withPeriod &&
            (input.startDate || input.endDate || input.granularity)
          )
            fail('REPORTING_PERIOD_NOT_APPLICABLE', 400);
          const { period, scope, granularity, buckets } = withPeriod
            ? readPeriod(input, now, setPeriod)
            : {};
          await requireSources(
            input.metrics.includes('appointments_completed_total')
              ? [...input.metrics, 'appointment_lifecycle']
              : input.metrics,
          );
          const results = [];
          for (const metric of input.metrics) {
            const definition = registry.get(metric);
            const warnings = [];
            if (metric === 'patient_profiles_registered') {
              const result = await getRegistration(
                period,
                scope,
                granularity,
                now,
                query,
              );
              results.push({
                metric,
                definitionVersion: definition.definitionVersion,
                kind: definition.kind,
                period: scope,
                granularity,
                buckets: result.buckets,
                result: {
                  value: result.result,
                  availability: result.availability,
                  unit: 'count',
                  ...(result.reason && { reason: result.reason }),
                },
                dataQuality: result.dataQuality,
              });
              continue;
            }
            const appointmentReport = appointmentMetricRelease[metric];
            if (appointmentReport) {
              if (definition.evidence === 'completion') {
                await appointmentReportCalculation(
                  appointmentReport,
                  { period, granularity, now },
                  query,
                  env,
                );
              } else {
                evaluateAppointmentCells(
                  await query(
                    definition.model,
                    metricPipeline(definition, period, granularity),
                  ),
                  env,
                );
              }
              const projection = appointmentDisclosure(
                appointmentReport,
                now,
                scope,
                granularity,
                buckets,
              );
              results.push({
                metric,
                definitionVersion: definition.definitionVersion,
                kind: definition.kind,
                period: scope,
                granularity,
                buckets: projection.buckets,
                result: {
                  value: null,
                  availability: projection.availability,
                  unit: 'count',
                  reason: projection.reason,
                },
                dataQuality: projection.dataQuality,
              });
              continue;
            }
            if (
              metric === 'doctor_profiles_total' ||
              metric === 'doctor_profiles_eligible'
            ) {
              const incomplete = await query(definition.model, [
                { $match: definition.match },
                { $match: { $expr: { $not: [doctorProfileComplete] } } },
                { $limit: 1 },
                { $project: { _id: 0, incomplete: { $literal: true } } },
              ]);
              if (incomplete.length)
                warnings.push('INCOMPLETE_LEGACY_DOCTOR_PROFILES');
            }
            let reason;
            if (
              definition.evidence === 'receipt' &&
              (
                await query(
                  definition.model,
                  simulationEvidenceGap(period, now),
                )
              ).length
            )
              reason = 'SIMULATION_RECEIPT_INCOMPLETE';
            const rows = reason
              ? []
              : await query(
                  definition.model,
                  metricPipeline(definition, period, granularity),
                );
            if (rows.some(({ invalid }) => invalid))
              reason = 'AUTHORITATIVE_RELATIONSHIP_MISSING';
            const availability = reason ? 'unavailable' : 'available';
            const value = reason
              ? null
              : rows.reduce((sum, row) => sum + row.value, 0);
            if (value !== null && (!Number.isSafeInteger(value) || value < 0))
              fail('REPORTING_UNAVAILABLE');
            results.push({
              metric,
              definitionVersion: 1,
              kind: definition.kind,
              ...(definition.kind === 'period' && {
                period: {
                  startDate: period.startDate,
                  endDate: period.endDate,
                  timezone,
                },
                granularity,
                buckets: normalizeSeries(buckets, rows, availability),
              }),
              result: {
                value,
                unit: 'count',
                availability,
                ...(reason && { reason }),
              },
              dataQuality: { warnings },
            });
          }
          return { consistency: 'single_request_snapshot', results };
        },
      ),
  };
}
