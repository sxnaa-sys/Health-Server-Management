import { inspectRoutes } from './route-review.browser.js';
import { exerciseReporting } from './reporting.js';
import { exerciseNotificationManagement } from './notification-management.js';
import { exerciseAppointmentReminders } from './appointment-reminders.js';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { createApp } from '../src/app.js';
import {
  installSyntheticNotificationIndexes,
  verifySyntheticNotificationDatabase,
} from '../src/notifications/indexes.js';
import { exerciseAppointmentEvents } from './appointment-notification-events.js';
import { AppointmentNotificationEvent } from '../src/notifications/models.js';
import { parseEnv } from '../src/config/env.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { createLoginRoutes } from '../src/auth/login.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';
import { manilaDate } from '../src/auth/policy.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';
import {
  installSyntheticAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { installSyntheticBookingIndex } from '../src/appointments/booking/reads.js';
import { installSyntheticManagementIndexes } from '../src/appointments/admin/indexes.js';
import { Appointment } from '../src/appointments/models.js';
import { appointmentServices } from '../src/appointments/service.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { shiftDay, weekdays } from '../src/scheduling/rules.js';
import { createException, createSchedule } from '../src/scheduling/service.js';
import { installServiceAccessIndexes } from '../src/service-access/indexes.js';
import {
  browserEnabled,
  browserOrigin,
  captureUiReview,
  login,
  withRecordBrowser,
} from './records.browser.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![27017, 27655].includes(port),
);
const uri = `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest&directConnection=true`;
const dbName = 'manito_appointment_test_' + randomUUID().replaceAll('-', '');
const eventDemo = process.argv.includes('--event-demo');
const reminderDemo = process.argv.includes('--reminder-demo');
const managementDemo = process.argv.includes('--management-demo');
const reportingDemo = process.argv.includes('--reporting-demo');
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: uri,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  LOGIN_ENABLED: 'true',
  STAFF_MFA_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  GUARDIAN_REVIEW_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  ...((eventDemo ||
    reminderDemo ||
    managementDemo ||
    reportingDemo ||
    browserEnabled) && {
    NOTIFICATION_SMS_MODE: 'simulation',
    APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: 'true',
  }),
  ...((reminderDemo || managementDemo) && {
    NOTIFICATION_SCHEDULER_ENABLED: 'true',
    NOTIFICATION_SCHEDULER_INTERVAL_SECONDS: '1',
  }),
  ...(managementDemo && { NOTIFICATION_MANAGEMENT_ENABLED: 'true' }),
  ...(reportingDemo && { REPORTING_ENABLED: 'true' }),
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  STAFF_MFA_ENCRYPTION_KEY: key(),
  STAFF_RECOVERY_KEY: key(),
  STAFF_INVITATION_KEY: key(),
  ...(browserEnabled
    ? { CLIENT_URL: browserOrigin }
    : { AUTH_ACCOUNT_RATE_LIMIT: '200', AUTH_IP_RATE_LIMIT: '300' }),
});
let now = Date.now();
const clock = () => now;
const first = shiftDay(manilaDate(new Date(now)), 1);
const day = shiftDay(first, 2);
const password = 'ApptAdm8';
const username = 'appointment.fixture';
const marker = 'SYNTHETIC_PRIVATE_MANAGEMENT_NOTE';
const adminPath = '/admin/appointments';
const patientPath = '/patient/appointments';
const raw = (item) => String(item._id);
const idempotent = (version = 0) => ({
  version,
  confirmed: true,
  key: randomUUID(),
});

if (
  eventDemo ||
  reminderDemo ||
  managementDemo ||
  reportingDemo ||
  browserEnabled
) {
  const probe = new mongoose.mongo.MongoClient(uri, {
    serverSelectionTimeoutMS: 4_000,
  });
  try {
    assert(await verifySyntheticNotificationDatabase(probe.db(dbName)));
  } finally {
    await probe.close();
  }
}
await mongoose.connect(uri, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 4000,
  monitorCommands: true,
});
integration: try {
  const { db } = mongoose.connection;
  assert(syntheticAppointmentDatabase(db));
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  await installSyntheticAppointmentIndexes(db);
  await installSyntheticBookingIndex(db);
  if (
    eventDemo ||
    reminderDemo ||
    managementDemo ||
    reportingDemo ||
    browserEnabled
  ) {
    await installSyntheticManagementIndexes(db);
    await installSyntheticNotificationIndexes(db, {
      delivery: true,
      events: true,
      reminders: reminderDemo || managementDemo || reportingDemo,
      management: managementDemo || reportingDemo,
    });
  }
  await provisionFirstAdministrator({
    username,
    password,
    confirmation: password,
  });
  const auth = {
    origin: env.CLIENT_URL,
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env, clock }),
  };
  const app = createApp({ auth });
  const read = (agent, path) => agent.get('/api/auth' + path);
  async function post(agent, path, body) {
    const token = (await read(agent, '/csrf').expect(200)).body.data.csrfToken;
    return agent
      .post('/api/auth' + path)
      .set('Origin', auth.origin)
      .set('X-CSRF-Token', token)
      .send(body);
  }
  let staff = request.agent(app);
  const admin = (path = '') => read(staff, adminPath + path);
  const command = (ref, action, body) =>
    post(staff, adminPath + '/' + ref + '/' + action, body);
  const result = (response, status = 200, code) => {
    assert.equal(response.status, status, JSON.stringify(response.body));
    if (code) assert.equal(response.body.error.code, code);
    return response.body.data;
  };
  await admin().expect(401);
  result(await post(staff, '/login', { identifier: username, password }));
  await admin().expect(401);
  const setup = result(await post(staff, '/mfa/enrollment/start', {}));
  const totp = new TOTP({ secret: Secret.fromBase32(setup.secret) });
  const code = () => totp.generate({ timestamp: now });
  result(await post(staff, '/mfa/enrollment/confirm', { code: code() }));
  const administrator = await User.findOne({ username }).select(
    '+securityVersion',
  );
  const adminContext = {
    clock,
    requestId: randomUUID(),
    principal: {
      userId: raw(administrator),
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
      securityVersion: administrator.securityVersion,
      mfaVerified: true,
    },
  };

  const passwordHash = await hashPassword(password);
  let sequence = 0;
  async function user(role = 'PATIENT') {
    return User.create({
      role,
      status: 'ACTIVE',
      firstName: 'Synthetic',
      lastName: role,
      passwordHash,
      activatedAt: new Date(now),
      ...(role === 'PATIENT'
        ? {
            mobileNumber: '+63984531' + String(++sequence).padStart(4, '0'),
            mobileVerificationProvider: 'simulation',
            mobileVerifiedAt: new Date(now),
          }
        : { staffSetupProvenance: 'simulation', mfaEnabled: true }),
    });
  }
  async function patient(firstName, account, suffix) {
    return PatientProfile.create({
      firstName,
      lastName: 'Fixture',
      patientId: 'MH-' + suffix,
      accountId: account?._id,
      dateOfBirth: account ? '1994-03-17' : '2022-01-04',
    });
  }
  const [owner, other, guardian] = await Promise.all([user(), user(), user()]);
  const [profile, unrelated, dependent] = await Promise.all([
    patient('Owner', owner, '000001'),
    patient('Unrelated', other, '000002'),
    patient('Dependent', undefined, '000003'),
  ]);
  const relationship = await GuardianRelationship.create({
    guardianAccountId: guardian._id,
    dependentPatientProfileId: dependent._id,
    relationshipType: 'mother',
    reviewMode: 'simulation',
    status: 'APPROVED',
    approvedScopes: [
      'ADMINISTRATIVE_PROFILE',
      'REQUEST_APPOINTMENT',
      'VIEW_APPOINTMENTS',
    ],
  });
  async function signin(account) {
    const agent = request.agent(app);
    result(
      await post(agent, '/login', {
        identifier: account.mobileNumber,
        password,
      }),
    );
    return agent;
  }
  const ownerAgent = await signin(owner);
  const otherAgent = await signin(other);
  const guardianAgent = await signin(guardian);
  const category = await ServiceCategory.create({
    code: 'MANAGEMENT',
    name: 'Synthetic category',
    status: 'ACTIVE',
  });
  const specialty = await Specialty.create({
    code: 'MANAGEMENT',
    name: 'Synthetic specialty',
    status: 'ACTIVE',
  });
  const service = await HealthcareService.create({
    serviceId: 'MH-S-000001',
    name: 'Synthetic appointment service',
    description: 'Synthetic',
    categoryId: category._id,
    status: 'ACTIVE',
    published: true,
    directoryRef: randomUUID(),
    publishedCategoryVersion: 0,
    durationMinutes: 30,
  });
  async function doctor(number, active = true) {
    const account = await user('DOCTOR');
    const row = await DoctorProfile.create({
      doctorId: 'MH-D-00000' + number,
      accountId: account._id,
      displayName: 'Doctor Fixture ' + number,
      professionalTitle: 'Synthetic clinician',
      licenseNumber: marker,
      primarySpecialtyId: specialty._id,
      published: active,
      verificationStatus: 'VERIFIED',
      operationalStatus: active ? 'ACTIVE' : 'INACTIVE',
      publicationSpecialtyVersions: [
        { specialtyId: specialty._id, version: 0 },
      ],
      directoryRef: randomUUID(),
    });
    await DoctorService.create({
      doctorId: row._id,
      serviceId: service._id,
      assignedBy: administrator._id,
      status: 'ACTIVE',
    });
    await createSchedule(adminContext, raw(row), {
      revision: 0,
      from: first,
      days: Object.fromEntries(
        weekdays.map((weekday) => [
          weekday,
          {
            work: [{ start: 480, end: 720 }],
            breaks: [{ start: 600, end: 615 }],
          },
        ]),
      ),
    });
    return row;
  }
  const [doctorOne, doctorTwo, unavailable] = await Promise.all([
    doctor(1),
    doctor(2),
    doctor(3, false),
  ]);
  const submit = async (agent, recipient, startMinute = 480, options = {}) =>
    result(
      await post(agent, patientPath, {
        patientId: raw(recipient),
        serviceRef: service.directoryRef,
        requested: { date: day, startMinute },
        expectedDurationMinutes: 30,
        pendingApprovalAcknowledged: true,
        key: randomUUID(),
        ...options,
      }),
    );
  const find = (row) =>
    Appointment.findOne({ appointmentId: row.appointmentId }).lean();
  const preference = { preferredDoctorRef: doctorOne.directoryRef };
  if (reportingDemo) {
    const disabledReporting = await createLoginRoutes({
      env: { ...env, REPORTING_ENABLED: 'false' },
      clock,
    });
    await exerciseReporting({
      disabledApp: createApp({ auth: { ...auth, login: disabledReporting } }),
      appointmentReportingApp: createApp({ auth }),
      patientReportingApp: createApp({ auth }),
      doctorReportingApp: createApp({ auth }),
      exportReportingApp: createApp({ auth }),
      snapshotReportingApp: createApp({ auth }),
      faultReportingApp: createApp({ auth }),
      roleReportingApp: createApp({ auth }),
      phase86App: createApp({ auth }),
      phase86QuotaApp: createApp({ auth }),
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
      guardian,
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
      setClock: (time) => {
        now = +time;
      },
      browserAuth: browserEnabled ? auth : undefined,
    });
    break integration;
  }
  if (managementDemo) {
    await exerciseNotificationManagement({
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
      guardian,
      relationship,
      profile,
      unrelated,
      dependent,
      ownerAgent,
      otherAgent,
      guardianAgent,
      doctorOne,
      idempotent,
      day,
      app,
      auth,
      password,
      username,
      code,
      signin,
      setClock: (time) => {
        now = +time;
      },
    });
    break integration;
  }
  if (reminderDemo) {
    await exerciseAppointmentReminders({
      db,
      env,
      clock,
      adminContext,
      find,
      submit,
      owner,
      other,
      guardian,
      relationship,
      profile,
      unrelated,
      dependent,
      ownerAgent,
      otherAgent,
      guardianAgent,
      doctorOne,
      doctorTwo,
      idempotent,
      day,
      setClock: (time) => {
        now = +time;
      },
    });
    break integration;
  }
  if (eventDemo) {
    await exerciseAppointmentEvents({
      db,
      env,
      clock,
      adminContext,
      command,
      result,
      find,
      submit,
      post,
      patientPath,
      owner,
      other,
      guardian,
      relationship,
      profile,
      unrelated,
      dependent,
      ownerAgent,
      otherAgent,
      guardianAgent,
      doctorOne,
      doctorTwo,
      idempotent,
      day,
      marker,
      advance: (ms) => {
        now += ms;
      },
    });
    break integration;
  }
  const pending = await submit(ownerAgent, profile, 480, preference);
  const ward = await submit(guardianAgent, dependent, 510);
  const third = await submit(otherAgent, unrelated, 540, preference);
  const fourth = await submit(
    otherAgent,
    unrelated,
    570,
    browserEnabled ? preference : {},
  );
  const detail = async (row, suffix = '') =>
    result(await admin('/' + row.appointmentId + suffix));
  const tracking = (agent, profile, ref) =>
    read(agent, patientPath + '/' + ref).query({ patientId: raw(profile) });

  if (browserEnabled) {
    const eventCount = (row, type) =>
      AppointmentNotificationEvent.countDocuments({
        appointmentReference: row.appointmentId,
        ...(type && { type }),
      });
    assert.equal(await AppointmentNotificationEvent.countDocuments(), 0);
    await installSyntheticManagementIndexes(db);
    const sample = await find(pending);
    await Appointment.insertMany(
      Array.from({ length: 21 }, (_, index) => ({
        appointmentId: 'MH-A-' + String(300000 + index),
        patientId: sample.patientId,
        requesterId: sample.requesterId,
        requesterKind: sample.requesterKind,
        serviceId: sample.serviceId,
        serviceSnapshot: sample.serviceSnapshot,
        requested: sample.requested,
        timezone: sample.timezone,
        status: 'PENDING_APPROVAL',
        digest: 'a'.repeat(64),
        key: randomUUID(),
      })),
    );
    now += 31_000;
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(browser, username, password, code(), 'admin');
      await inspectRoutes(page, '/admin', [
        'dashboard',
        'appointments',
        'appointments/pending',
        'appointments/review',
        'appointments/calendar',
        ['appointment-detail', adminPath + '/' + pending.appointmentId],
      ]);
      await page
        .getByRole('navigation', { name: 'Staff navigation' })
        .getByRole('link', { name: 'Appointments', exact: true })
        .click();
      await page.waitForURL('**/admin/appointments');
      await page
        .getByRole('heading', { name: 'Appointment overview' })
        .waitFor();
      await page
        .getByText('25 matching appointments', { exact: true })
        .waitFor();
      await captureUiReview(page, 'administrator-appointments');
      await page.getByRole('button', { name: 'Next', exact: true }).click();
      await page.getByText('Page 2', { exact: true }).waitFor();
      await page
        .locator('select[name="status"]')
        .selectOption('PENDING_APPROVAL');
      await page
        .getByLabel('Appointment reference, Patient name or ID')
        .fill(pending.appointmentId);
      await page.getByRole('button', { name: 'Apply filters' }).click();
      await page
        .getByText('1 matching appointments', { exact: true })
        .waitFor();
      await page.getByRole('link', { name: 'Pending requests' }).click();
      await page
        .getByRole('link', { name: pending.appointmentId, exact: true })
        .first()
        .click();
      await page
        .getByRole('heading', { name: pending.appointmentId })
        .waitFor();
      await page.getByRole('button', { name: 'Approve request' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Available Doctor').selectOption(raw(doctorOne));
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await page.keyboard.press('Tab');
      assert(
        await dialog.evaluate((element) =>
          element.contains(globalThis.document.activeElement),
        ),
      );
      await page.route(
        '**/api/auth/admin/appointments/*/approve',
        async (route) => {
          const committed = await route.fetch();
          assert.equal(committed.status(), 200);
          await route.abort();
        },
        { times: 1 },
      );
      await dialog.getByRole('button', { name: 'Approve request' }).click();
      await dialog
        .getByText('The result is unknown.', { exact: false })
        .waitFor();
      await dialog
        .getByRole('button', { name: 'Try again', exact: true })
        .click();
      const approvedAudit = await AuditLog.countDocuments({
        targetReference: (await find(pending))._id,
        eventType: 'APPOINTMENT_CONFIRMED',
      });
      assert.equal(approvedAudit, 1);
      assert.equal(await eventCount(pending, 'APPOINTMENT_CONFIRMED'), 1);
      await page
        .getByRole('status')
        .filter({ hasText: 'Appointment decision saved.' })
        .waitFor();
      await page
        .getByRole('button', { name: 'Reschedule or reassign' })
        .click();
      await dialog.getByLabel('Proposed Manila time').fill('08:15');
      await dialog
        .getByRole('button', { name: 'Find available Doctors' })
        .click();
      await dialog.getByLabel('Available Doctor').selectOption(raw(doctorTwo));
      await dialog
        .getByLabel(
          'I acknowledge that this Doctor differs from the requested preference.',
        )
        .check();
      await dialog
        .getByLabel('Reason for alternative assignment')
        .selectOption('STAFFING_CHANGE');
      await dialog
        .getByLabel('Reason for decision')
        .selectOption('SCHEDULE_CHANGE');
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await dialog
        .getByRole('button', { name: 'Reschedule or reassign' })
        .click();
      await page.getByText('Doctor reassigned', { exact: true }).waitFor();
      assert.equal(await eventCount(pending, 'APPOINTMENT_RESCHEDULED'), 1);
      const done = await find(pending);
      assert.equal(String(done.doctorId), raw(doctorTwo));
      assert.equal(String(done.preferredDoctorId), raw(doctorOne));
      await page.getByRole('link', { name: 'Appointment calendar' }).click();
      await page.getByRole('button', { name: 'Daily', exact: true }).click();
      await page.getByRole('button', { name: 'Weekly', exact: true }).click();
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 850 });
        assert(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
        );
      }
      await page.getByLabel('Interface language').selectOption('fil');
      await page
        .getByRole('heading', {
          name: 'Kalendaryo ng appointment',
          exact: true,
        })
        .waitFor();
      const patientPage = await login(
        browser,
        owner.mobileNumber,
        password,
        undefined,
        'patient',
      );
      await inspectRoutes(patientPage, '/patient', [
        ['populated', '/patient/appointments'],
        ['detail', patientPath + '/' + pending.appointmentId],
      ]);
      await patientPage.goto(
        browserOrigin + patientPath + '/' + pending.appointmentId,
      );
      await patientPage
        .getByText(doctorTwo.displayName, { exact: true })
        .waitFor();
      await patientPage.goto(browserOrigin + adminPath);
      await patientPage
        .getByRole('heading', { name: 'Access restricted', exact: true })
        .waitFor();
      await patientPage.close();
      await page.close();
      process.stdout.write(
        'Appointment management Chromium approval, reassignment, calendar, responsive layout, localization, lost-response retry and Patient tracking passed.\n',
      );

      // Use another authentic session in a fresh existing rate-limit window.
      now += 16 * 60_000;
      const reviewer = await login(
        browser,
        username,
        password,
        code(),
        'admin',
      );
      await reviewer.goto(browserOrigin + adminPath + '/' + ward.appointmentId);
      await reviewer.getByRole('button', { name: 'Approve request' }).click();
      const reviewDialog = reviewer.getByRole('dialog');
      await reviewDialog
        .getByLabel('Available Doctor')
        .selectOption(raw(doctorOne));
      await reviewDialog
        .getByLabel('I confirm this appointment decision.')
        .check();
      await reviewDialog
        .getByRole('button', { name: 'Approve request' })
        .click();
      await reviewer
        .getByRole('status')
        .filter({ hasText: 'Appointment decision saved.' })
        .waitFor();

      const carer = await login(
        browser,
        guardian.mobileNumber,
        password,
        undefined,
        'patient',
      );
      await carer.goto(browserOrigin + '/patient/child-appointments');
      await carer
        .getByRole('combobox', { name: 'Choose a child' })
        .selectOption(raw(dependent));
      await carer
        .getByRole('link', { name: new RegExp(ward.appointmentId) })
        .click();
      await carer.getByText(doctorOne.displayName, { exact: true }).waitFor();
      await carer.close();

      await DoctorProfile.updateOne(
        { _id: doctorOne._id },
        { $inc: { scheduleRevision: 1 } },
      );
      await reviewer
        .getByRole('link', { name: 'Review required', exact: true })
        .click();
      await reviewer
        .getByRole('link', { name: ward.appointmentId, exact: true })
        .first()
        .click();
      await reviewer
        .getByRole('button', { name: 'Revalidate and resolve' })
        .click();
      await reviewDialog
        .getByLabel('Reason for decision')
        .selectOption('ADMINISTRATIVE_CORRECTION');
      await reviewDialog
        .getByLabel('I confirm this appointment decision.')
        .check();
      await reviewDialog
        .getByRole('button', { name: 'Revalidate and resolve' })
        .click();
      await reviewer.getByText('Review resolved', { exact: true }).waitFor();
      assert.equal(await eventCount(ward), 1);

      await reviewer.goto(
        browserOrigin + adminPath + '/' + third.appointmentId,
      );
      await reviewer.getByRole('button', { name: 'Reject request' }).click();
      const fillRejection = async () => {
        await reviewDialog
          .getByLabel('Reason shown to the Patient')
          .selectOption('REQUEST_INCOMPLETE');
        await reviewDialog
          .getByLabel('I confirm this appointment decision.')
          .check();
      };
      await fillRejection();
      await Appointment.updateOne(
        { appointmentId: third.appointmentId },
        { $inc: { __v: 1 } },
      );
      await reviewDialog
        .getByRole('button', { name: 'Reject request' })
        .click();
      await reviewDialog
        .getByRole('alert')
        .filter({ hasText: 'The appointment changed' })
        .waitFor();
      await reviewDialog
        .getByRole('button', { name: 'Refresh', exact: true })
        .click();
      await reviewer.getByRole('button', { name: 'Reject request' }).click();
      await fillRejection();
      await reviewDialog
        .getByRole('button', { name: 'Reject request' })
        .click();
      await reviewer.getByText('Request rejected', { exact: true }).waitFor();
      assert.equal(await eventCount(third, 'APPOINTMENT_REJECTED'), 1);
      await reviewer
        .getByText(
          'Reason shown to the Patient: Request needs more information',
          { exact: true },
        )
        .waitFor();

      await reviewer.goto(browserOrigin + adminPath + '/' + ward.appointmentId);
      await reviewer
        .getByRole('button', { name: 'Cancel appointment' })
        .click();
      await reviewDialog
        .getByLabel('Reason shown to the Patient')
        .selectOption('PATIENT_REQUEST');
      await reviewDialog
        .getByLabel('I confirm this appointment decision.')
        .check();
      await reviewDialog
        .getByRole('button', { name: 'Cancel appointment' })
        .click();
      await reviewer
        .getByText('Appointment cancelled', { exact: true })
        .waitFor();
      assert.equal((await find(ward)).status, 'CANCELLED');
      assert.equal(await eventCount(ward, 'APPOINTMENT_CANCELLED'), 1);
      await reviewer.close();
      process.stdout.write(
        'Appointment management Chromium Guardian tracking, review resolution, stale rejection retry and cancellation passed.\n',
      );
    });

    now += 16 * 60_000;
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(browser, username, password, code(), 'admin');
      await page.goto(browserOrigin + adminPath + '/' + fourth.appointmentId);
      const approve = page.getByRole('button', { name: 'Approve request' });
      const dialog = page.getByRole('dialog');
      await approve.focus();
      await page.keyboard.press('Enter');
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(
        (element) => element === globalThis.document.activeElement,
        await approve.elementHandle(),
      );
      await approve.click();
      await dialog.getByLabel('Available Doctor').selectOption(raw(doctorTwo));
      await dialog
        .getByLabel(
          'I acknowledge that this Doctor differs from the requested preference.',
        )
        .check();
      await dialog
        .getByLabel('Reason for alternative assignment')
        .selectOption('STAFFING_CHANGE');
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await dialog.getByRole('button', { name: 'Approve request' }).click();
      await page.getByText('Appointment approved', { exact: true }).waitFor();
      const before = await find(fourth);
      assert.equal(String(before.doctorId), raw(doctorTwo));
      await page
        .getByRole('button', { name: 'Reschedule or reassign' })
        .click();
      await dialog.getByLabel('Proposed Manila time').fill('10:15');
      await dialog
        .getByRole('button', { name: 'Find available Doctors' })
        .click();
      await dialog.getByLabel('Available Doctor').selectOption(raw(doctorTwo));
      await dialog
        .getByLabel('Reason for decision')
        .selectOption('SCHEDULE_CHANGE');
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await User.updateOne(
        { _id: doctorTwo.accountId },
        { $set: { status: 'SUSPENDED' } },
      );
      try {
        await dialog
          .getByRole('button', { name: 'Reschedule or reassign' })
          .click();
        await dialog
          .getByRole('alert')
          .filter({ hasText: 'The Doctor is no longer eligible' })
          .waitFor();
        const after = await find(fourth);
        assert.deepEqual(after.scheduled, before.scheduled);
        assert.equal(String(after.doctorId), String(before.doctorId));
        assert.equal(after.__v, before.__v);
      } finally {
        await User.updateOne(
          { _id: doctorTwo.accountId },
          { $set: { status: 'ACTIVE' } },
        );
      }
    });

    now = +(await find(fourth)).scheduled.end + 60_000;
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(browser, username, password, code(), 'admin');
      await page.goto(browserOrigin + adminPath + '/' + fourth.appointmentId);
      await page.getByRole('button', { name: 'Record no-show' }).click();
      const dialog = page.getByRole('dialog');
      await dialog
        .getByLabel('Reason for decision')
        .selectOption('ADMINISTRATIVE_CORRECTION');
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await dialog.getByRole('button', { name: 'Record no-show' }).click();
      await page.getByText('No-show recorded', { exact: true }).waitFor();
      assert.equal((await find(fourth)).status, 'NO_SHOW');
      assert.equal(await eventCount(fourth), 1);
      process.stdout.write(
        'Appointment management Chromium keyboard focus, alternative approval, failed replacement and elapsed no-show passed.\n',
      );
    });
  } else {
    result(await read(ownerAgent, adminPath), 403, 'APPOINTMENT_DENIED');
    result(await admin(), 503, 'APPOINTMENT_INDEXES_REQUIRED');
    await Appointment.collection.createIndex(
      { 'requested.date': 1 },
      { sparse: true },
    );
    result(await admin(), 503, 'APPOINTMENT_INDEXES_REQUIRED');
    await Appointment.collection.dropIndex('requested.date_1');
    await installSyntheticManagementIndexes(db);
    const decisionIndex =
      'actorAccountId_1_targetReference_1_appointmentCommandKey_1';
    await AuditLog.collection.dropIndex(decisionIndex);
    result(
      await command(pending.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      }),
      503,
      'APPOINTMENT_INDEXES_REQUIRED',
    );
    assert.equal((await find(pending)).status, 'PENDING_APPROVAL');
    await installSyntheticManagementIndexes(db);
    const startStats = result(await admin('/stats'));
    assert.deepEqual(
      [
        startStats.total,
        startStats.pending,
        startStats.confirmed,
        startStats.today,
        startStats.review,
      ],
      [4, 4, 0, 0, 0],
    );
    for (const search of [
      pending.appointmentId,
      'Owner Fixture',
      profile.patientId,
    ]) {
      const data = result(
        await admin().query({
          search,
          status: 'PENDING_APPROVAL',
          from: day,
          until: day,
        }),
      );
      assert.deepEqual(
        data.rows.map(({ appointmentId }) => appointmentId),
        [pending.appointmentId],
      );
    }
    result(await admin().query({ 'search[$ne]': 'x' }), 400);
    result(await admin().query({ page: 51 }), 400);
    result(await admin('/MH-A-999999'), 404, 'APPOINTMENT_NOT_FOUND');
    assert.equal(
      result(await admin().query({ group: 'pending' })).rows[0].appointmentId,
      pending.appointmentId,
    );
    assert.deepEqual(
      (await detail(pending, '/candidates')).candidates.map(
        ({ id, preferred }) => [id, preferred],
      ),
      [
        [raw(doctorOne), true],
        [raw(doctorTwo), false],
      ],
    );
    assert.equal((await detail(ward)).requesterKind, 'GUARDIAN');
    assert.equal((await detail(ward)).requester, 'Synthetic PATIENT');
    assert.equal(
      result(await admin('/calendar').query({ date: day, view: 'daily' }))
        .total,
      4,
    );
    assert.equal(
      result(await admin('/calendar').query({ date: day, view: 'weekly' })).rows
        .length,
      4,
    );
    const doctorConflict = await submit(otherAgent, unrelated);
    const patientConflict = await submit(ownerAgent, profile);
    const approvalRequest = {
      ...idempotent(),
      doctorId: raw(doctorOne),
      notes: marker,
    };
    const [left, right] = await Promise.all([
      command(pending.appointmentId, 'approve', approvalRequest),
      command(pending.appointmentId, 'approve', approvalRequest),
    ]);
    assert.deepEqual([result(left).replayed, result(right).replayed].sort(), [
      false,
      true,
    ]);
    result(
      await command(pending.appointmentId, 'approve', {
        ...approvalRequest,
        doctorId: raw(doctorTwo),
      }),
      409,
      'APPOINTMENT_IDEMPOTENCY_CONFLICT',
    );
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: (await find(pending))._id,
        eventType: 'APPOINTMENT_CONFIRMED',
      }),
      1,
    );
    assert.doesNotMatch(
      (await tracking(ownerAgent, profile, pending.appointmentId)).text,
      new RegExp(marker),
    );
    assert.equal(
      result(await tracking(ownerAgent, profile, pending.appointmentId))
        .assignedDoctor,
      doctorOne.displayName,
    );
    assert.equal((await detail(pending)).notes, marker);

    result(
      await command(doctorConflict.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      }),
      409,
      'DOCTOR_APPOINTMENT_CONFLICT',
    );
    result(
      await command(patientConflict.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorTwo),
      }),
      409,
      'PATIENT_APPOINTMENT_CONFLICT',
    );
    result(
      await command(third.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorTwo),
      }),
      400,
      'APPOINTMENT_ALTERNATIVE_REQUIRED',
    );
    result(
      await command(third.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(unavailable),
        alternative: { confirmed: true, reason: 'STAFFING_CHANGE' },
      }),
      409,
      'APPOINTMENT_DOCTOR_UNAVAILABLE',
    );
    const alternative = { confirmed: true, reason: 'STAFFING_CHANGE' };
    result(
      await command(third.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorTwo),
        alternative,
      }),
    );
    assert.equal(
      (await detail(third, '/activity')).rows[0].change.alternativeReason,
      'STAFFING_CHANGE',
    );

    const replace = {
      ...idempotent(1),
      doctorId: raw(doctorTwo),
      scheduled: { date: day, startMinute: 520 },
      alternative,
      reason: 'SCHEDULE_CHANGE',
    };
    result(
      await command(pending.appointmentId, 'reschedule', replace),
      409,
      'DOCTOR_APPOINTMENT_CONFLICT',
    );
    assert.equal(String((await find(pending)).doctorId), raw(doctorOne));
    const change = { ...replace, scheduled: { date: day, startMinute: 480 } };
    result(await command(pending.appointmentId, 'reschedule', change));
    assert(
      result(await command(pending.appointmentId, 'reschedule', change))
        .replayed,
    );
    assert.equal(
      String((await find(pending)).preferredDoctorId),
      raw(doctorOne),
    );

    await DoctorProfile.updateOne(
      { _id: doctorTwo._id },
      { $inc: { scheduleRevision: 1 } },
    );
    assert.equal(result(await admin('/stats')).review, 2);
    assert.deepEqual(
      new Set(
        result(await admin().query({ group: 'review' })).rows.map(
          ({ appointmentId }) => appointmentId,
        ),
      ),
      new Set([pending.appointmentId, third.appointmentId]),
    );
    // Commit a newer source revision after the reviewer has read the appointment
    // but before the reservation fence can be acquired.
    const doctorFence = DoctorProfile.collection.findOneAndUpdate;
    let intervened = false;
    DoctorProfile.collection.findOneAndUpdate = async function (
      filter,
      update,
      options,
    ) {
      if (
        !intervened &&
        options?.session &&
        String(filter._id) === raw(doctorTwo) &&
        update.$inc?.appointmentFence
      ) {
        intervened = true;
        await DoctorProfile.collection.updateOne(
          { _id: doctorTwo._id },
          {
            $inc: { scheduleRevision: 1 },
            $set: { scheduleReviewRequired: true },
          },
        );
      }
      return doctorFence.call(this, filter, update, options);
    };
    try {
      result(
        await command(pending.appointmentId, 'resolve', {
          ...idempotent(2),
          reason: 'ADMINISTRATIVE_CORRECTION',
        }),
        409,
        'APPOINTMENT_SCHEDULE_CONFLICT',
      );
    } finally {
      DoctorProfile.collection.findOneAndUpdate = doctorFence;
    }
    assert(intervened);
    assert.equal((await find(pending)).__v, 2);
    assert.equal((await detail(pending)).reviewRequired, true);
    await DoctorProfile.updateOne(
      { _id: doctorTwo._id },
      {
        $unset: { scheduleReviewRequired: 1 },
        $inc: { scheduleRevision: 1 },
      },
    );
    result(
      await command(pending.appointmentId, 'resolve', {
        ...idempotent(2),
        reason: 'ADMINISTRATIVE_CORRECTION',
      }),
    );
    assert.equal((await detail(pending)).reviewRequired, false);
    await createException(adminContext, raw(doctorTwo), {
      revision: (await DoctorProfile.findById(doctorTwo._id)).scheduleRevision,
      from: day,
      type: 'PARTIAL_DAY',
      interval: { start: 540, end: 570 },
      reason: 'LEAVE',
      notes: marker,
    });
    result(
      await command(third.appointmentId, 'resolve', {
        ...idempotent(1),
        reason: 'SCHEDULE_CHANGE',
      }),
      409,
      'APPOINTMENT_SCHEDULE_CONFLICT',
    );
    assert.equal((await detail(third)).reviewRequired, true);
    result(
      await command(third.appointmentId, 'cancel', {
        ...idempotent(1),
        publicReason: 'SCHEDULING_CONFLICT',
        notes: marker,
      }),
    );
    const cancelled = await tracking(
      otherAgent,
      unrelated,
      third.appointmentId,
    );
    assert.equal(result(cancelled).publicReason, 'SCHEDULING_CONFLICT');
    assert.doesNotMatch(cancelled.text, new RegExp(marker));

    const originalAudit = AuditLog.create;
    AuditLog.create = async function (events, ...args) {
      if (events[0].eventType === 'APPOINTMENT_REJECTED') throw Error(marker);
      return originalAudit.call(this, events, ...args);
    };
    try {
      const failed = await command(fourth.appointmentId, 'reject', {
        ...idempotent(),
        publicReason: 'REQUEST_INCOMPLETE',
      });
      result(failed, 503, 'APPOINTMENTS_UNAVAILABLE');
      assert.doesNotMatch(failed.text, new RegExp(marker));
    } finally {
      AuditLog.create = originalAudit;
    }
    assert.equal((await find(fourth)).status, 'PENDING_APPROVAL');
    const decisions = await Promise.all([
      command(fourth.appointmentId, 'reject', {
        ...idempotent(),
        publicReason: 'REQUEST_INCOMPLETE',
      }),
      command(fourth.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      }),
    ]);
    assert.deepEqual(decisions.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: (await find(fourth))._id,
        'appointmentChange.version': 1,
      }),
      1,
    );

    const guardianFence = GuardianRelationship.collection.findOneAndUpdate;
    let revokedDuringApproval = false;
    GuardianRelationship.collection.findOneAndUpdate = async function (
      filter,
      update,
      options,
    ) {
      if (
        !revokedDuringApproval &&
        options?.session &&
        String(filter._id) === raw(relationship) &&
        update.$inc?.appointmentFence
      ) {
        revokedDuringApproval = true;
        await GuardianRelationship.collection.updateOne(
          { _id: relationship._id },
          {
            $set: { status: 'REVOKED', revokedAt: new Date(now) },
          },
        );
      }
      return guardianFence.call(this, filter, update, options);
    };
    try {
      result(
        await command(ward.appointmentId, 'approve', {
          ...idempotent(),
          doctorId: raw(doctorOne),
        }),
        409,
        'APPOINTMENT_REQUESTER_UNAVAILABLE',
      );
    } finally {
      GuardianRelationship.collection.findOneAndUpdate = guardianFence;
    }
    assert(revokedDuringApproval);
    result(await tracking(guardianAgent, dependent, ward.appointmentId), 404);
    result(
      await command(pending.appointmentId, 'no-show', {
        ...idempotent(3),
        reason: 'Synthetic no-show',
      }),
      409,
      'APPOINTMENT_OUTSIDE_INTERVAL',
    );
    assert.equal(
      await db.collection('patient_care_grants').countDocuments(),
      0,
    );

    const measurementRequest = await submit(ownerAgent, profile, 645);
    const sample = await find(measurementRequest);
    await Appointment.insertMany(
      Array.from({ length: 64 }, (_, index) => ({
        appointmentId: 'MH-A-' + String(300000 + index),
        patientId: sample.patientId,
        requesterId: sample.requesterId,
        requesterKind: sample.requesterKind,
        serviceId: sample.serviceId,
        serviceSnapshot: sample.serviceSnapshot,
        requested: sample.requested,
        timezone: sample.timezone,
        status: 'PENDING_APPROVAL',
        digest: 'a'.repeat(64),
        key: randomUUID(),
      })),
    );
    const latest = result(await admin().query({ sort: 'newest', page: 1 }));
    const next = result(await admin().query({ sort: 'newest', page: 2 }));
    assert.equal(latest.rows.length, 20);
    assert(latest.hasNext);
    assert.equal(
      latest.rows.some(({ appointmentId }) =>
        next.rows.some((row) => row.appointmentId === appointmentId),
      ),
      false,
    );
    const sampleCount = await Appointment.countDocuments();
    const measured = [];
    for (const suffix of [
      '/stats',
      '',
      '?group=pending',
      '/calendar?view=weekly&date=' + day,
      '/' + measurementRequest.appointmentId + '/candidates',
      '?group=review',
    ]) {
      const client = mongoose.connection.getClient();
      let reads = 0;
      const listener = ({ commandName }) => {
        if (
          ['aggregate', 'find', 'listCollections', 'listIndexes'].includes(
            commandName,
          )
        )
          reads++;
      };
      client.on('commandStarted', listener);
      try {
        const start = performance.now();
        result(await admin(suffix));
        measured.push([suffix, reads, Math.round(performance.now() - start)]);
        assert(reads <= 15);
      } finally {
        client.off('commandStarted', listener);
      }
    }
    process.stdout.write(
      'Appointment management bounded reads on ' +
        sampleCount +
        ' appointments (route, commands, ms): ' +
        JSON.stringify(measured) +
        '\n',
    );

    now += 301000;
    result(
      await command(measurementRequest.appointmentId, 'reject', {
        ...idempotent(),
        publicReason: 'OTHER',
      }),
      403,
      'MFA_REQUIRED',
    );
    assert.equal((await find(measurementRequest)).status, 'PENDING_APPROVAL');
    now = +(await find(pending)).scheduled.end + 60000;
    const expired = await command(pending.appointmentId, 'no-show', {
      ...idempotent(3),
      reason: 'Synthetic elapsed appointment',
    });
    assert.equal(expired.status, 401);
    // The fixture jumped several days. Start a new HTTP instance for the new day
    // while retaining the persisted session, audit, and account-rate stores.
    staff = request.agent(createApp({ auth }));
    result(await post(staff, '/login', { identifier: username, password }));
    result(await post(staff, '/mfa/verify', { code: code() }));
    assert(result(await admin('/stats')).today >= 1);
    const elapsedPending = await detail(doctorConflict);
    assert.equal(elapsedPending.status, 'PENDING_APPROVAL');
    assert(elapsedPending.started);
    result(
      await command(doctorConflict.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      }),
      409,
      'APPOINTMENT_TIME_ELAPSED',
    );
    assert.equal((await detail(pending)).status, 'CONFIRMED');
    const noShow = {
      ...idempotent(3),
      reason: 'Synthetic elapsed appointment',
    };
    const recorded = await Promise.all([
      command(pending.appointmentId, 'no-show', noShow),
      command(pending.appointmentId, 'no-show', noShow),
    ]);
    assert.deepEqual(
      recorded.map((response) => result(response).replayed).sort(),
      [false, true],
    );
    assert.equal((await find(pending)).status, 'NO_SHOW');
    const futureDay = shiftDay(day, 1);
    const futureOther = await signin(other);
    const validation = await submit(futureOther, unrelated, 645, {
      requested: { date: futureDay, startMinute: 645 },
    });
    const validationApproval = () =>
      command(validation.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      });
    const mutations = [
      [
        HealthcareService,
        { _id: service._id },
        { status: 'INACTIVE' },
        { status: 'ACTIVE' },
        'APPOINTMENT_SERVICE_UNAVAILABLE',
      ],
      [
        ServiceCategory,
        { _id: category._id },
        { status: 'INACTIVE' },
        { status: 'ACTIVE' },
        'APPOINTMENT_SERVICE_UNAVAILABLE',
      ],
      [
        PatientProfile,
        { _id: unrelated._id },
        { status: 'ARCHIVED' },
        { status: 'ACTIVE' },
        'APPOINTMENT_PATIENT_UNAVAILABLE',
      ],
      [
        DoctorService,
        { doctorId: doctorOne._id, serviceId: service._id },
        { status: 'INACTIVE' },
        { status: 'ACTIVE' },
        'APPOINTMENT_DOCTOR_UNAVAILABLE',
      ],
      [
        HealthcareService,
        { _id: service._id },
        { durationMinutes: 45 },
        { durationMinutes: 30 },
        'APPOINTMENT_SERVICE_DURATION_CHANGED',
      ],
    ];
    for (const [model, filter, change, restore, expected] of mutations) {
      await model.updateOne(filter, { $set: change });
      result(await validationApproval(), 409, expected);
      await model.updateOne(filter, { $set: restore });
    }
    assert.equal((await find(validation)).status, 'PENDING_APPROVAL');
    const approvalRace = await submit(futureOther, unrelated, 510, {
      requested: { date: futureDay, startMinute: 510 },
    });
    const outcomes = await Promise.all([
      command(approvalRace.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: raw(doctorOne),
      }),
      command(approvalRace.appointmentId, 'cancel', {
        ...idempotent(),
        publicReason: 'PATIENT_REQUEST',
      }),
    ]);
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 409]);
    async function intervene(model, id, update, work) {
      const collection = model.collection;
      const original = collection.findOneAndUpdate;
      let crossed = false;
      collection.findOneAndUpdate = async function (filter, change, options) {
        if (
          !crossed &&
          options?.session &&
          String(filter._id) === String(id) &&
          change.$inc?.appointmentFence
        ) {
          crossed = true;
          await collection.updateOne({ _id: id }, update);
        }
        return original.call(this, filter, change, options);
      };
      try {
        await work();
        assert(crossed);
      } finally {
        collection.findOneAndUpdate = original;
      }
    }
    await intervene(
      User,
      doctorOne.accountId,
      { $set: { status: 'SUSPENDED' } },
      async () =>
        result(
          await validationApproval(),
          409,
          'APPOINTMENT_DOCTOR_UNAVAILABLE',
        ),
    );
    await User.updateOne(
      { _id: doctorOne.accountId },
      { $set: { status: 'ACTIVE' } },
    );
    await intervene(
      HealthcareService,
      service._id,
      { $set: { status: 'INACTIVE' } },
      async () =>
        result(
          await validationApproval(),
          409,
          'APPOINTMENT_SERVICE_UNAVAILABLE',
        ),
    );
    await HealthcareService.updateOne(
      { _id: service._id },
      { $set: { status: 'ACTIVE' } },
    );

    const secondAdministrator = await user('ADMIN');
    const differentActor = {
      requestId: randomUUID(),
      principal: {
        userId: raw(secondAdministrator),
        role: 'ADMIN',
        accountStatus: 'ACTIVE',
        securityVersion: 0,
        mfaVerified: true,
      },
    };
    const independentApproval = await Promise.allSettled([
      validationApproval().then((response) => result(response)),
      appointmentServices(env, { clock }).decideAdmin(
        differentActor,
        validation.appointmentId,
        'approve',
        {
          ...idempotent(),
          doctorId: raw(doctorOne),
        },
      ),
    ]);
    assert.equal(
      independentApproval.filter(({ status }) => status === 'fulfilled').length,
      1,
    );
    const lostDecision = independentApproval.find(
      ({ status }) => status === 'rejected',
    ).reason;
    assert(
      lostDecision.code === 'APPOINTMENT_STALE' || lostDecision.actual === 409,
    );
    const beforeReplacement = await find(validation);
    assert.equal(beforeReplacement.__v, 1);
    await intervene(
      DoctorProfile,
      doctorTwo._id,
      {
        $inc: { scheduleRevision: 1 },
        $set: { scheduleReviewRequired: true },
      },
      async () =>
        result(
          await command(validation.appointmentId, 'reschedule', {
            ...idempotent(1),
            doctorId: raw(doctorTwo),
            scheduled: { date: futureDay, startMinute: 645 },
            reason: 'SCHEDULE_CHANGE',
          }),
          409,
          'APPOINTMENT_SCHEDULE_CONFLICT',
        ),
    );
    assert.equal(String((await find(validation)).doctorId), raw(doctorOne));
    assert.equal((await find(validation)).__v, 1);
    await DoctorProfile.updateOne(
      { _id: doctorTwo._id },
      { $unset: { scheduleReviewRequired: 1 } },
    );
    const replacements = await Promise.all([
      command(validation.appointmentId, 'reschedule', {
        ...idempotent(1),
        doctorId: raw(doctorOne),
        scheduled: { date: futureDay, startMinute: 675 },
        reason: 'SCHEDULE_CHANGE',
      }),
      command(validation.appointmentId, 'reschedule', {
        ...idempotent(1),
        doctorId: raw(doctorTwo),
        scheduled: { date: futureDay, startMinute: 645 },
        reason: 'STAFFING_CHANGE',
      }),
    ]);
    assert.deepEqual(
      replacements.map(({ status }) => status).sort(),
      [200, 409],
    );
    const reservedBeforeRace = await find(validation);
    assert.equal(reservedBeforeRace.__v, 2);
    const sameDoctor = String(reservedBeforeRace.doctorId);
    const competingTimes = await Promise.all(
      [630, 660].map((startMinute) =>
        command(validation.appointmentId, 'reschedule', {
          ...idempotent(2),
          doctorId: sameDoctor,
          scheduled: { date: futureDay, startMinute },
          reason: 'SCHEDULE_CHANGE',
        }),
      ),
    );
    assert.deepEqual(
      competingTimes.map(({ status }) => status).sort(),
      [200, 409],
    );
    const releaseRace = await Promise.all([
      command(validation.appointmentId, 'reschedule', {
        ...idempotent(3),
        doctorId: raw(doctorTwo),
        scheduled: { date: futureDay, startMinute: 690 },
        reason: 'SCHEDULE_CHANGE',
      }),
      command(validation.appointmentId, 'cancel', {
        ...idempotent(3),
        publicReason: 'PATIENT_REQUEST',
      }),
    ]);
    assert.deepEqual(
      releaseRace.map(({ status }) => status).sort(),
      [200, 409],
    );
    const afterRace = await find(validation);
    assert.equal(afterRace.__v, 4);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: afterRace._id,
        'appointmentChange.version': 4,
      }),
      1,
    );

    result(
      await command(pending.appointmentId, 'cancel', {
        ...idempotent(4),
        publicReason: 'OTHER',
      }),
      409,
      'INVALID_APPOINTMENT_TRANSITION',
    );
    const history = await find(pending);
    const inProgress = await Appointment.create({
      appointmentId: 'MH-A-400001',
      patientId: history.patientId,
      requesterId: history.requesterId,
      requesterKind: history.requesterKind,
      serviceId: history.serviceId,
      serviceSnapshot: history.serviceSnapshot,
      requested: history.requested,
      scheduled: history.scheduled,
      timezone: history.timezone,
      doctorId: history.doctorId,
      baseline: history.baseline,
      status: 'IN_PROGRESS',
      decision: {
        action: 'begin',
        actor: doctorTwo.accountId,
        relationship: 'DOCTOR',
        at: new Date(now),
      },
      key: randomUUID(),
      digest: 'a'.repeat(64),
    });
    result(
      await command(inProgress.appointmentId, 'cancel', {
        ...idempotent(),
        publicReason: 'OTHER',
      }),
      409,
      'INVALID_APPOINTMENT_TRANSITION',
    );
    await HealthcareService.updateOne(
      { _id: service._id },
      {
        $set: {
          name: 'Renamed synthetic service',
          archivedAt: new Date(now),
        },
      },
    );
    await DoctorProfile.updateOne(
      { _id: doctorTwo._id },
      { $set: { archivedAt: new Date(now) } },
    );
    await PatientProfile.updateOne(
      { _id: profile._id },
      { $set: { status: 'ARCHIVED' } },
    );
    const historical = await detail(pending);
    assert.equal(historical.appointmentId, pending.appointmentId);
    assert.equal(historical.service.name, service.name);
    assert.equal(historical.assignedName, doctorTwo.displayName);
    assert.equal(historical.patient.archived, true);
    await User.updateOne(
      { _id: administrator._id },
      { $set: { status: 'SUSPENDED' } },
    );
    await admin('/stats').expect(401);
    process.stdout.write(
      'Appointment management API, transaction, audit, review, readiness, tracking and authorization passed.\n',
    );
  }
} finally {
  if (
    mongoose.connection.db &&
    syntheticAppointmentDatabase(mongoose.connection.db)
  )
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
