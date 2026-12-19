import { inspectRoutes } from './route-review.browser.js';
import { installSyntheticNotificationIndexes } from '../src/notifications/indexes.js';
import { AppointmentNotificationEvent } from '../src/notifications/models.js';
import { AppointmentReminder } from '../src/notifications/reminder-model.js';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Secret, TOTP } from 'otpauth';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { verifyAppointmentInventory } from './appointment-index-inventory.js';
import { configureRegistration } from '../src/auth/registration/runtime.js';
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
import { installSyntheticManagementIndexes } from '../src/appointments/admin/indexes.js';
import { installSyntheticBookingIndex } from '../src/appointments/booking/reads.js';
import { installSyntheticDoctorAppointmentIndexes } from '../src/appointments/doctor/indexes.js';
import {
  installSyntheticAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { Appointment } from '../src/appointments/models.js';
import { appointmentServices } from '../src/appointments/service.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import { parseEnv } from '../src/config/env.js';
import {
  CareGrant,
  ClinicalRecord,
  PatientSummary,
} from '../src/patients/models.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { shiftDay, toUtcInterval, weekdays } from '../src/scheduling/rules.js';
import { createSchedule } from '../src/scheduling/service.js';
import { installServiceAccessIndexes } from '../src/service-access/indexes.js';
import {
  browserEnabled,
  browserOrigin,
  login,
  withRecordBrowser,
} from './records.browser.js';

import {
  exerciseAppointmentJourneyBrowser,
  exerciseAppointmentJourneyHttp,
  registerJourneyPatient,
} from './appointment-journey.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![27017, 27655].includes(port),
);
const uri =
  'mongodb://127.0.0.1:' +
  port +
  '/?replicaSet=manitoTest&directConnection=true';
const secret = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: uri,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  STAFF_MFA_ENABLED: 'true',
  LOGIN_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  GUARDIAN_REVIEW_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  SESSION_SECRET: secret(),
  OTP_HMAC_SECRET: secret(),
  STAFF_MFA_ENCRYPTION_KEY: secret(),
  STAFF_RECOVERY_KEY: secret(),
  STAFF_INVITATION_KEY: secret(),
  AUTH_ACCOUNT_RATE_LIMIT: '200',
  AUTH_IP_RATE_LIMIT: '300',
  ...(browserEnabled && {
    CLIENT_URL: browserOrigin,
    NOTIFICATION_SMS_MODE: 'simulation',
    APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: 'true',
    NOTIFICATION_SCHEDULER_ENABLED: 'true',
  }),
});
const dbName = 'manito_appointment_test_' + randomUUID().replaceAll('-', '');
const api = '/api/auth';
const staffPath = '/doctor/appointments';
const consultPath = '/doctor/consultations';
const patientPath = '/patient/appointments';
const password = 'DoctorA8';
const username = 'doctor-appointments.admin';
const privateNote = 'SYNTHETIC_PRIVATE_APPOINTMENT_NOTE';
const clinicalMarker = 'SYNTHETIC_PRIVATE_CLINICAL_DOCUMENTATION';
async function captureAppointmentUi(page, name) {
  if (!process.env.MANITO_UI_REVIEW_DIR) return;
  const { mkdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  await mkdir(process.env.MANITO_UI_REVIEW_DIR, { recursive: true });
  await page.screenshot({
    path: join(process.env.MANITO_UI_REVIEW_DIR, name + '-desktop.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: join(process.env.MANITO_UI_REVIEW_DIR, name + '-mobile.png'),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 850 });
}
const raw = (row) => String(row._id);
const instant = (date, minute) =>
  +toUtcInterval(date, { start: minute, end: minute + 1 }).start;
let now = Date.now();
const clock = () => now;
const first = shiftDay(manilaDate(new Date(now)), 1);
const day = shiftDay(first, 1);
const input = (version, extra = {}) => ({
  version,
  key: randomUUID(),
  confirmed: true,
  ...extra,
});
await mongoose.connect(uri, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 4500,
  monitorCommands: true,
});

let verifiedTestDatabase = false;
try {
  const { db } = mongoose.connection;
  assert(syntheticAppointmentDatabase(db));
  const hello = await db.admin().command({ hello: 1 });
  assert.equal(hello.isWritablePrimary && hello.setName, 'manitoTest');
  assert.deepEqual(hello.hosts, ['127.0.0.1:' + port]);
  assert.equal(db.databaseName, dbName);
  verifiedTestDatabase = true;
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  await installSyntheticAppointmentIndexes(db);
  await installSyntheticBookingIndex(db);
  await installSyntheticManagementIndexes(db);
  if (browserEnabled)
    await installSyntheticNotificationIndexes(db, {
      delivery: true,
      events: true,
      reminders: true,
    });
  await provisionFirstAdministrator({
    username,
    password,
    confirmation: password,
  });

  const auth = {
    origin: env.CLIENT_URL,
    registration: await configureRegistration(env, mongoose.connection),
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env, clock }),
  };
  const app = createApp({ auth });
  const get = (agent, path) => agent.get(api + path);
  async function send(agent, path, body, method = 'post') {
    const token = (await get(agent, '/csrf').expect(200)).body.data.csrfToken;
    return agent[method](api + path)
      .set('Origin', auth.origin)
      .set('X-CSRF-Token', token)
      .send(body);
  }
  const result = (response, status = 200, code) => {
    assert.equal(response.status, status, JSON.stringify(response.body));
    if (code) assert.equal(response.body.error.code, code);
    return response.body.data;
  };
  const admin = request.agent(app);
  result(await send(admin, '/login', { identifier: username, password }));
  async function enroll(agent) {
    const entry = result(await send(agent, '/mfa/enrollment/start', {}));
    const authenticator = new TOTP({ secret: Secret.fromBase32(entry.secret) });
    result(
      await send(agent, '/mfa/enrollment/confirm', {
        code: authenticator.generate({ timestamp: now }),
      }),
    );
    return authenticator;
  }
  const adminAuthenticator = await enroll(admin);
  const adminAccount = await User.findOne({ username }).select(
    '+securityVersion',
  );
  const context = (user, overrides = {}) => ({
    requestId: randomUUID(),
    clock,
    principal: {
      userId: raw(user),
      role: user.role,
      accountStatus: user.status,
      securityVersion: user.securityVersion,
      mfaVerified: user.role !== 'PATIENT',
      ...overrides,
    },
  });
  const adminContext = context(adminAccount);
  const category = await ServiceCategory.create({
    code: 'DOCTORAPPT',
    name: 'Synthetic category',
    status: 'ACTIVE',
  });
  const specialty = await Specialty.create({
    code: 'DOCTORAPPT',
    name: 'Synthetic specialty',
    status: 'ACTIVE',
  });
  const service = await HealthcareService.create({
    serviceId: 'MH-S-000001',
    name: 'Synthetic consultation service',
    description: 'Synthetic',
    categoryId: category._id,
    status: 'ACTIVE',
    published: true,
    directoryRef: randomUUID(),
    publishedCategoryVersion: 0,
    durationMinutes: 30,
  });
  async function clinician(n) {
    const username = 'appointment-doctor.' + n;
    const invite = result(
      await send(admin, '/staff/invitations', {
        username,
        firstName: 'Synthetic',
        lastName: 'Clinician ' + n,
      }),
    );
    const token = new URLSearchParams(new URL(invite.link).hash.slice(1)).get(
      'invite',
    );
    const agent = request.agent(app);
    result(await send(agent, '/staff/invitations/accept', { token, password }));
    const authenticator = await enroll(agent);
    const account = await User.findOne({ username }).select('+securityVersion');
    const profile = await DoctorProfile.create({
      accountId: account._id,
      doctorId: 'MH-D-00000' + n,
      displayName: 'Synthetic Clinician ' + n,
      professionalTitle: 'Synthetic Doctor',
      licenseNumber: 'SYNTHETIC-LIC-' + n,
      primarySpecialtyId: specialty._id,
      published: true,
      verificationStatus: 'VERIFIED',
      operationalStatus: 'ACTIVE',
      publicationSpecialtyVersions: [
        { specialtyId: specialty._id, version: 0 },
      ],
      directoryRef: randomUUID(),
    });
    assert(profile);
    await DoctorService.create({
      doctorId: profile._id,
      serviceId: service._id,
      assignedBy: adminAccount._id,
      status: 'ACTIVE',
    });
    await createSchedule(adminContext, raw(profile), {
      revision: 0,
      from: first,
      days: Object.fromEntries(
        weekdays.map((name) => [
          name,
          { work: [{ start: 480, end: 1080 }], breaks: [] },
        ]),
      ),
    });
    return { account, profile, agent, authenticator, username };
  }
  const firstDoctor = await clinician(1);
  const secondDoctor = await clinician(2);
  const hash = await hashPassword(password);
  async function patient(n) {
    const account = await User.create({
      role: 'PATIENT',
      status: 'ACTIVE',
      firstName: 'Synthetic',
      lastName: 'Patient',
      passwordHash: hash,
      mobileNumber: '+63984536' + String(n).padStart(4, '0'),
      mobileVerifiedAt: new Date(now),
      mobileVerificationProvider: 'simulation',
      activatedAt: new Date(now),
    });
    const profile = await PatientProfile.create({
      firstName: 'Patient ' + n,
      lastName: 'Fixture',
      patientId: 'MH-00000' + n,
      accountId: account._id,
      dateOfBirth: '1992-04-01',
    });
    return { account, profile };
  }
  const person = await patient(1);
  const isolated = await patient(2);
  const carer = await patient(3);
  const dependent = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Dependent',
    patientId: 'MH-000004',
    dateOfBirth: '2023-01-02',
  });
  await GuardianRelationship.create({
    guardianAccountId: carer.account._id,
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
  const domain = appointmentServices(env, { clock });
  async function make(
    owner,
    target,
    minute,
    doctor,
    preferred,
    fixtureDate = day,
  ) {
    const submitted = await domain.submit(context(owner.account), {
      patientId: raw(target),
      serviceId: raw(service),
      requested: { date: fixtureDate, startMinute: minute },
      key: randomUUID(),
      ...(preferred && { preferredDoctorId: raw(preferred.profile) }),
    });
    if (doctor)
      await domain.decideAdmin(
        adminContext,
        submitted.appointmentId,
        'approve',
        input(0, { doctorId: raw(doctor.profile), notes: privateNote }),
      );
    return submitted;
  }
  const primary = await make(person, person.profile, 480, firstDoctor);
  const noShow = await make(isolated, isolated.profile, 510, firstDoctor);
  const guarded = await make(carer, dependent, 540, firstDoctor);
  const noClinical = await make(isolated, isolated.profile, 570, firstDoctor);
  const review = await make(person, person.profile, 600, firstDoctor);
  const outsider = await make(isolated, isolated.profile, 630, secondDoctor);
  const pending = await make(
    isolated,
    isolated.profile,
    660,
    undefined,
    firstDoctor,
  );
  const find = (row) =>
    Appointment.findOne({ appointmentId: row.appointmentId }).lean();
  const linked = (row) => ({
    kind: 'ENCOUNTER',
    'payload.encounter.appointmentId': row._id,
  });
  const dayLink = staffPath + '/calendar?view=daily&date=' + day;
  const read = (agent, row, suffix = '') =>
    get(agent, staffPath + '/' + row.appointmentId + suffix);
  const decide = (agent, row, action, body) =>
    send(agent, staffPath + '/' + row.appointmentId + '/' + action, body);
  const draft = (agent, id, version, clinical = { concern: clinicalMarker }) =>
    send(
      agent,
      consultPath + '/' + id + '/draft',
      { version, clinical },
      'patch',
    );
  const grant = (target, doctor = firstDoctor) =>
    CareGrant.create({
      patientProfileId: target._id,
      doctorId: doctor.profile._id,
      source: 'EXPLICIT',
      scopes: ['READ_CLINICAL', 'WRITE_CLINICAL'],
      grantedBy: adminAccount._id,
      effectiveAt: new Date(Date.now() - 60_000),
      grantReason: 'CARE_ASSIGNMENT',
    });
  const care = await grant(person.profile);
  await grant(dependent);

  async function staffLogin(doctor, targetMinute) {
    if (targetMinute !== undefined) now = instant(day, targetMinute);
    const agent = request.agent(createApp({ auth }));
    result(
      await send(agent, '/login', { identifier: doctor.username, password }),
    );
    await get(agent, staffPath).expect(401);
    result(
      await send(agent, '/mfa/verify', {
        code: doctor.authenticator.generate({ timestamp: now }),
      }),
    );
    return agent;
  }
  async function patientLogin(who) {
    const agent = request.agent(app);
    result(
      await send(agent, '/login', {
        identifier: who.account.mobileNumber,
        password,
      }),
    );
    return agent;
  }

  if (browserEnabled) {
    await installSyntheticDoctorAppointmentIndexes(db);
    const flagged = await make(person, person.profile, 690, firstDoctor);
    now = instant(day, 481);
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(
        browser,
        firstDoctor.username,
        password,
        firstDoctor.authenticator.generate({ timestamp: now }),
        'doctor',
        { timezoneId: 'America/Los_Angeles' },
      );
      const link = (name) => page.getByRole('link', { name, exact: true });
      const button = (name) => page.getByRole('button', { name, exact: true });
      await page
        .getByRole('heading', { name: 'Assigned appointment overview' })
        .waitFor();
      assert.equal(await page.locator('nav a[aria-current="page"]').count(), 1);
      await page
        .getByText('Today’s assigned appointments', { exact: true })
        .waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-overview');
      await inspectRoutes(
        page,
        '/doctor',
        [
          'dashboard',
          'appointments',
          'appointments/daily',
          'appointments/weekly',
          'appointments/unfinished',
          ['detail', staffPath + '/' + primary.appointmentId],
          ['unassigned', staffPath + '/' + outsider.appointmentId],
        ],
        { agendaDate: day },
      );
      await page
        .getByRole('navigation', { name: 'Staff navigation' })
        .getByRole('link', { name: 'Appointments', exact: true })
        .click();
      await page.locator('select[name="status"]').selectOption('CONFIRMED');
      await page
        .getByLabel('Appointment reference, Patient name or ID')
        .fill(primary.appointmentId);
      const controlStyles = await page
        .locator('input:not([type="hidden"]), select, textarea')
        .evaluateAll((controls) =>
          controls.map((control) => {
            const style = globalThis.getComputedStyle(control);
            const wrapper = control.closest('.mh-input-wrap, .language');
            const wrapperStyle = wrapper
              ? globalThis.getComputedStyle(wrapper)
              : null;
            return {
              borderWidth: parseFloat(style.borderTopWidth),
              borderStyle: style.borderTopStyle,
              background: style.backgroundColor,
              wrapperBorderWidth: wrapperStyle
                ? parseFloat(wrapperStyle.borderTopWidth)
                : 0,
              wrapperBackground: wrapperStyle?.backgroundColor,
              height: control.getBoundingClientRect().height,
            };
          }),
        );
      assert(controlStyles.length > 0);
      for (const style of controlStyles) {
        assert(style.borderWidth >= 1);
        assert.notEqual(style.borderStyle, 'none');
        assert(
          style.background !== 'rgba(0, 0, 0, 0)' ||
            (style.wrapperBorderWidth >= 1 &&
              style.wrapperBackground !== 'rgba(0, 0, 0, 0)'),
          JSON.stringify(controlStyles),
        );
        assert(style.height >= 40);
      }
      await button('Apply filters').click();
      await page.getByText('1 matching appointment', { exact: true }).waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-directory');
      await page.goto(browserOrigin + staffPath + '/' + pending.appointmentId);
      await page
        .getByText('This assigned appointment is unavailable.', { exact: true })
        .waitFor();
      await link('Daily schedule').click();
      await page.getByLabel('Manila date').fill(day);
      await link(primary.appointmentId).waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-daily');
      await link(primary.appointmentId).click();
      await page
        .getByRole('heading', { name: primary.appointmentId })
        .waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-detail');
      assert.equal(await button('Complete appointment').count(), 0);
      const start = button('Start consultation');
      await start.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(
        (element) => element === globalThis.document.activeElement,
        await start.elementHandle(),
      );
      await start.click();
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await dialog.getByRole('button', { name: 'Start consultation' }).click();
      await page
        .getByText(
          'Finalize the linked consultation before completing this appointment.',
          { exact: true },
        )
        .waitFor();
      await link('Open consultation workspace').click();
      await link('Resume draft').click();
      await page
        .getByLabel('Chief complaint or reported concern')
        .fill(clinicalMarker);
      await button('Save draft').click();
      await page.getByText('Changes saved.', { exact: true }).waitFor();
      await link('Return to linked appointment').click();
      await link('Open consultation workspace').click();
      await link('Resume draft').click();
      assert.equal(
        await page
          .getByLabel('Chief complaint or reported concern')
          .inputValue(),
        clinicalMarker,
      );
      await button('Review consultation').click();
      await page
        .getByLabel(
          'I reviewed the patient, documentation, and referenced observations.',
        )
        .check();
      await button('Finalize consultation').click();
      await link('Return to linked appointment').click();
      await button('Complete appointment').click();
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await page.route(
        '**/api/auth/doctor/appointments/*/complete',
        async (route) => {
          const committed = await route.fetch();
          assert.equal(committed.status(), 200);
          await route.abort('failed');
        },
        { times: 1 },
      );
      await dialog
        .getByRole('button', { name: 'Complete appointment' })
        .click();
      await dialog
        .getByText('The result is unknown.', { exact: false })
        .waitFor();
      await dialog
        .getByRole('button', { name: 'Try again', exact: true })
        .click();
      await page.getByText('Appointment completed', { exact: true }).waitFor();
      assert.equal((await find(primary)).status, 'COMPLETED');
      assert.deepEqual(
        (
          await AppointmentNotificationEvent.find({
            appointmentReference: primary.appointmentId,
          }).lean()
        ).map((item) => item.type),
        ['APPOINTMENT_CONFIRMED'],
      );
      assert(
        (await AppointmentReminder.countDocuments({
          appointmentReference: primary.appointmentId,
        })) > 0,
      );
      assert.equal(await PatientSummary.countDocuments(), 0);
      const patientPage = await login(
        browser,
        person.account.mobileNumber,
        password,
        undefined,
        'patient',
      );
      await patientPage.goto(
        browserOrigin + patientPath + '/' + primary.appointmentId,
      );
      await patientPage
        .getByText('Completed', { exact: true })
        .first()
        .waitFor();
      assert.equal(
        await patientPage.getByText(clinicalMarker, { exact: true }).count(),
        0,
      );
      await patientPage.close();
      await link('Weekly calendar').click();
      await button('Next').click();
      await button('Today').click();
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
      await page.locator('.language select').selectOption('fil');
      await page
        .getByRole('heading', { name: 'Lingguhang kalendaryo' })
        .waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-weekly-fil');
      await page.locator('.language select').selectOption('en');
      await link('Unfinished consultations').click();
      await page
        .getByRole('heading', { name: 'Unfinished consultations' })
        .waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-unfinished');
      await page.locator('.language select').selectOption('fil');
      await page
        .getByRole('heading', {
          name: 'Mga hindi pa natatapos na konsultasyon',
        })
        .waitFor();
      await captureAppointmentUi(page, 'doctor-appointments-unfinished-fil');
      await page.goto(browserOrigin + staffPath + '/' + outsider.appointmentId);
      await page
        .getByText('Hindi makuha ang nakatalagang appointment na ito.', {
          exact: true,
        })
        .waitFor();
      process.stdout.write(
        'Doctor appointment Chromium dashboard, schedule, linked draft, finalization, completion, keyboard, responsive layout and role scope passed.\n',
      );
    });
    now = instant(day, 571);
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(
        browser,
        firstDoctor.username,
        password,
        firstDoctor.authenticator.generate({ timestamp: now }),
        'doctor',
      );
      await page.goto(browserOrigin + staffPath + '/' + noShow.appointmentId);
      await page
        .getByRole('button', { name: 'Record no-show', exact: true })
        .click();
      const dialog = page.getByRole('dialog');
      await dialog
        .getByLabel('Reason for recording no-show')
        .fill('Synthetic Patient did not arrive');
      await dialog.getByLabel('I confirm this appointment decision.').check();
      await dialog
        .getByRole('button', { name: 'Record no-show', exact: true })
        .click();
      await page.getByText('No-show recorded', { exact: true }).waitFor();
      assert.equal((await find(noShow)).status, 'NO_SHOW');
      await page.goto(
        browserOrigin + staffPath + '/' + noClinical.appointmentId,
      );
      await page
        .getByText(
          'Clinical documentation requires separate care authorization.',
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Start consultation' }).count(),
        0,
      );
      process.stdout.write(
        'Doctor appointment Chromium explicit no-show and independent clinical access passed.\n',
      );
    });
    now = instant(day, 691);
    await DoctorProfile.updateOne(
      { _id: firstDoctor.profile._id },
      { $inc: { scheduleRevision: 1 } },
    );
    await withRecordBrowser(auth, async (browser) => {
      const page = await login(
        browser,
        firstDoctor.username,
        password,
        firstDoctor.authenticator.generate({ timestamp: now }),
        'doctor',
      );
      await page.goto(browserOrigin + staffPath + '/' + flagged.appointmentId);
      await page
        .getByText('Administrator review is required.', { exact: false })
        .waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Start consultation' }).count(),
        0,
      );

      const ward = await login(
        browser,
        carer.account.mobileNumber,
        password,
        undefined,
        'patient',
      );
      await ward.goto(browserOrigin + '/patient/child-appointments');
      await ward
        .getByRole('combobox', { name: 'Choose a child' })
        .selectOption(raw(dependent));
      await ward
        .getByRole('link', { name: new RegExp(guarded.appointmentId) })
        .click();
      await ward.getByText('Synthetic Clinician 1', { exact: true }).waitFor();
      await GuardianRelationship.updateOne(
        { dependentPatientProfileId: dependent._id },
        { $set: { status: 'REVOKED' } },
      );
      await ward.evaluate(() => globalThis.dispatchEvent(new Event('focus')));
      await ward
        .getByRole('alert')
        .filter({ hasText: 'This child is no longer available' })
        .waitFor();
      await ward.close();

      await page.goto(browserOrigin + staffPath + '/' + review.appointmentId);
      await page.getByRole('heading', { name: review.appointmentId }).waitFor();
      let release;
      let fetched;
      let delivered;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const captured = new Promise((resolve) => {
        fetched = resolve;
      });
      const finished = new Promise((resolve) => {
        delivered = resolve;
      });
      await page.route(
        '**/api/auth/doctor/appointments/' + review.appointmentId,
        async (route) => {
          const response = await route.fetch();
          fetched();
          try {
            await pending;
            await route.fulfill({ response }).catch(() => {});
          } finally {
            delivered();
          }
        },
        { times: 1 },
      );
      await page
        .getByRole('button', { name: 'Refresh appointment data' })
        .click();
      await captured;
      try {
        await domain.decideAdmin(
          adminContext,
          review.appointmentId,
          'reschedule',
          input(1, {
            doctorId: raw(secondDoctor.profile),
            scheduled: { date: day, startMinute: 750 },
            reason: 'STAFFING_CHANGE',
          }),
        );
        await page
          .getByRole('link', {
            name: 'Assigned appointment directory',
            exact: true,
          })
          .click();
      } finally {
        release();
      }
      await finished;
      await page
        .getByRole('heading', { name: 'Assigned appointment directory' })
        .waitFor();
      assert.equal(
        await page
          .getByRole('link', { name: review.appointmentId, exact: true })
          .count(),
        0,
      );
      await page.goto(browserOrigin + staffPath + '/' + review.appointmentId);
      await page
        .getByText('This assigned appointment is unavailable.', { exact: true })
        .waitFor();
      process.stdout.write(
        'Doctor appointment Chromium review blocking, Guardian revocation and delayed reassignment access passed.\n',
      );
    });
  } else {
    now += 31_000;
    let doctor = await staffLogin(firstDoctor);
    let otherDoctorSession = await staffLogin(secondDoctor);
    await get(admin, staffPath).expect(403);
    await get(doctor, staffPath).expect(503);
    await get(doctor, staffPath + '/options').expect(503);
    await Appointment.collection.createIndex(
      { doctorId: 1, 'scheduled.start': -1, _id: -1 },
      { sparse: true },
    );
    await get(doctor, staffPath).expect(503);
    await Appointment.collection.dropIndex(
      'doctorId_1_scheduled.start_-1__id_-1',
    );
    await installSyntheticDoctorAppointmentIndexes(db);
    assert.deepEqual(
      result(await get(doctor, staffPath + '/options')).services,
      [{ id: raw(service), name: service.name }],
    );
    await get(doctor, staffPath + '?search[$gt]=test').expect(400);
    await get(doctor, staffPath + '?status=PENDING_APPROVAL').expect(400);
    await get(doctor, staffPath + '?page=51').expect(400);
    // Unassigned and out-of-scope appointment details intentionally return 404.
    await read(doctor, outsider).expect(404);
    await read(doctor, pending).expect(404);
    await read(otherDoctorSession, primary, '/history').expect(404);
    assert.deepEqual(
      result(await get(doctor, dayLink)).rows.map(
        ({ appointmentId }) => appointmentId,
      ),
      [primary, noShow, guarded, noClinical, review].map(
        ({ appointmentId }) => appointmentId,
      ),
    );
    assert.equal(
      result(
        await get(
          doctor,
          staffPath + '?search=' + encodeURIComponent('Patient 1'),
        ),
      ).total,
      2,
    );
    assert.equal(
      result(await get(doctor, staffPath + '?search=MH-000001')).total,
      2,
    );
    assert.equal(
      result(await get(doctor, staffPath + '?search=' + primary.appointmentId))
        .total,
      1,
    );
    assert.doesNotMatch(
      (await read(doctor, primary)).text,
      new RegExp(privateNote),
    );
    assert.equal(await ClinicalRecord.countDocuments(), 0);
    result(
      await decide(doctor, primary, 'start', input(1)),
      409,
      'APPOINTMENT_OUTSIDE_INTERVAL',
    );
    result(
      await decide(
        doctor,
        noShow,
        'no-show',
        input(1, { reason: 'Synthetic reason' }),
      ),
      409,
      'APPOINTMENT_OUTSIDE_INTERVAL',
    );

    doctor = await staffLogin(firstDoctor, 481);
    otherDoctorSession = await staffLogin(secondDoctor);
    assert.deepEqual(result(await get(doctor, staffPath + '/stats')), {
      date: day,
      today: 5,
      confirmed: 5,
      inProgress: 0,
      completed: 0,
      review: 0,
      unfinished: 0,
    });
    const clinicalIndex = 'payload.encounter.appointmentId_1';
    await ClinicalRecord.collection.dropIndex(clinicalIndex);
    await ClinicalRecord.collection.createIndex({
      'payload.encounter.appointmentId': 1,
    });
    result(
      await decide(doctor, primary, 'start', input(1)),
      503,
      'APPOINTMENT_INDEXES_REQUIRED',
    );
    assert.equal((await find(primary)).status, 'CONFIRMED');
    await ClinicalRecord.collection.dropIndex(clinicalIndex);
    await installSyntheticDoctorAppointmentIndexes(db);
    await decide(doctor, outsider, 'start', input(1)).then((response) =>
      result(response, 404),
    );
    await decide(
      doctor,
      primary,
      'start',
      input(1, { doctorId: raw(secondDoctor.profile) }),
    ).then((response) => result(response, 400));
    await read(doctor, primary, '/consultation').expect(404);
    const before = await find(primary);
    const originalAudit = AuditLog.create;
    for (const target of ['PATIENT_CLINICAL_CREATED', 'APPOINTMENT_STARTED']) {
      AuditLog.create = async function (events, ...rest) {
        if ((Array.isArray(events) ? events[0] : events).eventType === target)
          throw Error('Synthetic transactional boundary failure');
        return originalAudit.call(this, events, ...rest);
      };
      try {
        result(
          await decide(doctor, primary, 'start', input(1)),
          503,
          'APPOINTMENTS_UNAVAILABLE',
        );
        assert.equal(await ClinicalRecord.countDocuments(linked(before)), 0);
        assert.equal((await find(primary)).status, 'CONFIRMED');
      } finally {
        AuditLog.create = originalAudit;
      }
    }
    const start = input(1);
    const concurrent = await Promise.all([
      decide(doctor, primary, 'start', start),
      decide(doctor, primary, 'start', start),
    ]);
    const started = concurrent.map((response) => result(response));
    assert.deepEqual(started.map((receipt) => receipt.replayed).sort(), [
      false,
      true,
    ]);
    assert.equal(started[0].consultationId, started[1].consultationId);
    const id = started[0].consultationId;
    assert.equal(await ClinicalRecord.countDocuments(linked(before)), 1);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: before._id,
        eventType: 'APPOINTMENT_STARTED',
      }),
      1,
    );
    result(
      await decide(doctor, primary, 'start', input(1)),
      409,
      'APPOINTMENT_STALE',
    );
    result(
      await decide(doctor, primary, 'start', { ...start, version: 2 }),
      409,
      'APPOINTMENT_IDEMPOTENCY_CONFLICT',
    );
    result(
      await decide(doctor, primary, 'complete', input(2)),
      409,
      'APPOINTMENT_CONSULTATION_NOT_FINALIZED',
    );
    assert.equal(result(await read(doctor, primary, '/consultation')).id, id);
    await get(otherDoctorSession, consultPath + '/' + id).expect(404);
    await draft(doctor, id, 0, { appointmentId: before._id }).then((response) =>
      result(response, 400),
    );
    await draft(doctor, id, 0, {
      encounteredAt: new Date(0).toISOString(),
      concern: clinicalMarker,
    }).then((response) => result(response, 400));
    const clinical = await ClinicalRecord.findById(id).lean();
    assert.equal(+clinical.payload.encounter.encounteredAt, now);
    assert.equal(+(await find(primary)).startedAt, now);
    await send(doctor, consultPath + '/' + id + '/abandon', {
      confirmed: true,
      version: 0,
      reason: 'Synthetic',
    }).then((response) => result(response, 409));
    await send(doctor, consultPath + '/' + id + '/finalize', {
      confirmed: true,
      version: 0,
    }).then((response) => result(response, 400));
    result(await draft(doctor, id, 0));
    AuditLog.create = async function (events, ...rest) {
      if (
        (Array.isArray(events) ? events[0] : events).eventType ===
        'PATIENT_CLINICAL_FINALIZED'
      )
        throw Error('Synthetic clinical finalization audit failure');
      return originalAudit.call(this, events, ...rest);
    };
    try {
      result(
        await send(doctor, consultPath + '/' + id + '/finalize', {
          version: 1,
          confirmed: true,
        }),
        500,
      );
      assert.equal((await ClinicalRecord.findById(id)).status, 'DRAFT');
      assert.equal((await find(primary)).status, 'IN_PROGRESS');
    } finally {
      AuditLog.create = originalAudit;
    }
    result(
      await decide(
        doctor,
        primary,
        'no-show',
        input(2, { reason: 'Synthetic' }),
      ),
      409,
      'INVALID_APPOINTMENT_TRANSITION',
    );
    const finalize = await Promise.all([
      send(doctor, consultPath + '/' + id + '/finalize', {
        version: 1,
        confirmed: true,
      }),
      draft(doctor, id, 1),
    ]);
    assert.deepEqual(finalize.map(({ status }) => status).sort(), [200, 409]);
    if (finalize[0].status === 409)
      result(
        await send(doctor, consultPath + '/' + id + '/finalize', {
          version: 2,
          confirmed: true,
        }),
      );
    assert.equal((await ClinicalRecord.findById(id)).status, 'FINALIZED');
    assert.equal(await PatientSummary.countDocuments(), 0);

    await DoctorProfile.updateOne(
      { _id: firstDoctor.profile._id },
      { $inc: { scheduleRevision: 1 } },
    );
    assert.equal(result(await read(doctor, primary)).reviewRequired, true);
    assert(result(await get(doctor, staffPath + '/stats')).review > 0);
    AuditLog.create = async function (events, ...rest) {
      if (
        (Array.isArray(events) ? events[0] : events).eventType ===
        'APPOINTMENT_COMPLETED'
      )
        throw Error('Synthetic completion audit failure');
      return originalAudit.call(this, events, ...rest);
    };
    try {
      result(
        await decide(doctor, primary, 'complete', input(2)),
        503,
        'APPOINTMENTS_UNAVAILABLE',
      );
      assert.equal((await find(primary)).status, 'IN_PROGRESS');
      assert.equal((await ClinicalRecord.findById(id)).status, 'FINALIZED');
    } finally {
      AuditLog.create = originalAudit;
    }
    const completion = input(2);
    const completed = (
      await Promise.all([
        decide(doctor, primary, 'complete', completion),
        decide(doctor, primary, 'complete', completion),
      ])
    ).map((response) => result(response));
    assert.deepEqual(completed.map(({ replayed }) => replayed).sort(), [
      false,
      true,
    ]);
    const terminal = await find(primary);
    assert.equal(terminal.status, 'COMPLETED');
    assert.equal(+terminal.completedAt, now);
    assert.deepEqual(terminal.scheduled, before.scheduled);
    assert.equal(terminal.review.reason, 'SOURCE_CHANGED');
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: before._id,
        eventType: 'APPOINTMENT_COMPLETED',
      }),
      1,
    );
    const amend = result(
      await send(doctor, consultPath + '/' + id + '/amendments', {
        version: 0,
        confirmed: true,
        reason: 'Synthetic correction',
        clinical: { concern: 'Synthetic correction' },
      }),
    );
    assert.equal(amend.version, 1);
    assert.equal(
      String(
        (await ClinicalRecord.findById(id)).payload.encounter.appointmentId,
      ),
      raw(before),
    );
    const doctorHistory = await read(doctor, primary, '/history').expect(200);
    assert.doesNotMatch(
      doctorHistory.text,
      new RegExp(clinicalMarker + '|' + privateNote + '|' + id),
    );
    assert(
      doctorHistory.body.data.rows.some(
        ({ eventType }) => eventType === 'APPOINTMENT_COMPLETED',
      ),
    );

    const personSession = await patientLogin(person);
    const tracking = await get(
      personSession,
      patientPath + '/' + primary.appointmentId,
    )
      .query({ patientId: raw(person.profile) })
      .expect(200);
    assert.equal(tracking.body.data.status, 'COMPLETED');
    assert.doesNotMatch(
      tracking.text,
      new RegExp(clinicalMarker + '|' + privateNote + '|' + id),
    );
    await get(personSession, staffPath).expect(403);
    const guardianSession = await patientLogin(carer);
    await get(guardianSession, patientPath + '/' + guarded.appointmentId)
      .query({ patientId: raw(dependent) })
      .expect(200);
    await GuardianRelationship.updateOne(
      { dependentPatientProfileId: dependent._id },
      { $set: { status: 'REVOKED' } },
    );
    await get(guardianSession, patientPath + '/' + guarded.appointmentId)
      .query({ patientId: raw(dependent) })
      .expect(404);

    await CareGrant.updateOne(
      { _id: care._id },
      { $set: { revokedAt: new Date() } },
    );
    await read(doctor, primary, '/consultation').expect(404);
    await get(doctor, consultPath + '/' + id).expect(404);
    result(
      await decide(doctor, primary, 'complete', completion),
      403,
      'APPOINTMENT_CLINICAL_ACCESS_REQUIRED',
    );
    assert.equal((await find(primary)).status, 'COMPLETED');

    doctor = await staffLogin(firstDoctor, 571);
    const notice = input(1, { reason: 'Synthetic no-show' });
    const marks = (
      await Promise.all([
        decide(doctor, noShow, 'no-show', notice),
        decide(doctor, noShow, 'no-show', notice),
      ])
    ).map((response) => result(response));
    assert.deepEqual(marks.map(({ replayed }) => replayed).sort(), [
      false,
      true,
    ]);
    assert.equal((await find(noShow)).status, 'NO_SHOW');
    assert.equal(
      await ClinicalRecord.countDocuments(linked(await find(noShow))),
      0,
    );
    await domain.decideAdmin(
      adminContext,
      noClinical.appointmentId,
      'resolve',
      input(1, { reason: 'SCHEDULE_CHANGE' }),
    );
    result(
      await decide(doctor, noClinical, 'start', input(2)),
      403,
      'APPOINTMENT_CLINICAL_ACCESS_REQUIRED',
    );
    assert.equal(
      await ClinicalRecord.countDocuments(linked(await find(noClinical))),
      0,
    );

    doctor = await staffLogin(firstDoctor, 601);
    result(
      await decide(doctor, review, 'start', input(1)),
      409,
      'APPOINTMENT_REVIEW_REQUIRED',
    );
    const adminAgain = request.agent(createApp({ auth }));
    result(
      await send(adminAgain, '/login', { identifier: username, password }),
    );
    result(
      await send(adminAgain, '/mfa/verify', {
        code: adminAuthenticator.generate({ timestamp: now }),
      }),
    );
    await get(adminAgain, '/admin/appointments').expect(200);

    const later = shiftDay(day, 1);
    const future = (minute) =>
      make(person, person.profile, minute, firstDoctor, undefined, later);
    const revokeRace = await future(480);
    const suspendRace = await future(510);
    const scheduleRace = await future(540);
    const reassignRace = await future(570);
    const cancelRace = await future(600);
    const replaceRace = await future(630);
    const mixedRace = await future(660);
    const recovered = await future(690);
    const inconsistent = await future(720);
    const standingGrant = await grant(person.profile);

    async function interfere(model, id, update, work) {
      const collection = model.collection;
      const original = collection.findOneAndUpdate;
      let fired = false;
      collection.findOneAndUpdate = async function (filter, mutation, options) {
        if (
          !fired &&
          String(filter._id) === String(id) &&
          mutation.$inc?.appointmentFence
        ) {
          fired = true;
          await collection.updateOne({ _id: id }, update);
        }
        return original.call(this, filter, mutation, options);
      };
      try {
        await work();
        assert(fired);
      } finally {
        collection.findOneAndUpdate = original;
      }
    }
    const moveTo = async (minute) => {
      now = instant(later, minute);
      return staffLogin(firstDoctor);
    };
    doctor = await moveTo(481);
    const oldGrantFence = CareGrant.collection.findOneAndUpdate;
    let grantRevoked = false;
    CareGrant.collection.findOneAndUpdate = async function (
      filter,
      mutation,
      options,
    ) {
      if (
        !grantRevoked &&
        String(filter.doctorId) === raw(firstDoctor.profile) &&
        mutation.$inc?.__v
      ) {
        grantRevoked = true;
        await CareGrant.collection.updateOne(
          { _id: standingGrant._id },
          { $set: { revokedAt: new Date() } },
        );
      }
      return oldGrantFence.call(this, filter, mutation, options);
    };
    try {
      result(
        await decide(doctor, revokeRace, 'start', input(1)),
        403,
        'APPOINTMENT_CLINICAL_ACCESS_REQUIRED',
      );
      assert(grantRevoked);
      assert.equal((await find(revokeRace)).status, 'CONFIRMED');
      assert.equal(
        await ClinicalRecord.countDocuments(linked(await find(revokeRace))),
        0,
      );
    } finally {
      CareGrant.collection.findOneAndUpdate = oldGrantFence;
      await CareGrant.collection.updateOne(
        { _id: standingGrant._id },
        { $unset: { revokedAt: 1 } },
      );
    }

    doctor = await moveTo(511);
    await interfere(
      User,
      firstDoctor.account._id,
      { $set: { status: 'SUSPENDED' } },
      async () => {
        result(
          await decide(doctor, suspendRace, 'start', input(1)),
          403,
          'APPOINTMENT_DENIED',
        );
        assert.equal(
          await ClinicalRecord.countDocuments(linked(await find(suspendRace))),
          0,
        );
      },
    );
    await User.collection.updateOne(
      { _id: firstDoctor.account._id },
      { $set: { status: 'ACTIVE' } },
    );

    doctor = await moveTo(541);
    await interfere(
      DoctorProfile,
      firstDoctor.profile._id,
      { $inc: { scheduleRevision: 1 } },
      async () => {
        result(
          await decide(doctor, scheduleRace, 'start', input(1)),
          409,
          'APPOINTMENT_REVIEW_REQUIRED',
        );
        assert.equal((await find(scheduleRace)).status, 'CONFIRMED');
      },
    );
    for (const row of [
      reassignRace,
      cancelRace,
      replaceRace,
      mixedRace,
      recovered,
      inconsistent,
    ]) {
      await domain.decideAdmin(
        adminContext,
        row.appointmentId,
        'resolve',
        input(1, { reason: 'SCHEDULE_CHANGE' }),
      );
    }

    doctor = await moveTo(571);
    const contenders = await Promise.allSettled([
      decide(doctor, reassignRace, 'start', input(2)).then((response) =>
        result(response),
      ),
      domain.decideAdmin(
        adminContext,
        reassignRace.appointmentId,
        'reschedule',
        input(2, {
          doctorId: raw(secondDoctor.profile),
          scheduled: { date: later, startMinute: 780 },
          reason: 'STAFFING_CHANGE',
        }),
      ),
    ]);
    assert.equal(
      contenders.filter(({ status }) => status === 'fulfilled').length,
      1,
    );
    const reassigned = await find(reassignRace);
    if (reassigned.status === 'CONFIRMED') {
      assert.equal(String(reassigned.doctorId), raw(secondDoctor.profile));
      await read(doctor, reassignRace).expect(404);
      await read(doctor, reassignRace, '/history').expect(404);
      await read(doctor, reassignRace, '/consultation').expect(404);
      assert.equal(await ClinicalRecord.countDocuments(linked(reassigned)), 0);
    } else {
      assert.equal(await ClinicalRecord.countDocuments(linked(reassigned)), 1);
      assert.equal(String(reassigned.doctorId), raw(firstDoctor.profile));
    }

    doctor = await moveTo(600);
    const cancellation = await Promise.allSettled([
      decide(doctor, cancelRace, 'start', input(2)).then((response) =>
        result(response),
      ),
      domain.decideAdmin(
        adminContext,
        cancelRace.appointmentId,
        'cancel',
        input(2, { publicReason: 'PATIENT_REQUEST' }),
      ),
    ]);
    assert.deepEqual(
      cancellation.map(({ status }) => status),
      ['fulfilled', 'rejected'],
    );
    assert.equal((await find(cancelRace)).status, 'IN_PROGRESS');

    doctor = await moveTo(631);
    const replacements = await Promise.allSettled([
      decide(doctor, replaceRace, 'start', input(2)).then((response) =>
        result(response),
      ),
      domain.decideAdmin(
        adminContext,
        replaceRace.appointmentId,
        'reschedule',
        input(2, {
          doctorId: raw(firstDoctor.profile),
          scheduled: { date: later, startMinute: 810 },
          reason: 'SCHEDULE_CHANGE',
        }),
      ),
    ]);
    assert.equal(
      replacements.filter(({ status }) => status === 'fulfilled').length,
      1,
    );
    const replaced = await find(replaceRace);
    assert.equal(
      await ClinicalRecord.countDocuments(linked(replaced)),
      Number(replaced.status === 'IN_PROGRESS'),
    );
    assert.equal(replaced.__v, 3);

    doctor = await moveTo(690);
    const mixed = await Promise.all([
      decide(doctor, mixedRace, 'start', input(2)),
      decide(
        doctor,
        mixedRace,
        'no-show',
        input(2, { reason: 'Synthetic elapsed interval' }),
      ),
    ]);
    assert.deepEqual(
      mixed.map(({ status }) => status),
      [409, 200],
    );
    assert.equal((await find(mixedRace)).status, 'NO_SHOW');
    assert.equal(
      await ClinicalRecord.countDocuments(linked(await find(mixedRace))),
      0,
    );

    const authenticDraft = {
      patientProfileId: person.profile._id,
      doctorId: firstDoctor.profile._id,
      status: 'DRAFT',
      kind: 'ENCOUNTER',
      source: 'CLINICIAN',
    };
    const fixtureConsultation = await ClinicalRecord.create({
      ...authenticDraft,
      payload: {
        encounter: {
          encounterSource: 'APPOINTMENT',
          appointmentId: (await find(recovered))._id,
          encounteredAt: new Date(now),
        },
      },
    });
    assert.equal(
      result(await decide(doctor, recovered, 'start', input(2))).consultationId,
      raw(fixtureConsultation),
    );
    assert.equal(
      await ClinicalRecord.countDocuments(linked(await find(recovered))),
      1,
    );
    assert.equal((await find(recovered)).status, 'IN_PROGRESS');

    doctor = await moveTo(721);
    await ClinicalRecord.create({
      ...authenticDraft,
      patientProfileId: isolated.profile._id,
      payload: {
        encounter: {
          encounterSource: 'APPOINTMENT',
          appointmentId: (await find(inconsistent))._id,
          encounteredAt: new Date(now),
        },
      },
    });
    result(
      await decide(doctor, inconsistent, 'start', input(2)),
      409,
      'APPOINTMENT_CONSULTATION_CONFLICT',
    );
    assert.equal((await find(inconsistent)).status, 'CONFIRMED');

    const sample = await find(inconsistent);
    const { _id, ...base } = sample;
    void _id;
    await Appointment.insertMany(
      Array.from({ length: 64 }, (_, index) => ({
        ...base,
        appointmentId: 'MH-A-' + (300000 + index),
        key: randomUUID(),
        digest: 'a'.repeat(64),
      })),
    );
    const seen = new Map();
    const mongo = mongoose.connection.getClient();
    let mongoReads = 0;
    const monitor = ({ commandName }) => {
      if (
        ['find', 'aggregate', 'listCollections', 'listIndexes'].includes(
          commandName,
        )
      )
        mongoReads++;
    };
    mongo.on('commandStarted', monitor);
    try {
      for (const path of [
        '/stats',
        '',
        '?page=2&status=CONFIRMED',
        '/calendar?view=weekly&date=' + later,
        '/' + primary.appointmentId,
        '/' + primary.appointmentId + '/history',
      ]) {
        mongoReads = 0;
        const start = performance.now();
        const response = result(await get(doctor, staffPath + path));
        seen.set(path, [
          mongoReads,
          Math.round(performance.now() - start),
          response.rows?.length,
        ]);
        assert(mongoReads <= 35);
      }
    } finally {
      mongo.off('commandStarted', monitor);
    }
    assert.equal(seen.get('')[2], 20);
    assert.equal(seen.get('?page=2&status=CONFIRMED')[2], 20);
    process.stdout.write(
      'Doctor appointment read sample (' +
        (await Appointment.countDocuments()) +
        ' appointments) ' +
        JSON.stringify([...seen]) +
        '\n',
    );
    await ClinicalRecord.collection.insertMany([
      { kind: 'ENCOUNTER', payload: { encounter: { appointmentId: null } } },
      { kind: 'ENCOUNTER', payload: { encounter: { appointmentId: null } } },
      { kind: 'ENCOUNTER' },
      { kind: 'ENCOUNTER' },
    ]);
    await assert.rejects(
      ClinicalRecord.collection.insertOne({
        kind: 'ENCOUNTER',
        payload: { encounter: { appointmentId: before._id } },
      }),
      {
        code: 11000,
      },
    );
    process.stdout.write(
      'Doctor appointment MongoDB real-MFA access, bounded read scope, linking, lifecycle, readiness, failures, concurrency and tracking passed.\n',
    );
  }
  now += 31_000;
  const self = await registerJourneyPatient({ app, password, send, result });
  const guardian = await patient(8);
  const ward = await PatientProfile.create({
    firstName: 'Journey',
    lastName: 'Dependent',
    patientId: 'MH-900004',
    dateOfBirth: '2023-04-01',
  });
  await GuardianRelationship.create({
    guardianAccountId: guardian.account._id,
    dependentPatientProfileId: ward._id,
    relationshipType: 'mother',
    reviewMode: 'simulation',
    status: 'APPROVED',
    approvedScopes: [
      'ADMINISTRATIVE_PROFILE',
      'REQUEST_APPOINTMENT',
      'VIEW_APPOINTMENTS',
    ],
  });
  await grant(self.profile);
  await grant(ward);
  const administratorLogin = async () => {
    const agent = request.agent(createApp({ auth }));
    result(await send(agent, '/login', { identifier: username, password }));
    result(
      await send(agent, '/mfa/verify', {
        code: adminAuthenticator.generate({ timestamp: now }),
      }),
    );
    return agent;
  };
  const fixture = {
    auth,
    password,
    app,
    get,
    send,
    result,
    now: clock,
    setTime: (value) => {
      assert(value >= now);
      now = value;
    },
    administrator: adminAccount,
    administratorLogin,
    adminAuthenticator,
    staffLogin,
    patientLogin,
    doctor: firstDoctor,
    standard: service,
    journeys: [
      { owner: self, profile: self.profile, kind: 'PATIENT' },
      { owner: guardian, profile: ward, kind: 'GUARDIAN' },
    ],
  };
  if (browserEnabled) {
    await exerciseAppointmentJourneyBrowser(fixture);
    assert.equal(
      await AppointmentNotificationEvent.countDocuments({
        type: {
          $nin: [
            'APPOINTMENT_CONFIRMED',
            'APPOINTMENT_RESCHEDULED',
            'APPOINTMENT_REJECTED',
            'APPOINTMENT_CANCELLED',
          ],
        },
      }),
      0,
    );
    assert.equal(
      await AppointmentReminder.countDocuments({
        sourceType: {
          $nin: ['APPOINTMENT_CONFIRMED', 'APPOINTMENT_RESCHEDULED'],
        },
      }),
      0,
    );
  } else {
    await exerciseAppointmentJourneyHttp(fixture);
    await verifyAppointmentInventory(db);
  }
} finally {
  try {
    if (verifiedTestDatabase) await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
  }
}
