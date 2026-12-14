import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Appointment } from '../src/appointments/models.js';
import { AuditLog } from '../src/auth/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { HealthcareService } from '../src/catalog/models.js';
import {
  Notification,
  NotificationAttempt,
} from '../src/notifications/models.js';
import {
  appointmentOutcomeRates,
  appointmentSourceQuality,
  currentStatusPipeline,
  demandPipeline,
  evaluateAppointmentCells,
  lifecyclePipeline,
  outcomePipeline,
  undatedEventPipeline,
} from '../src/reporting/appointment-reports.js';
import { ClinicalRecord } from '../src/patients/models.js';
import { reportingPeriod } from '../src/reporting/calendar.js';
import { existingAuditReportingIndexes } from '../src/reporting/indexes.js';
import { registry } from '../src/reporting/metrics.js';
import {
  metricPipeline,
  simulationEvidenceGap,
} from '../src/reporting/service.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { browserOrigin, withRecordBrowser } from './records.browser.js';

const paths = {
  activity: '/admin/reporting/appointments/activity',
  outcomes: '/admin/reporting/appointments/outcomes',
  services: '/admin/reporting/services/utilization',
};
const objectId = () => new mongoose.Types.ObjectId();
const midnight = (date) => new Date(date + 'T00:00:00+08:00');
const groupTotal = (rows) => rows.reduce((sum, row) => sum + row.value, 0);
const privateMarker = 'SYNTHETIC_APPOINTMENT_REPORT_PRIVATE';
const options = { maxTimeMS: 5000, allowDiskUse: false };
const current = '/admin/reporting/aggregate';

const lifecycleReports = {
  confirmed: 'appointment_confirmation_activity',
  rejected: 'appointment_rejection_activity',
  cancelled: 'appointment_cancellation_activity',
  completed: 'appointment_completion_activity',
  noShow: 'appointment_no_show_activity',
  rescheduled: 'appointment_rescheduling_activity',
  distinct: 'appointments_rescheduled_distinct',
  utilization: 'healthcare_service_utilization',
  services: 'healthcare_service_outcomes',
};

export async function exerciseAppointmentReporting(f) {
  const {
    admin,
    refreshBrowserSession,
    browserAuth,
    clock,
    advance,
    env,
    read,
    result,
    replace,
    service,
    sampleDate,
  } = f;
  const checkpoint = new Date(clock());
  const endDate = shiftDay(manilaDate(checkpoint).slice(0, 7) + '-01', -1);
  const startDate = endDate.slice(0, 7) + '-01';
  const scope = { startDate, endDate, granularity: 'month' };
  const period = reportingPeriod(scope, checkpoint, env);
  const onDay = (day, hour = 1) =>
    new Date(+midnight(shiftDay(startDate, day)) + hour * 3600_000);
  const at = (hour) => ({ start: onDay(6, hour), end: onDay(6, hour + 1) });
  const interval = at(8);
  const otherService = await HealthcareService.collection.insertOne({
    name: service.name,
    serviceId: 'MH-S-993001',
    status: 'ACTIVE',
    categoryId: service.categoryId,
  });
  const serviceId = otherService.insertedId;
  const statuses = [
    'COMPLETED',
    'COMPLETED',
    'NO_SHOW',
    'CONFIRMED',
    'CANCELLED',
    'CANCELLED',
    'CANCELLED',
    'REJECTED',
    'PENDING_APPROVAL',
    'IN_PROGRESS',
  ];
  const ids = statuses.map(objectId);
  const request = (i, overrides = {}) => ({
    _id: ids[i],
    appointmentId: 'MH-A-99300' + i,
    requesterId: objectId(),
    patientId: objectId(),
    key: 'fixture-' + i,
    createdAt: onDay(0),
    status: statuses[i],
    serviceId: i % 2 ? serviceId : service._id,
    ...(i !== 8 && {
      serviceSnapshot: {
        code: i % 2 ? 'MH-S-993001' : service.serviceId,
        name: service.name,
      },
    }),
    ...([0, 1, 2, 3, 4, 9].includes(i) && { scheduled: interval }),
    reason: privateMarker,
    ...overrides,
  });
  await Appointment.collection.insertMany(statuses.map((_, i) => request(i)));
  const change = (i, eventType, from, to, extras = {}, fields = {}) => ({
    eventType: 'APPOINTMENT_' + eventType,
    resourceType: 'APPOINTMENT',
    targetReference: ids[i],
    occurredAt: onDay(3),
    outcome: 'SUCCESS',
    appointmentChange: {
      from,
      to,
      actorKind: 'ADMIN',
      reason: privateMarker,
      ...extras,
    },
    ...fields,
  });
  const confirmation = (i, fields = {}) =>
    change(
      i,
      'CONFIRMED',
      'PENDING_APPROVAL',
      'CONFIRMED',
      {},
      { occurredAt: onDay(1), ...fields },
    );
  const completion = (i, fields = {}) =>
    change(
      i,
      'COMPLETED',
      'IN_PROGRESS',
      'COMPLETED',
      { actorKind: 'DOCTOR' },
      { occurredAt: onDay(8), ...fields },
    );
  const reschedule = (
    version,
    previous,
    replacement,
    intervalChanged,
    fields = {},
  ) =>
    change(
      0,
      'RESCHEDULED',
      'CONFIRMED',
      'CONFIRMED',
      { version, previous, current: replacement, intervalChanged },
      { occurredAt: onDay(2, version), ...fields },
    );
  const events = [
    ...[0, 1, 2, 3, 4, 9].map((i) => confirmation(i)),
    confirmation(0),
    completion(0),
    completion(1),
    completion(1),
    change(2, 'NO_SHOW', 'CONFIRMED', 'NO_SHOW', {}, { occurredAt: onDay(8) }),
    change(4, 'CANCELLED', 'CONFIRMED', 'CANCELLED'),
    change(5, 'CANCELLED', 'PENDING_APPROVAL', 'CANCELLED', {
      actorKind: 'PATIENT',
    }),
    change(6, 'CANCELLED', 'PENDING_APPROVAL', 'CANCELLED', {
      actorKind: 'GUARDIAN',
    }),
    change(7, 'REJECTED', 'PENDING_APPROVAL', 'REJECTED'),
    change(
      3,
      'CANCELLED',
      'CONFIRMED',
      'CANCELLED',
      {},
      { outcome: 'FAILURE' },
    ),
    reschedule(2, at(5), at(6), true),
    reschedule(3, at(6), at(7), true),
    reschedule(4, at(7), at(8), true),
    reschedule(4, at(7), at(8), true),
    reschedule(
      5,
      { ...at(8), doctorId: objectId() },
      { ...at(8), doctorId: objectId() },
      false,
    ),
    reschedule(6, at(8), at(10), true, { outcome: 'FAILURE' }),
  ];
  await AuditLog.collection.insertMany(events);
  await ClinicalRecord.collection.insertOne({
    kind: 'ENCOUNTER',
    status: 'FINALIZED',
    patientProfileId: objectId(),
    payload: { encounter: { appointmentId: ids[9] }, note: privateMarker },
  });
  const planFor = (key) =>
    lifecyclePipeline(
      lifecycleReports[key],
      period,
      'month',
      new Date(clock()),
    );
  const execute = (model, pipeline) =>
    model.aggregate(pipeline).option(options).exec();
  const summary = async (kind) => {
    const rows = await execute(AuditLog, planFor(kind));
    return rows[0]?.groups ?? rows;
  };
  const evidence = {};
  for (const [kind, expected] of Object.entries({
    confirmed: 6,
    rejected: 1,
    cancelled: 3,
    completed: 2,
    noShow: 1,
    rescheduled: 3,
    distinct: 1,
  })) {
    const rows = await summary(kind);
    assert(
      rows.every(({ _id }) => _id.issue === 'valid'),
      kind,
    );
    assert.equal(groupTotal(rows), expected, kind);
    evidence[kind] = expected;
  }
  const cancellation = await summary('cancelled');
  assert.deepEqual(
    cancellation.map(({ _id }) => [_id.actor, _id.stage]).sort(),
    [
      ['administrator', 'after_confirmation'],
      ['guardian_withdrawal', 'before_confirmation'],
      ['patient_withdrawal', 'before_confirmation'],
    ],
  );

  const appointmentRequests = () =>
    metricPipeline(registry.get('appointment_requests_total'), period, 'month');
  const placements = () =>
    metricPipeline(
      registry.get('appointments_scheduled_total'),
      period,
      'month',
    );
  assert.equal(
    groupTotal(await execute(Appointment, appointmentRequests())),
    10,
  );
  assert.equal(groupTotal(await execute(Appointment, placements())), 5);
  const currentRows = await execute(Appointment, [
    { $match: { _id: { $in: ids } } },
    ...currentStatusPipeline(),
  ]);
  assert.equal(groupTotal(currentRows), 10);
  assert.equal(currentRows.find(({ _id }) => _id === 'NO_SHOW').value, 1);

  const demands = () =>
    execute(
      Appointment,
      demandPipeline(period, 'month', new Date(clock()), 100),
    );
  const attributed = (rows) =>
    rows.map(({ _id, value }) => [String(_id.service), value]).sort();
  const originalDemands = attributed(await demands());
  assert.deepEqual(
    originalDemands,
    [
      [String(service._id), 4],
      [String(serviceId), 5],
      ['null', 1],
    ].sort(),
  );
  const completedUsage = attributed(await summary('utilization'));
  assert.deepEqual(
    completedUsage,
    [
      [String(service._id), 1],
      [String(serviceId), 1],
    ].sort(),
  );
  assert.equal(groupTotal(await summary('services')), 13);
  for (const fields of [
    { name: privateMarker },
    { status: 'INACTIVE', archivedAt: onDay(12) },
    { status: 'ACTIVE', archivedAt: null },
  ]) {
    await HealthcareService.collection.updateOne(
      { _id: serviceId },
      { $set: fields },
    );
    assert.deepEqual(attributed(await demands()), originalDemands);
    assert.deepEqual(attributed(await summary('utilization')), completedUsage);
  }
  assert.equal(
    evaluateAppointmentCells(await demands(), env).availability,
    'suppressed',
  );
  assert.equal(evaluateAppointmentCells(await demands(), env).total, null);

  const outside = await AuditLog.collection.insertOne(
    confirmation(0, {
      occurredAt: new Date(+period.first - 120_000),
    }),
  );
  assert(
    (await summary('confirmed')).some(
      ({ _id }) => _id.issue === 'contradictory',
    ),
  );
  await AuditLog.collection.deleteOne({ _id: outside.insertedId });
  const malformedAudit = await AuditLog.collection.insertOne(
    confirmation(8, { occurredAt: [onDay(2)] }),
  );
  assert.deepEqual(
    await execute(
      AuditLog,
      undatedEventPipeline(lifecycleReports.confirmed, checkpoint),
    ),
    [{ _id: 'malformed', value: 1 }],
  );
  assert.equal(
    (await summary('confirmed')).find(({ _id }) => _id.issue === 'malformed')
      .value,
    1,
  );
  await AuditLog.collection.deleteOne({ _id: malformedAudit.insertedId });
  const incomplete = await Appointment.collection.insertOne(
    request(8, {
      _id: objectId(),
      appointmentId: 'MH-A-993109',
      createdAt: [onDay(2)],
      status: 'LEGACY_UNRECOGNIZED',
      scheduled: { start: onDay(2), end: [onDay(2)] },
    }),
  );
  const quality = await execute(Appointment, [
    { $match: { _id: incomplete.insertedId } },
    ...appointmentSourceQuality(checkpoint),
  ]);
  assert.deepEqual(quality[0]._id, {
    creation: 'malformed',
    scheduled: 'unreliable',
    status: 'unknown',
    service: 'unknown',
  });
  assert.equal(
    groupTotal(await execute(Appointment, appointmentRequests())),
    10,
  );
  await Appointment.collection.deleteOne({ _id: incomplete.insertedId });

  const cohort = (key) => outcomePipeline(key, period, new Date(clock()));
  const baseline = async () => {
    const [requests] = await execute(Appointment, cohort('requests'));
    const [schedule] = await execute(Appointment, cohort('placements'));
    return { requests, schedule };
  };
  const before = await baseline();
  assert.equal(before.requests.total, 10);
  assert.equal(before.requests.invalid, 0);
  assert.equal(before.schedule.invalid, 0);
  const rates = appointmentOutcomeRates(before.requests, before.schedule);
  assert.deepEqual(
    Object.values(rates).map(({ numerator, denominator, value }) => [
      numerator,
      denominator,
      value,
    ]),
    [
      [7, 10, 70],
      [6, 7, 85.71],
      [2, 3, 66.67],
      [1, 3, 33.33],
      [3, 10, 30],
    ],
  );
  assert.equal(
    appointmentOutcomeRates().completion_outcome_rate.availability,
    'not_applicable',
  );

  const readReport = (path, extra = {}) =>
    read(admin, path).query({ ...scope, ...extra });
  const baselinePayloads = [
    result(await readReport(paths.activity)),
    result(await readReport(paths.outcomes)),
    result(await readReport(paths.services)),
  ];
  const usable = (data) => {
    assert.equal(data.availability, 'unavailable');
    assert.equal(data.value, null);
    assert((data.buckets ?? []).every((bucket) => bucket.value === null));
    assert.doesNotMatch(
      JSON.stringify(data),
      /SYNTHETIC_APPOINTMENT_REPORT_PRIVATE|MH-A-|MH-S-|fixture-/,
    );
    return data;
  };
  baselinePayloads.forEach(usable);
  assert(
    baselinePayloads[1].rates.every(
      ({ value, counts }) => value === null && counts === null,
    ),
  );
  const old = result(
    await readReport(current, {
      metrics:
        'appointment_requests_total,appointments_scheduled_total,appointments_completed_total',
    }),
  );
  assert(
    old.results.every(
      ({ result, definitionVersion }) =>
        result.value === null &&
        result.reason === 'TEMPORAL_RELEASE_WITHHELD' &&
        definitionVersion === 2,
    ),
  );
  for (const input of [
    { startDate: shiftDay(startDate, 1) },
    { granularity: 'week' },
    { granularity: 'day' },
  ]) {
    assert.equal(
      usable(result(await readReport(paths.activity, input))).reason,
      'CANONICAL_CLOSED_MONTH_REQUIRED',
    );
  }

  advance();
  const captured = [];
  const late = await AuditLog.collection.insertOne(
    confirmation(8, {
      occurredAt: onDay(1),
      outcome: 'FAILURE',
    }),
  );
  let intervened = false;
  await replace(
    Appointment,
    'aggregate',
    (original) =>
      function (...args) {
        const operation = original.apply(this, args);
        const executeOriginal = operation.exec.bind(operation);
        operation.exec = async () => {
          const rows = await executeOriginal();
          captured.push(rows[0]);
          if (!intervened) {
            intervened = true;
            await Appointment.collection.updateOne(
              { _id: ids[9] },
              { $set: { status: 'COMPLETED' } },
            );
            await AuditLog.collection.insertOne(completion(9));
          }
          return rows;
        };
        return operation;
      },
    async () => usable(result(await readReport(paths.outcomes))),
  );
  assert.deepEqual(captured, [before.requests, before.schedule]);
  assert.equal((await baseline()).schedule.completed, 3);
  const stableMetadata = (payload) => {
    const { generatedAt, observationCutoff, ...data } = payload;
    assert(generatedAt);
    if (payload.rates) assert(observationCutoff);
    return data;
  };
  assert.deepEqual(
    stableMetadata(usable(result(await readReport(paths.outcomes)))),
    stableMetadata(baselinePayloads[1]),
  );
  await AuditLog.collection.deleteOne({ _id: late.insertedId });

  advance();
  const displayBefore = stableMetadata(
    usable(
      result(
        await readReport(paths.activity, {
          report: 'appointment_status_distribution',
          startDate: undefined,
          endDate: undefined,
          granularity: undefined,
        }),
      ),
    ),
  );
  const currentStatus = () =>
    read(admin, paths.activity).query({
      report: 'appointment_status_distribution',
    });
  const temporals = [
    [
      'confirmation',
      () =>
        Appointment.collection.updateOne(
          { _id: ids[8] },
          { $set: { status: 'CONFIRMED', scheduled: at(10) } },
        ),
      () => AuditLog.collection.insertOne(confirmation(8)),
    ],
    [
      'cancellation',
      () =>
        Appointment.collection.updateOne(
          { _id: ids[8] },
          { $set: { status: 'CANCELLED' } },
        ),
      () =>
        AuditLog.collection.insertOne(
          change(8, 'CANCELLED', 'CONFIRMED', 'CANCELLED'),
        ),
    ],
    [
      'no-show',
      () =>
        Appointment.collection.updateOne(
          { _id: ids[3] },
          { $set: { status: 'NO_SHOW' } },
        ),
      () =>
        AuditLog.collection.insertOne(
          change(3, 'NO_SHOW', 'CONFIRMED', 'NO_SHOW'),
        ),
    ],
    [
      'rescheduling',
      () =>
        Appointment.collection.updateOne(
          { _id: ids[0] },
          { $set: { scheduled: at(9) } },
        ),
      () => AuditLog.collection.insertOne(reschedule(7, at(8), at(9), true)),
    ],
    [
      'service rename',
      () =>
        HealthcareService.collection.updateOne(
          { _id: serviceId },
          { $set: { name: privateMarker } },
        ),
    ],
    [
      'service archival',
      () =>
        HealthcareService.collection.updateOne(
          { _id: serviceId },
          { $set: { status: 'INACTIVE', archivedAt: onDay(12) } },
        ),
    ],
    [
      'late evidence',
      () =>
        AuditLog.collection.insertOne(
          confirmation(8, { occurredAt: onDay(2) }),
        ),
    ],
  ];
  for (const [name, ...mutate] of temporals) {
    advance();
    const priorService = stableMetadata(
      usable(result(await readReport(paths.services))),
    );
    for (const mutation of mutate) await mutation();
    const status = result(await currentStatus());
    assert.equal(status.value, null, name);
    assert.deepEqual(stableMetadata(status), displayBefore, name);
    assert.deepEqual(
      stableMetadata(usable(result(await readReport(paths.services)))),
      priorService,
      name,
    );
  }
  const contradictory = await summary('confirmed');
  assert(contradictory.some(({ _id }) => _id.issue === 'contradictory'));
  assert.equal((await baseline()).requests.invalid, 1);

  const existingDay = { startDate: sampleDate, endDate: sampleDate };
  const delivery = () =>
    read(admin, current).query({
      ...existingDay,
      metrics:
        'notifications_created_total,notifications_simulated_delivered_total',
    });
  const candidate = await Notification.collection.findOne({
    reference: 'MH-N-900002',
  });
  assert(candidate);
  const baseReceipts = result(await delivery()).results.map(
    ({ result }) => result.value,
  );
  assert.deepEqual(baseReceipts, [2, 1]);
  const receipt = {
    notificationId: candidate._id,
    number: 50,
    mode: 'simulation',
    status: 'PROCESSING',
    simulationReceipt: {
      outcome: 'SIMULATED',
      executedAt: new Date(+midnight(sampleDate) + 600),
    },
  };
  let added;
  await replace(
    Notification,
    'aggregate',
    (original) =>
      function (...args) {
        const operation = original.apply(this, args);
        const executeOriginal = operation.exec.bind(operation);
        operation.exec = async () => {
          const rows = await executeOriginal();
          added = (await NotificationAttempt.collection.insertOne(receipt))
            .insertedId;
          return rows;
        };
        return operation;
      },
    async () =>
      assert.deepEqual(
        result(await delivery()).results.map(({ result }) => result.value),
        baseReceipts,
      ),
  );
  assert.deepEqual(
    result(await delivery()).results.map(({ result }) => result.value),
    [2, 2],
  );
  await NotificationAttempt.collection.updateOne(
    { _id: added },
    { $set: { 'simulationReceipt.executedAt': [onDay(10)] } },
  );
  assert.equal(
    result(await delivery()).results[1].result.reason,
    'SIMULATION_RECEIPT_INCOMPLETE',
  );
  assert.equal(
    (
      await execute(
        NotificationAttempt,
        simulationEvidenceGap(
          reportingPeriod(existingDay, new Date(clock()), env),
          new Date(clock()),
        ),
      )
    ).length,
    1,
  );
  await NotificationAttempt.collection.deleteOne({ _id: added });

  advance();
  for (const [path, input] of [
    [
      paths.activity,
      {
        report: [
          'appointment_request_activity',
          'appointment_request_activity',
        ],
      },
    ],
    [paths.activity, { report: 'unsupported' }],
    [paths.activity, { report: 'appointment_status_distribution', startDate }],
    [paths.outcomes, { startDate: endDate, endDate: startDate }],
    [paths.outcomes, { cutoff: startDate }],
    [paths.outcomes, { startDate: '2020-01-01', endDate }],
    [paths.services, { granularity: 'year' }],
    [paths.services, { serviceId: ['fixture'] }],
    [paths.services, { startDate: '2025-02-29' }],
    [paths.services, { startDate: [startDate, startDate] }],
  ])
    await read(admin, path).query(input).expect(400);

  advance();
  const successfulAudits = () =>
    AuditLog.countDocuments({
      eventType: 'REPORTING_ACCESSED',
      outcome: 'SUCCESS',
      'reportingAccess.operation': 'APPOINTMENT_REPORT',
    });
  const auditBefore = await successfulAudits();
  await replace(
    AuditLog,
    'create',
    (original) =>
      function (docs, options) {
        if (docs[0]?.reportingAccess?.operation === 'APPOINTMENT_REPORT')
          throw new Error(privateMarker);
        return original.call(this, docs, options);
      },
    async () => {
      const response = await readReport(paths.outcomes);
      result(response, 503, 'REPORTING_AUDIT_UNAVAILABLE');
      assert.doesNotMatch(
        JSON.stringify(response.body),
        new RegExp(privateMarker),
      );
    },
  );
  assert.equal(await successfulAudits(), auditBefore);
  usable(result(await readReport(paths.outcomes)));
  assert.equal(await successfulAudits(), auditBefore + 1);

  await replace(
    mongoose.connection,
    'startSession',
    (original) =>
      async function (...args) {
        const session = await original.apply(this, args);
        session.commitTransaction = async () => {
          throw new Error(privateMarker);
        };
        return session;
      },
    async () => {
      const response = await readReport(paths.outcomes);
      result(response, 503, 'REPORTING_UNAVAILABLE');
      assert.doesNotMatch(
        JSON.stringify(response.body),
        new RegExp(privateMarker),
      );
    },
  );
  assert.equal(await successfulAudits(), auditBefore + 1);

  await replace(
    Appointment,
    'aggregate',
    (original) =>
      function (...args) {
        const operation = original.apply(this, args);
        operation.exec = async () => {
          throw new Error(privateMarker);
        };
        return operation;
      },
    async () => {
      const response = await readReport(paths.outcomes);
      result(response, 503, 'REPORTING_UNAVAILABLE');
      assert.doesNotMatch(
        JSON.stringify(response.body),
        new RegExp(privateMarker),
      );
    },
  );

  const existing = await AuditLog.collection.listIndexes().toArray();
  for (const spec of existingAuditReportingIndexes[1]) {
    const index = existing.find(({ name }) => name === spec.name);
    assert(index);
    assert.deepEqual(Object.entries(index.key), Object.entries(spec.key));
    assert(!index.unique && !index.partialFilterExpression && !index.sparse);
  }
  const useIndex = existingAuditReportingIndexes[1][0];
  await AuditLog.collection.dropIndex(useIndex.name);
  try {
    result(await readReport(paths.outcomes), 503, 'REPORTING_INDEXES_REQUIRED');
  } finally {
    await AuditLog.collection.createIndex(useIndex.key, {
      name: useIndex.name,
    });
  }

  const plans = [
    ['requests', Appointment, appointmentRequests()],
    ['placements', Appointment, placements()],
    ['confirmations', AuditLog, planFor('confirmed')],
    ['rescheduling', AuditLog, planFor('rescheduled')],
    ['completion', AuditLog, planFor('completed')],
    ['services', AuditLog, planFor('utilization')],
    ['demand', Appointment, demandPipeline(period, 'month', checkpoint, 100)],
    ['outcomes', Appointment, cohort('placements')],
    [
      'receipts',
      NotificationAttempt,
      metricPipeline(
        registry.get('notifications_simulated_delivered_total'),
        reportingPeriod(existingDay, new Date(clock()), env),
        'day',
      ),
    ],
  ];
  const execution = {};
  for (const [name, model, pipeline] of plans) {
    const plan = await model.collection
      .aggregate(pipeline, options)
      .explain('executionStats');
    const cursor = plan.stages?.[0]?.$cursor ?? plan;
    const stats = cursor.executionStats;
    assert(stats, name);
    const winning = JSON.stringify(cursor.queryPlanner?.winningPlan ?? {});
    execution[name] = {
      indexes: [
        ...new Set(
          Array.from(
            winning.matchAll(/"indexName":"([^"]+)"/g),
            ([, index]) => index,
          ),
        ),
      ],
      collectionScan: winning.includes('COLLSCAN'),
      keys: stats.totalKeysExamined,
      examined: stats.totalDocsExamined,
      returned: stats.nReturned,
      ms: stats.executionTimeMillis,
    };
  }

  const timezones = [];
  if (browserAuth) {
    advance();
    const authorizedCookie = await refreshBrowserSession();
    await withRecordBrowser(browserAuth, async (browser) => {
      const values = [];
      for (const timezoneId of ['Asia/Manila', 'America/Los_Angeles']) {
        const context = await browser.newContext({ timezoneId });
        try {
          const [name, value] = authorizedCookie.split('=', 2);
          await context.addCookies([{ name, value, url: browserOrigin }]);
          const page = await context.newPage();
          await page.goto(browserOrigin + '/login');
          assert.equal(
            await page.evaluate(
              () => Intl.DateTimeFormat().resolvedOptions().timeZone,
            ),
            timezoneId,
          );
          const output = await page.evaluate(
            async ({ paths, scope }) =>
              Promise.all(
                paths.map(async (path) => {
                  const response = await fetch(
                    '/api/auth' + path + '?' + new URLSearchParams(scope),
                  );
                  return [response.status, await response.json()];
                }),
              ),
            { paths: Object.values(paths), scope },
          );
          assert(
            output.every(([status]) => status === 200),
            JSON.stringify(
              output.map(([status, body]) => [status, body.error?.code]),
            ),
          );
          values.push(output);
          timezones.push(timezoneId);
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(values[0], values[1]);
    });
  }
  return { evidence, rates, execution, timezones };
}
