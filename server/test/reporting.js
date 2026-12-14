import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { Appointment } from '../src/appointments/models.js';
import { installSyntheticDoctorAppointmentIndexes } from '../src/appointments/doctor/indexes.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { encryptMfaSecret } from '../src/auth/staff/mfa.js';
import { DoctorService, HealthcareService } from '../src/catalog/models.js';
import {
  adminIndexPlan,
  appointmentNotificationEventIndexPlan,
  deliveryIndexPlan,
  inboxIndexPlan,
  notificationIndexPlan,
  reminderIndexPlan,
} from '../src/notifications/indexes.js';
import {
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from '../src/notifications/models.js';
import { AppointmentReminder } from '../src/notifications/reminder-model.js';
import { AppointmentInbox } from '../src/notifications/management/inbox-model.js';
import { ClinicalRecord } from '../src/patients/models.js';
import {
  installSyntheticReportingIndexes,
  reportingIndexPlan,
} from '../src/reporting/indexes.js';
import { registry } from '../src/reporting/metrics.js';
import { metricPipeline } from '../src/reporting/service.js';
import { sensitivePartition } from '../src/reporting/statistics.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { exerciseAnalyticsExport } from './analytics-export.js';
import { exercisePhase86 } from './reporting-phase86.js';
import { exerciseDoctorReporting } from './doctor-reporting.js';
import { exerciseAppointmentReporting } from './appointment-reporting.js';
import { exercisePatientReporting } from './patient-reporting.js';
import { browserOrigin, withRecordBrowser } from './records.browser.js';
import { verifyAppointmentInventory } from './appointment-index-inventory.js';

const root = '/admin/reporting';
const count = (data, metric) =>
  data.results.find((row) => row.metric === metric).result.value;
const id = (row) => String(row._id);
const midnight = (date) => new Date(date + 'T00:00:00+08:00');
const forbidden =
  /SYNTHETIC_PRIVATE|contactBinding|licenseNumber|passwordHash|simulationReceipt|diagnosis|providerReference|claimId|\+639/;

async function replace(target, method, wrap, work) {
  const original = target[method];
  target[method] = wrap(original);
  try {
    return await work();
  } finally {
    target[method] = original;
  }
}

export async function exerciseReporting(f) {
  const {
    db,
    env,
    clock,
    adminContext,
    find,
    submit,
    read,
    post,
    result,
    command,
    staff,
    owner,
    other,
    profile,
    unrelated,
    dependent,
    ownerAgent,
    guardianAgent,
    doctorOne,
    doctorTwo,
    unavailable,
    category,
    service,
    idempotent,
    day,
    app,
    password,
    username,
    code,
    setClock,
    browserAuth,
    disabledApp,
    appointmentReportingApp,
    patientReportingApp,
    doctorReportingApp,
    roleReportingApp,
    guardian,
  } = f;
  const cases = [];
  let outbound = 0;
  const transport = [globalThis.fetch, http.request, https.request];
  const deny = () => {
    outbound += 1;
    throw new Error('External transport disabled');
  };
  globalThis.fetch = https.request = deny;
  http.request = function (first, ...args) {
    const host =
      typeof first === 'string' || first instanceof URL
        ? new URL(first).hostname
        : (first?.hostname ?? first?.host);
    if (!['127.0.0.1', 'localhost'].includes(host)) return deny();
    return transport[1].call(this, first, ...args);
  };
  try {
    const definitions = result(await read(staff, root + '/metrics'));
    assert.equal(definitions.metrics.length, 11);
    assert.equal(Object.hasOwn(definitions.metrics[0], 'model'), false);
    await read(request(app), root + '/metrics').expect(401);
    await read(ownerAgent, root + '/metrics').expect(403);
    await read(guardianAgent, root + '/aggregate')
      .query({ metrics: 'patient_profiles_total' })
      .expect(403);
    const doctorUsername = 'reporting.synthetic.doctor';
    const secret = new Secret({ size: 20 });
    const version = env.STAFF_MFA_KEY_VERSION;
    await User.collection.updateOne(
      { _id: doctorOne.accountId },
      {
        $set: {
          username: doctorUsername,
          staffMfaCounter: -1,
          staffMfaSecret: encryptMfaSecret(secret.base32, {
            accountId: String(doctorOne.accountId),
            keyring: new Map([
              [version, Buffer.from(env.STAFF_MFA_ENCRYPTION_KEY, 'base64url')],
            ]),
            version,
          }),
        },
      },
    );
    const doctor = request.agent(roleReportingApp);
    result(
      await post(doctor, '/login', { identifier: doctorUsername, password }),
    );
    const doctorProof = await post(doctor, '/mfa/verify', {
      code: new TOTP({ secret }).generate({ timestamp: clock() }),
    });
    result(doctorProof);
    const roleCookies = [doctorProof];
    await read(doctor, '/me').expect(200);
    const patientMatrix = request.agent(roleReportingApp);
    const guardianMatrix = request.agent(roleReportingApp);
    for (const [account, target] of [
      [owner, patientMatrix],
      [guardian, guardianMatrix],
    ]) {
      const proof = await post(target, '/login', {
        identifier: account.mobileNumber,
        password,
      });
      result(proof);
      roleCookies.push(proof);
    }
    for (const [target, status] of [
      [doctor, 403],
      [patientMatrix, 403],
      [guardianMatrix, 403],
      [request.agent(roleReportingApp), 401],
    ]) {
      for (const route of [
        '/metrics',
        '/aggregate',
        '/patients/registrations',
        '/patients/demographics',
        '/appointments/activity',
        '/appointments/outcomes',
        '/services/utilization',
        '/doctors/workload',
        '/doctors/availability',
        '/doctors/consultation-duration',
      ]) {
        const denial = await read(target, root + route).expect(status);
        assert(!denial.body.data);
      }
      for (const route of ['/export/csv', '/export/pdf', '/print']) {
        const denial = await post(target, root + route, {
          report: 'overview_current',
          locale: 'en',
        });
        assert.equal(denial.status, status);
        assert(!denial.body.data);
        assert(!denial.headers['content-disposition']);
      }
    }
    cases.push(
      'All 13 guarded endpoints denied Doctor, Patient, Guardian and anonymous attempts',
    );
    if (browserAuth) {
      await withRecordBrowser(browserAuth, async (browser) => {
        for (const proof of roleCookies) {
          const cookie = proof.headers['set-cookie'].find((line) =>
            line.startsWith(env.SESSION_COOKIE_NAME + '='),
          );
          const [name, value] = cookie.split(';', 1)[0].split('=', 2);
          const context = await browser.newContext();
          try {
            await context.addCookies([{ name, value, url: browserOrigin }]);
            const page = await context.newPage();
            await page.goto(browserOrigin + '/admin/reports');
            await page
              .getByRole('heading', { name: 'Access restricted', exact: true })
              .waitFor({ timeout: 7500 });
            await page.reload();
            await page
              .getByRole('heading', { name: 'Access restricted', exact: true })
              .waitFor({ timeout: 7500 });
            assert.equal(await page.getByRole('tab').count(), 0);
          } finally {
            await context.close();
          }
        }
      });
      cases.push(
        'Doctor, Patient and Guardian direct reporting routes remained denied through refresh',
      );
    }

    await read(doctor, root + '/metrics').expect(403);
    await read(doctor, root + '/aggregate')
      .query({ metrics: 'patient_profiles_total' })
      .expect(403);
    const registrations = root + '/patients/registrations';
    const demographics = root + '/patients/demographics';
    assert.equal(env.NOTIFICATION_SCHEDULER_ENABLED, 'false');
    await read(request(disabledApp), registrations).expect(404);
    await read(request(disabledApp), demographics).expect(404);
    await read(ownerAgent, registrations).expect(403);
    await read(guardianAgent, demographics).expect(403);
    await read(doctor, registrations).expect(403);
    await read(request(app), demographics).expect(401);
    await read(doctor, root + '/doctors/workload').expect(403);
    await read(ownerAgent, root + '/doctors/availability').expect(403);
    await read(guardianAgent, root + '/doctors/consultation-duration').expect(
      403,
    );
    await read(request(app), root + '/doctors/workload').expect(401);
    await read(request(disabledApp), root + '/doctors/availability').expect(
      404,
    );
    for (const suffix of [
      '/appointments/activity',
      '/appointments/outcomes',
      '/services/utilization',
    ]) {
      const path = root + suffix;
      await read(doctor, path).expect(403);
      await read(ownerAgent, path).expect(403);
      await read(guardianAgent, path).expect(403);
      await read(request(app), path).expect(401);
      await read(request(disabledApp), path).expect(404);
    }
    cases.push(
      'Protected definitions and Administrator-only aggregate contract',
    );

    await installSyntheticDoctorAppointmentIndexes(db);
    await installSyntheticReportingIndexes(db);
    await verifyAppointmentInventory(
      db,
      [
        ['7.1 notification foundation', notificationIndexPlan],
        ['7.2 simulation delivery', deliveryIndexPlan],
        ['7.3 event integration', appointmentNotificationEventIndexPlan],
        ['7.4 reminder scheduling', reminderIndexPlan],
        ['7.5 scoped inbox', inboxIndexPlan],
        ['7.5 operational directory', adminIndexPlan],
        ['8.1 reporting', reportingIndexPlan],
      ],
      54,
    );

    const selected = day;
    const from = midnight(selected);
    const after = midnight(shiftDay(selected, 1));
    const inside = new Date(+from + 500);
    const prior = new Date(+from - 1);
    const last = new Date(+after - 1);
    await PatientProfile.collection.updateOne(
      { _id: profile._id },
      { $set: { createdAt: from } },
    );
    await PatientProfile.collection.updateOne(
      { _id: unrelated._id },
      { $set: { createdAt: prior, archivedAt: inside, status: 'ARCHIVED' } },
    );
    await PatientProfile.collection.updateOne(
      { _id: dependent._id },
      { $set: { createdAt: after } },
    );
    await PatientProfile.collection.insertMany([
      {
        firstName: 'SYNTHETIC_PRIVATE',
        status: 'ARCHIVED',
        archivedAt: last,
        createdAt: last,
      },
      { firstName: 'SYNTHETIC_PRIVATE', status: 'ACTIVE' },
    ]);
    await GuardianRelationship.collection.insertOne({
      guardianAccountId: other._id,
      dependentPatientProfileId: dependent._id,
      relationshipType: 'other',
      reviewMode: 'simulation',
      status: 'APPROVED',
    });

    const syntheticService = (suffix, status, extra = {}) => ({
      serviceId: 'MH-S-00000' + suffix,
      categoryId: category._id,
      status,
      name: 'SYNTHETIC_PRIVATE',
      description: 'SYNTHETIC_PRIVATE',
      durationMinutes: 30,
      ...extra,
    });
    const [extraService] = await HealthcareService.create([
      syntheticService(2, 'ACTIVE', { published: false }),
      syntheticService(3, 'INACTIVE'),
      syntheticService(4, 'INACTIVE', { archivedAt: inside }),
    ]);
    await DoctorService.create({
      doctorId: doctorOne._id,
      serviceId: extraService._id,
      assignedBy: new mongoose.Types.ObjectId(adminContext.principal.userId),
      status: 'ACTIVE',
    });
    await DoctorProfile.collection.updateOne(
      { _id: unavailable._id },
      { $unset: { professionalTitle: '' } },
    );

    const key = randomUUID();
    const book = await submit(ownerAgent, profile, 480, { key });
    const replayed = await submit(ownerAgent, profile, 480, { key });
    assert.equal(replayed.appointmentId, book.appointmentId);
    assert.equal(
      await Appointment.countDocuments({ requesterId: owner._id, key }),
      1,
    );
    result(
      await command(book.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: id(doctorOne),
      }),
    );
    result(
      await command(book.appointmentId, 'reschedule', {
        ...idempotent(1),
        doctorId: id(doctorTwo),
        scheduled: { date: day, startMinute: 510 },
        reason: 'SCHEDULE_CHANGE',
      }),
    );
    const booked = await find(book);
    assert.equal(booked.scheduled.start.getTime(), +from + 510 * 60_000);
    await Appointment.collection.updateOne(
      { _id: booked._id },
      { $set: { createdAt: prior } },
    );
    const copy = (suffix, status, createdAt, schedule) => {
      const row = { ...booked };
      delete row._id;
      return {
        ...row,
        appointmentId: 'MH-A-90000' + suffix,
        key: randomUUID(),
        status,
        createdAt,
        scheduled: schedule,
      };
    };
    const inserted = await Appointment.collection.insertMany([
      copy(1, 'PENDING_APPROVAL', from),
      copy(2, 'REJECTED', inside),
      copy(3, 'CANCELLED', last, booked.scheduled),
      copy(4, 'NO_SHOW', after, booked.scheduled),
      copy(5, 'IN_PROGRESS', prior, booked.scheduled),
      copy(6, 'COMPLETED', prior, { ...booked.scheduled, start: prior }),
      copy(7, 'COMPLETED', prior, booked.scheduled),
    ]);
    const proof = (targetReference, occurredAt) => ({
      eventType: 'APPOINTMENT_COMPLETED',
      resourceType: 'APPOINTMENT',
      targetReference,
      outcome: 'SUCCESS',
      occurredAt,
      requestId: randomUUID(),
      appointmentChange: { from: 'IN_PROGRESS', to: 'COMPLETED' },
    });
    await AuditLog.collection.insertMany([
      proof(inserted.insertedIds[5], inside),
      proof(inserted.insertedIds[5], last),
      proof(inserted.insertedIds[6], after),
    ]);

    const [one, two, three] = [
      new mongoose.Types.ObjectId(),
      new mongoose.Types.ObjectId(),
      new mongoose.Types.ObjectId(),
    ];
    await Notification.collection.insertMany([
      {
        _id: one,
        reference: 'MH-N-900001',
        sourceId: 'synthetic-one',
        createdAt: prior,
        status: 'SIMULATED',
        contactBinding: 'SYNTHETIC_PRIVATE',
      },
      {
        _id: two,
        reference: 'MH-N-900002',
        sourceId: 'synthetic-two',
        createdAt: inside,
        status: 'FAILED',
      },
      {
        _id: three,
        reference: 'MH-N-900003',
        sourceId: 'synthetic-three',
        createdAt: last,
        status: 'PENDING',
      },
    ]);
    const attempt = (notificationId, number, outcome, executedAt) => ({
      notificationId,
      number,
      mode: 'simulation',
      status: outcome === 'SIMULATED' ? 'PROCESSING' : 'FAILED',
      simulationReceipt: {
        outcome,
        executedAt,
        reference: 'SYNTHETIC_PRIVATE',
      },
    });
    await NotificationAttempt.collection.insertMany([
      attempt(one, 1, 'FAILED', inside),
      attempt(one, 2, 'SIMULATED', inside),
      attempt(one, 3, 'SIMULATED', last),
      attempt(two, 1, 'FAILED', last),
      attempt(three, 1, 'SIMULATED', after),
    ]);
    await AppointmentReminder.collection.insertOne({
      _id: randomUUID(),
      status: 'SCHEDULED',
      createdAt: inside,
    });
    await AppointmentInbox.collection.insertOne({
      recipientId: owner._id,
      sourceId: 'synthetic-independent',
      createdAt: inside,
      readAt: last,
    });

    await ClinicalRecord.collection.insertOne({
      patientId: profile._id,
      payload: { notes: 'SYNTHETIC_PRIVATE' },
    });
    await NotificationPermission.collection.insertOne({
      patientId: dependent._id,
      recipientId: other._id,
      decision: 'GRANTED',
      disclosureVersion: 'APPOINTMENT_SMS_V1',
    });

    setClock(+after + 60_000);
    await read(staff, root + '/metrics').expect(401);
    await read(staff, registrations).expect(401);
    await read(staff, root + '/appointments/activity').expect(401);
    let admin = request.agent(app);
    result(await post(admin, '/login', { identifier: username, password }));
    const proofResponse = await post(admin, '/mfa/verify', { code: code() });
    result(proofResponse);
    let mfaCookie = proofResponse.headers['set-cookie']
      .find((entry) => entry.startsWith(env.SESSION_COOKIE_NAME + '='))
      .split(';')[0];
    const query = (metricList, dates = {}) =>
      read(admin, root + '/aggregate').query({
        metrics: metricList.join(','),
        ...dates,
      });
    const dates = { startDate: selected, endDate: selected };
    const current = [
      'patient_profiles_total',
      'doctor_profiles_total',
      'doctor_profiles_eligible',
      'healthcare_services_total',
      'healthcare_services_active',
    ];
    const historical = [
      'patient_profiles_registered',
      'appointment_requests_total',
      'appointments_scheduled_total',
      'appointments_completed_total',
      'notifications_created_total',
      'notifications_simulated_delivered_total',
    ];
    const watched = [
      PatientProfile,
      DoctorProfile,
      DoctorService,
      HealthcareService,
      ClinicalRecord,
      Appointment,
      Notification,
      NotificationAttempt,
      NotificationPermission,
      AppointmentReminder,
      AppointmentInbox,
      GuardianRelationship,
      User,
    ];
    const snapshot = () =>
      Promise.all(
        watched.map((model) =>
          model.collection.find({}).sort({ _id: 1 }).toArray(),
        ),
      );
    const before = await snapshot();
    const state = result(await query(current));
    const history = result(await query(historical, dates));
    assert.deepEqual(
      current.map((key) => count(state, key)),
      [3, 3, 2, 3, 2],
    );
    assert.deepEqual(
      historical.map((key) => count(history, key)),
      [null, null, null, null, 2, 1],
    );
    assert.equal(state.results[0].period, undefined);
    assert.equal(history.results[0].period.startDate, selected);
    assert.equal(history.results[0].buckets[0].value, null);
    assert(
      history.results[0].dataQuality.warnings.includes(
        'HISTORICAL_COVERAGE_NOT_ESTABLISHED',
      ),
    );
    assert(
      state.results[1].dataQuality.warnings.includes(
        'INCOMPLETE_LEGACY_DOCTOR_PROFILES',
      ),
    );
    assert.doesNotMatch(JSON.stringify(history), forbidden);
    assert.deepEqual(await snapshot(), before);
    cases.push(
      'Independent expected values for all eleven metrics, read-only source records, and Manila boundaries',
    );

    const emptyDay = shiftDay(day, -30);
    const empty = result(
      await query(['appointment_requests_total'], {
        startDate: emptyDay,
        endDate: emptyDay,
      }),
    );
    assert.equal(count(empty, 'appointment_requests_total'), null);
    assert.equal(empty.results[0].buckets[0].availability, 'unavailable');
    await AuditLog.collection.deleteMany({
      eventType: 'APPOINTMENT_COMPLETED',
      targetReference: inserted.insertedIds[5],
    });
    const unavailableResult = result(
      await query(['appointments_completed_total'], dates),
    );
    assert.equal(unavailableResult.results[0].result.value, null);
    assert.equal(
      unavailableResult.results[0].result.reason,
      'CANONICAL_CLOSED_MONTH_REQUIRED',
    );
    assert.equal(unavailableResult.results[0].buckets[0].value, null);
    await AuditLog.collection.insertOne(proof(inserted.insertedIds[5], inside));
    await NotificationAttempt.collection.insertOne({
      notificationId: two,
      number: 2,
      status: 'SIMULATED',
      mode: 'simulation',
      finishedAt: inside,
    });
    assert.equal(
      result(await query(['notifications_simulated_delivered_total'], dates))
        .results[0].result.reason,
      'SIMULATION_RECEIPT_INCOMPLETE',
    );
    await NotificationAttempt.collection.deleteOne({
      notificationId: two,
      number: 2,
    });
    const orphan = await NotificationAttempt.collection.insertOne(
      attempt(new mongoose.Types.ObjectId(), 1, 'SIMULATED', inside),
    );
    assert.equal(
      result(await query(['notifications_simulated_delivered_total'], dates))
        .results[0].result.reason,
      'AUTHORITATIVE_RELATIONSHIP_MISSING',
    );
    await NotificationAttempt.collection.deleteOne({ _id: orphan.insertedId });

    const window = { startDate: shiftDay(day, -2), endDate: day };
    for (const granularity of ['week', 'month']) {
      const series = result(
        await query(['appointment_requests_total'], {
          ...window,
          granularity,
        }),
      ).results[0];
      assert.equal(series.period.startDate, window.startDate);
      assert.equal(series.buckets.at(-1).endDate, day);
      assert.equal(
        series.buckets.every((bucket) => bucket.value === null),
        true,
      );
    }
    await query([...current, ...historical]).expect(400);
    await query(['patient_profiles_total', 'patient_profiles_total']).expect(
      400,
    );
    await query(['patient_profiles_total'], dates).expect(400);
    await query(['appointment_requests_total'], {
      ...dates,
      group: 'unsupported',
    }).expect(400);
    assert.deepEqual(
      sensitivePartition(
        [
          { key: 'small', value: 2 },
          { key: 'large', value: 60 },
        ],
        { fixedPartition: true },
      ).cells.map((row) => row.value),
      [null, null],
    );
    cases.push(
      'Empty versus unavailable, bounded inputs and complementary suppression',
    );

    setClock(clock() + 61_000);
    await replace(
      PatientProfile,
      'aggregate',
      (original) =>
        function (...args) {
          const aggregation = original.apply(this, args);
          const execute = aggregation.exec.bind(aggregation);
          aggregation.exec = async () => {
            const rows = await execute();
            await HealthcareService.updateOne(
              { _id: extraService._id },
              { $set: { status: 'INACTIVE' } },
            );
            return rows;
          };
          return aggregation;
        },
      async () => {
        const combined = result(
          await query(['patient_profiles_total', 'healthcare_services_active']),
        );
        assert.equal(count(combined, 'healthcare_services_active'), 2);
      },
    );
    assert.equal(
      count(
        result(await query(['healthcare_services_active'])),
        'healthcare_services_active',
      ),
      1,
    );
    await replace(
      PatientProfile,
      'aggregate',
      (original) =>
        function (...args) {
          const aggregation = original.apply(this, args);
          aggregation.exec = async () => {
            throw Object.assign(new Error('SYNTHETIC_PRIVATE'), { code: 50 });
          };
          return aggregation;
        },
      async () => {
        const timed = await query([
          'healthcare_services_total',
          'patient_profiles_total',
        ]);
        result(timed, 503, 'REPORTING_TIMEOUT');
        assert.doesNotMatch(JSON.stringify(timed.body), forbidden);
      },
    );
    await replace(
      AuditLog,
      'create',
      (original) =>
        function (docs, options) {
          if (docs[0]?.eventType === 'REPORTING_ACCESSED')
            throw new Error('SYNTHETIC_PRIVATE');
          return original.call(this, docs, options);
        },
      async () => {
        result(
          await read(admin, demographics),
          503,
          'REPORTING_AUDIT_UNAVAILABLE',
        );
      },
    );
    await AuditLog.collection.dropIndex('occurredAt_-1');
    try {
      result(
        await read(admin, registrations).query(dates),
        503,
        'REPORTING_INDEXES_REQUIRED',
      );
    } finally {
      await AuditLog.collection.createIndex(
        { occurredAt: -1 },
        { name: 'occurredAt_-1' },
      );
    }
    cases.push(
      'Snapshot consistency, timeout, audit failure and missing-index fail-closed behavior',
    );

    const explain = {};
    for (const key of [
      'appointment_requests_total',
      'notifications_created_total',
      'notifications_simulated_delivered_total',
    ]) {
      const definition = registry.get(key);
      const plan = await definition.model.collection
        .aggregate(metricPipeline(definition, { first: from, after }, 'day'), {
          allowDiskUse: false,
          maxTimeMS: 5000,
        })
        .explain('executionStats');
      const cursor = plan.stages?.[0]?.$cursor ?? plan;
      const stats = cursor.executionStats;
      assert(stats);
      const winning = JSON.stringify(cursor.queryPlanner?.winningPlan ?? {});
      explain[key] = {
        indexes: [
          ...new Set(
            Array.from(
              winning.matchAll(/"indexName":"([^"]+)"/g),
              ([, name]) => name,
            ),
          ),
        ],
        collectionScan: winning.includes('COLLSCAN'),
        keysExamined: stats.totalKeysExamined,
        documentsExamined: stats.totalDocsExamined,
        rows: stats.nReturned,
        executionMs: stats.executionTimeMillis,
      };
    }
    const accessAudits = await AuditLog.find(
      { eventType: 'REPORTING_ACCESSED' },
      'reportingAccess outcome',
    ).lean();
    assert(accessAudits.some((row) => row.outcome === 'SUCCESS'));
    assert(
      accessAudits.some(
        (row) => row.reportingAccess.failure === 'REPORTING_TIMEOUT',
      ),
    );
    assert.doesNotMatch(JSON.stringify(accessAudits), forbidden);
    setClock(clock() + 61_000);
    for (let index = 0; index < env.REPORTING_REQUESTS_PER_MINUTE; index += 1)
      result(await query(['patient_profiles_total']));
    await query(['patient_profiles_total']).expect(429);
    await read(admin, '/me').expect(200);
    setClock(clock() + 61_000);
    const appointmentReports = await exerciseAppointmentReporting({
      admin,
      refreshBrowserSession: async () => {
        const browserAdmin = request.agent(appointmentReportingApp);
        result(
          await post(browserAdmin, '/login', {
            identifier: username,
            password,
          }),
        );
        const response = await post(browserAdmin, '/mfa/verify', {
          code: code(),
        });
        result(response);
        return response.headers['set-cookie']
          .find((entry) => entry.startsWith(env.SESSION_COOKIE_NAME + '='))
          .split(';')[0];
      },
      browserAuth,
      clock,
      env,
      read: (_agent, path) =>
        read(request(appointmentReportingApp), path).set('Cookie', mfaCookie),
      result,
      advance: () => setClock(clock() + 61_000),
      replace,
      service,
      sampleDate: selected,
    });
    setClock(clock() + 61_000);
    admin = request.agent(patientReportingApp);
    result(await post(admin, '/login', { identifier: username, password }));
    const renewal = await post(admin, '/mfa/verify', { code: code() });
    result(renewal);
    mfaCookie = renewal.headers['set-cookie']
      .find((entry) => entry.startsWith(env.SESSION_COOKIE_NAME + '='))
      .split(';')[0];
    const patientReports = await exercisePatientReporting({
      admin,
      read,
      result,
      env,
      clock,
      setClock,
      profile,
      dependent,
      query,
      snapshot,
      mfaCookie,
      browserAuth,
      replace,
    });
    setClock(clock() + 61_000);
    for (const querystring of [
      { report: 'unsupported' },
      { report: ['patient_age_distribution', 'patient_age_distribution'] },
      { referenceDate: day },
      { groupBy: 'unsupported' },
      { locale: 'unsupported' },
    ])
      await read(admin, demographics).query(querystring).expect(400);
    await read(admin, registrations)
      .query({ startDate: '2026-02-30' })
      .expect(400);
    const doctorSession = async () => {
      const local = request.agent(doctorReportingApp);
      result(await post(local, '/login', { identifier: username, password }));
      const response = await post(local, '/mfa/verify', { code: code() });
      result(response);
      const cookie = response.headers['set-cookie']
        .find((entry) => entry.startsWith(env.SESSION_COOKIE_NAME + '='))
        .split(';')[0];
      return { local, cookie };
    };
    setClock(clock() + 61_000);
    const doctorAdmin = await doctorSession();
    const doctorReports = await exerciseDoctorReporting({
      admin: doctorAdmin.local,
      read,
      result,
      env,
      clock,
      advance: () => setClock(clock() + 61_000),
      replace,
      doctor: doctorOne,
      service,
      browserAuth,
      refreshBrowserSession: async () => (await doctorSession()).cookie,
      snapshot,
    });
    const exports = await exerciseAnalyticsExport(f);
    const phase86 = await exercisePhase86(f);
    const identity = new mongoose.Types.ObjectId(adminContext.principal.userId);
    await User.collection.updateOne(
      { _id: identity },
      { $inc: { securityVersion: 1 } },
    );
    await read(doctorAdmin.local, root + '/doctors/workload').expect(401);
    await read(admin, registrations).expect(401);
    await read(admin, root + '/appointments/outcomes').expect(401);
    const beforeMfa = request.agent(patientReportingApp);
    result(await post(beforeMfa, '/login', { identifier: username, password }));
    await read(beforeMfa, demographics).expect(401);
    await read(beforeMfa, root + '/services/utilization').expect(401);
    setClock(clock() + 31_000);
    result(await post(beforeMfa, '/mfa/verify', { code: code() }));
    await read(beforeMfa, demographics).expect(200);
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(adminContext.principal.userId) },
      { $set: { status: 'SUSPENDED' } },
    );
    await read(beforeMfa, root + '/metrics').expect(401);
    await read(beforeMfa, root + '/appointments/activity').expect(401);
    cases.push(
      'Audit projection, separate bounded quota, and current Administrator eligibility',
    );
    assert.equal(outbound, 0);
    process.stdout.write(
      JSON.stringify({
        mode: 'synthetic_reporting',
        cases,
        outboundSmsCalls: outbound,
        independentValues: Object.fromEntries([
          ...current.map((key) => [key, count(state, key)]),
          ...historical.map((key) => [key, count(history, key)]),
        ]),
        explain,
        patientReports,
        appointmentReports,
        doctorReports,
        exports,
        phase86,
      }) + '\n',
    );
  } finally {
    [globalThis.fetch, http.request, https.request] = transport;
  }
}
