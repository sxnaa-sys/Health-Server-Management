import { hashPassword } from '../src/auth/password.js';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import supertest from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { createApp } from '../src/app.js';
import { createLoginRoutes } from '../src/auth/login.js';
import { parseEnv } from '../src/config/env.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';
import { AuditLog, User } from '../src/auth/models.js';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import {
  scheduleBrowser,
  scheduleSecurityBrowser,
} from './scheduling.browser.js';
import {
  installScheduleIndexes,
  scheduleReadiness,
} from '../src/scheduling/indexes.js';
import { ScheduleException, WeeklySchedule } from '../src/scheduling/models.js';
import { shiftDay, weekdays } from '../src/scheduling/rules.js';
import { manilaDate } from '../src/auth/policy.js';
import { PatientProfile } from '../src/auth/models.js';
import { authorizeDoctor } from '../src/patients/clinical.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = 'manito_scheduling_test_' + randomUUID().replaceAll('-', '');
const uri = `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`;
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  MONGODB_URI: uri,
  REGISTRATION_ENABLED: 'true',
  LOGIN_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  STAFF_MFA_ENABLED: 'true',
  STAFF_MFA_ACCOUNT_ATTEMPTS: '18',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  STAFF_MFA_ENCRYPTION_KEY: key(),
  STAFF_RECOVERY_KEY: key(),
  STAFF_INVITATION_KEY: key(),
  ...(browserEnabled && { CLIENT_URL: browserOrigin }),
});
const base = '/admin/schedules';
const password = 'Schedul8';
const marker = 'SYNTHETIC-LICENSE-TEST';
await mongoose.connect(uri, {
  dbName,
  autoCreate: false,
  autoIndex: false,
  serverSelectionTimeoutMS: 4000,
});
try {
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, dbName);
  await installAuthIndexes(db, { staff: true });
  await provisionFirstAdministrator({
    username: 'fixture.admin',
    password,
    confirmation: password,
  });
  let now = Date.now();
  const auth = {
    origin: env.CLIENT_URL,
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env, clock: () => now }),
  };
  let app = createApp({ auth });
  const admin = supertest.agent(app);
  const root = '/api/auth';
  const read = (path, agent = admin) => agent.get(root + path);
  const tokens = new WeakMap();
  async function write(path, body, agent = admin) {
    if (!tokens.has(agent))
      tokens.set(
        agent,
        (await read('/csrf', agent).expect(200)).body.data.csrfToken,
      );
    const response = await agent
      .post(root + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', tokens.get(agent))
      .send(body);
    if (
      [
        '/login',
        '/logout',
        '/mfa/verify',
        '/mfa/enrollment/confirm',
        '/staff/invitations/accept',
      ].includes(path)
    )
      tokens.delete(agent);
    return response;
  }
  const data = (response, status = 200) => {
    assert.equal(response.status, status, response.body.error?.code);
    return response.body.data;
  };
  const adminLogin = (agent = admin) =>
    write('/login', { identifier: 'fixture.admin', password }, agent);
  await supertest(app)
    .get(root + base)
    .expect(401);
  data(await adminLogin());
  await read(base).expect(401);
  const setup = data(await write('/mfa/enrollment/start', {}));
  const adminTotp = new TOTP({ secret: Secret.fromBase32(setup.secret) });
  data(
    await write('/mfa/enrollment/confirm', {
      code: adminTotp.generate({ timestamp: now }),
    }),
  );
  const adminAccount = await User.findOne({ role: 'ADMIN' });
  await User.updateOne(
    { _id: adminAccount._id },
    { $set: { status: 'SUSPENDED' } },
  );
  await read(base).expect(401);
  await User.updateOne(
    { _id: adminAccount._id },
    { $set: { status: 'ACTIVE' } },
  );

  async function invite(
    username,
    firstName,
    lastName,
    invitationAdmin = admin,
  ) {
    const issued = data(
      await write(
        '/staff/invitations',
        { username, firstName, lastName },
        invitationAdmin,
      ),
    );
    const token = new URLSearchParams(new URL(issued.link).hash.slice(1)).get(
      'invite',
    );
    const agent = supertest.agent(app);
    data(await write('/staff/invitations/accept', { token, password }, agent));
    const enrollment = data(await write('/mfa/enrollment/start', {}, agent));
    const totp = new TOTP({ secret: Secret.fromBase32(enrollment.secret) });
    data(
      await write(
        '/mfa/enrollment/confirm',
        { code: totp.generate({ timestamp: now }) },
        agent,
      ),
    );
    data(await write('/login', { identifier: username, password }, agent));
    now += 30_000;
    const signed = data(
      await write(
        '/mfa/verify',
        { code: totp.generate({ timestamp: now }) },
        agent,
      ),
    );
    return { agent, id: signed.user.id, totp, username };
  }
  const patient = supertest.agent(app);
  await User.collection.insertOne({
    role: 'PATIENT',
    status: 'ACTIVE',
    firstName: 'Synthetic',
    lastName: 'Patient',
    mobileNumber: '+639171115252',
    passwordHash: await hashPassword(password),
    mobileVerifiedAt: new Date(),
    activatedAt: new Date(),
    mobileVerificationProvider: 'simulation',
    securityVersion: 0,
  });
  data(
    await write('/login', { identifier: '+639171115252', password }, patient),
  );
  await read(base, patient).expect(403);
  const physician = await invite('fixture.schedule', 'Synthetic', 'Schedule');
  await read(base, physician.agent).expect(403);
  await read(base + '/daily?date=2028-02-29', patient).expect(403);
  const specialtyResponse = await write('/admin/specialties', {
    code: 'FIXTURE_SCHEDULE',
    name: 'Synthetic specialty',
  });
  assert.equal(specialtyResponse.status, 503);
  await installCatalogIndexes(db);
  data(
    await write('/admin/specialties', {
      code: 'FIXTURE_SCHEDULE',
      name: 'Synthetic specialty',
      status: 'ACTIVE',
    }),
  );
  const specialty = data(await read('/admin/specialties')).rows[0];
  const profilePath = '/admin/doctors/' + physician.id;
  const profileInput = {
    displayName: 'Synthetic Schedule',
    professionalTitle: 'Synthetic physician',
    primarySpecialtyId: specialty._id,
    licenseNumber: marker,
  };
  data(
    await write(profilePath + '/profile', {
      version: null,
      details: profileInput,
    }),
  );
  const profile = async () => data(await read(profilePath)).profile;
  const doctorId = (await profile())._id;
  const path = base + '/' + doctorId;
  const today = manilaDate(new Date(now));
  const tomorrow = shiftDay(today, 1);
  const later = shiftDay(today, 7);
  const end = shiftDay(today, 12);
  const calendar = async (from = tomorrow, until = from, service) =>
    data(
      await read(
        path +
          '/calendar?' +
          new URLSearchParams({ from, until, ...(service && { service }) }),
      ),
    );
  const row = async (date = tomorrow, service) =>
    (await calendar(date, date, service)).dates[0];
  const revision = async () => (await calendar()).doctor.scheduleRevision ?? 0;
  const schedule = {
    work: [{ start: 480, end: 960 }],
    breaks: [{ start: 720, end: 780 }],
  };
  const days = Object.fromEntries(weekdays.map((name) => [name, schedule]));
  async function weekly(extra = {}, expected) {
    return write(path + '/weekly', {
      confirmed: true,
      revision: expected ?? (await revision()),
      from: tomorrow,
      until: null,
      days,
      ...extra,
    });
  }
  async function exception(extra, expected) {
    return write(path + '/exceptions', {
      confirmed: true,
      revision: expected ?? (await revision()),
      reason: 'LEAVE',
      ...extra,
    });
  }
  const weeklyRows = async () => data(await read(path + '/weekly')).rows;
  const exceptionRows = async () => data(await read(path + '/exceptions')).rows;
  assert.equal((await row()).state, 'NO_SCHEDULE');
  assert.equal(data(await read(base + '/readiness')).ready, false);
  assert.equal((await weekly()).body.error.code, 'SCHEDULE_INDEXES_REQUIRED');
  await read('/me').expect(200);
  await read('/admin/patients').expect(200);
  const weeklyCollection = db.collection(WeeklySchedule.collection.name);
  const conflicting = await weeklyCollection.createIndex(
    { doctorId: 1, from: 1, _id: 1 },
    { name: 'doctorId_1_from_-1__id_1' },
  );
  assert(
    (await scheduleReadiness(db)).issues.some(
      ({ index, issue }) => index === conflicting && issue === 'CONFLICT',
    ),
  );
  assert.equal((await weekly()).body.error.code, 'SCHEDULE_INDEXES_REQUIRED');
  await weeklyCollection.dropIndex(conflicting);
  await installScheduleIndexes(db);
  assert.equal((await scheduleReadiness(db)).ready, true);
  await read(base + '/invalid/calendar?from=' + tomorrow).expect(400);
  await read(
    base + '/' + new mongoose.Types.ObjectId() + '/calendar?from=' + tomorrow,
  ).expect(404);
  await read(
    path + '/calendar?from=' + tomorrow + '&until=' + shiftDay(tomorrow, 31),
  ).expect(400);
  await read(base + '?page=1000').expect(400);
  await read(base + '?search%5Bunexpected%5D=x').expect(400);
  assert.equal(
    (await weekly({ from: today })).body.error.code,
    'SCHEDULE_FUTURE_REQUIRED',
  );
  assert.equal((await weekly({ createdBy: physician.id })).status, 400);
  assert.equal(
    (
      await weekly({
        days: {
          ...days,
          mon: { ...schedule, work: [{ start: 1439, end: 0 }] },
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await weekly({
        days: {
          ...days,
          mon: { ...schedule, breaks: [{ start: 100, end: 200 }] },
        },
      })
    ).status,
    400,
  );
  await admin
    .post(root + path + '/weekly')
    .set('Origin', env.CLIENT_URL)
    .send({ revision: 0, confirmed: true, from: tomorrow, until: null, days })
    .expect(403);
  const same = await revision();
  const writes = await Promise.all([weekly({}, same), weekly({}, same)]);
  assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 409]);
  assert.equal((await weekly({ from: later })).status, 409);
  const [original] = await weeklyRows();
  const newDays = Object.fromEntries(
    weekdays.map((name) => [
      name,
      { work: [{ start: 600, end: 780 }], breaks: [] },
    ]),
  );
  data(
    await weekly({
      from: later,
      until: end,
      days: newDays,
      replaces: { id: original._id, version: original.__v },
    }),
  );
  const history = await weeklyRows();
  assert.equal(history.length, 2);
  const earlier = history.find(({ _id }) => _id === original._id);
  assert.equal(earlier.until, shiftDay(later, -1));
  assert.deepEqual(earlier.days, original.days);
  assert.equal((await row(earlier.until)).configured[0].start, 480);
  assert.equal((await row(later)).configured[0].start, 600);
  assert.equal((await row(shiftDay(end, 1))).state, 'NO_SCHEDULE');
  assert.equal((await row()).usable.length, 0);

  const target = shiftDay(tomorrow, 1);
  const partial = {
    type: 'PARTIAL_DAY',
    from: target,
    interval: { start: 840, end: 960 },
    notes: 'SYNTHETIC restricted note',
  };
  data(await exception(partial));
  assert.equal((await exception(partial)).status, 409);
  const replacement = {
    type: 'REPLACEMENT',
    from: target,
    hours: {
      work: [{ start: 800, end: 960 }],
      breaks: [{ start: 810, end: 820 }],
    },
  };
  const exceptionVersion = await revision();
  const race = await Promise.all([
    exception(replacement, exceptionVersion),
    exception(replacement, exceptionVersion),
  ]);
  assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
  assert.deepEqual((await row(target)).effective, [
    { start: 800, end: 810 },
    { start: 820, end: 840 },
  ]);
  const noEffect = shiftDay(end, 1);
  data(await exception({ ...partial, from: noEffect }));
  assert.equal((await row(noEffect)).noEffect, true);
  const leave = { type: 'FULL_DAY', from: target, until: shiftDay(target, 1) };
  assert.equal((await exception(leave)).body.error.code, 'ACKNOWLEDGE_PARTIAL');
  assert.equal(
    data(
      await read(
        path + '/exception-impact?from=' + target + '&until=' + leave.until,
      ),
    ).count,
    1,
  );
  const covered = data(await exception({ ...leave, acknowledgePartial: true }));
  assert.equal((await row(target)).state, 'LEAVE');
  assert.equal((await row(leave.until)).state, 'LEAVE');
  assert.equal(
    (await exception({ ...partial, from: leave.until })).status,
    409,
  );
  assert.equal(
    (await exception({ ...leave, acknowledgePartial: true })).status,
    409,
  );
  const cancel = (id, version, expected) =>
    write(path + '/exceptions/' + id + '/cancel', {
      revision: expected,
      version,
      confirmed: true,
      reason: 'OTHER',
    });
  const beforeCancel = await revision();
  assert.equal((await cancel(covered.id, 1, beforeCancel)).status, 409);
  data(await cancel(covered.id, 0, beforeCancel));
  assert.equal((await cancel(covered.id, 0, beforeCancel)).status, 409);
  assert.equal((await row(target)).replacement, true);
  const past = data(
    await exception({ type: 'FULL_DAY', from: today, until: tomorrow }),
  );
  data(await cancel(past.id, 0, await revision()));
  assert.equal((await row(today)).state, 'LEAVE');
  assert.notEqual((await row(tomorrow)).state, 'LEAVE');
  assert(
    (await exceptionRows()).some(
      ({ _id, state, cancelledFrom }) =>
        _id === past.id && state === 'CANCELLED' && cancelledFrom === tomorrow,
    ),
  );

  const ordinary = await calendar(target, target);
  assert(!JSON.stringify(ordinary).includes('SYNTHETIC restricted note'));
  const partialRow = (await exceptionRows()).find(
    ({ type, from }) => type === 'PARTIAL_DAY' && from === target,
  );
  assert(!JSON.stringify(partialRow).includes('SYNTHETIC restricted note'));
  assert.equal(
    data(await read(path + '/exceptions/' + partialRow._id)).notes,
    'SYNTHETIC restricted note',
  );
  assert(
    !JSON.stringify(data(await read(path + '/activity'))).includes(
      'SYNTHETIC restricted note',
    ),
  );
  const priorCount = await ScheduleException.countDocuments({ doctorId });
  const priorRevision = await revision();
  const append = AuditLog.create;
  AuditLog.create = async () => {
    throw new Error('Synthetic audit failure');
  };
  try {
    assert.equal(
      (
        await exception(
          {
            type: 'PARTIAL_DAY',
            from: shiftDay(end, 2),
            interval: { start: 60, end: 120 },
          },
          priorRevision,
        )
      ).status,
      500,
    );
  } finally {
    AuditLog.create = append;
  }
  assert.equal(
    await ScheduleException.countDocuments({ doctorId }),
    priorCount,
  );
  assert.equal(await revision(), priorRevision);

  app = createApp({ auth });
  admin.app = app;
  const verify = async () => {
    for (const status of ['PENDING_REVIEW', 'VERIFIED'])
      data(
        await write(profilePath + '/verification', {
          version: (await profile()).version,
          confirmed: true,
          decision: { status, notes: 'Synthetic internal review' },
        }),
      );
  };
  const activate = async () =>
    data(
      await write(profilePath + '/operational-status', {
        version: (await profile()).version,
        confirmed: true,
        status: 'ACTIVE',
      }),
    );
  await verify();
  await activate();
  assert((await row()).usable.length > 0);
  const category = data(
    await write('/admin/service-categories', {
      code: 'FIXTURE_SCHEDULE',
      name: 'Synthetic category',
      status: 'ACTIVE',
    }),
  );
  const created = data(
    await write('/admin/services', {
      name: 'Synthetic schedule service',
      categoryId: category.id,
      description: 'Synthetic service description',
      durationMinutes: 30,
    }),
  );
  const servicePath = '/admin/services/' + created.id;
  const serviceVersion = async () => data(await read(servicePath)).version;
  data(
    await write(servicePath + '/status', {
      version: await serviceVersion(),
      confirmed: true,
      status: 'ACTIVE',
      reason: 'OTHER',
    }),
  );
  assert.equal((await row(tomorrow, created.id)).service, false);
  const assigned = data(
    await write(servicePath + '/assign', {
      version: await serviceVersion(),
      confirmed: true,
      doctorId,
      reason: 'CARE_ASSIGNMENT',
    }),
  );
  assert.equal((await row(tomorrow, created.id)).service, true);
  const daily = data(
    await read(
      base +
        '/daily?' +
        new URLSearchParams({
          date: tomorrow,
          search: 'Synthetic Schedule',
          service: created.id,
          specialty: specialty._id,
        }),
    ),
  );
  assert.equal(daily.rows.length, 1);
  assert.equal(daily.rows[0].dates[0].service, true);
  const filteredDaily = async (serviceEligibility) =>
    data(
      await read(
        base +
          '/daily?' +
          new URLSearchParams({
            date: tomorrow,
            service: created.id,
            serviceEligibility,
          }),
      ),
    );
  assert.deepEqual(
    (await filteredDaily('eligible')).rows.map(({ doctor }) => doctor._id),
    [doctorId],
  );
  assert(
    (await filteredDaily('ineligible')).rows.every(
      ({ dates }) => !dates[0].service,
    ),
  );
  await read(
    base +
      '/daily?' +
      new URLSearchParams({
        date: tomorrow,
        serviceEligibility: 'eligible',
      }),
  ).expect(400);

  data(
    await write('/staff/accounts/suspend', {
      id: physician.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
    204,
  );
  assert.equal((await row()).usable.length, 0);
  data(
    await write('/staff/accounts/reactivate', {
      id: physician.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
    204,
  );
  assert((await row()).usable.length > 0);
  const assignment = data(await read(servicePath + '/assignments')).rows.find(
    ({ _id }) => _id === assigned.id,
  );
  data(
    await write(servicePath + '/revoke', {
      version: assignment.version,
      assignmentId: assigned.id,
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  const revoked = await row(tomorrow, created.id);
  assert.equal(revoked.service, false);
  assert(revoked.operationalIntervals.length > 0);
  assert.equal(revoked.usable.length, 0);
  assert.equal((await filteredDaily('eligible')).rows.length, 0);
  assert(
    (await filteredDaily('ineligible')).rows.some(
      ({ doctor }) => doctor._id === doctorId,
    ),
  );
  assert((await row()).usable.length > 0);

  const patientProfile = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Unrelated',
    dateOfBirth: '1980-01-01',
  });
  await assert.rejects(
    authorizeDoctor(
      {
        userId: physician.id,
        role: 'DOCTOR',
        accountStatus: 'ACTIVE',
        mfaVerified: true,
      },
      patientProfile.id,
      'READ_CLINICAL',
      null,
    ),
  );
  const versionAtArchive = await revision();
  const archive = (action, version) =>
    write(profilePath + '/' + action, {
      version,
      confirmed: true,
      reason: 'OTHER',
    });
  const alongsideArchive = await Promise.all([
    archive('archive', (await profile()).version),
    exception(
      {
        type: 'PARTIAL_DAY',
        from: shiftDay(end, 3),
        interval: { start: 90, end: 120 },
      },
      versionAtArchive,
    ),
  ]);
  assert.equal(alongsideArchive[0].status, 200);
  assert([200, 409].includes(alongsideArchive[1].status));
  assert.equal((await row()).usable.length, 0);
  assert.equal((await exception(partial)).body.error.code, 'DOCTOR_ARCHIVED');
  const historical = await WeeklySchedule.countDocuments({ doctorId });
  data(await archive('restore', (await profile()).version));
  assert.equal((await row()).review, true);
  await verify();
  await activate();
  assert.equal((await row()).usable.length, 0);
  assert.equal(
    (
      await write(path + '/review', {
        revision: versionAtArchive,
        confirmed: true,
      })
    ).status,
    409,
  );
  data(
    await write(path + '/review', {
      revision: await revision(),
      confirmed: true,
    }),
  );
  assert((await row()).usable.length > 0);
  assert.equal(await WeeklySchedule.countDocuments({ doctorId }), historical);
  assert.equal((await row(tomorrow, created.id)).service, false);
  const timeline = data(await read(path + '/activity')).rows;
  assert(
    timeline.some(
      ({ eventType, actionReason }) =>
        eventType === 'SCHEDULE_EXCEPTION_CREATED' && actionReason === 'LEAVE',
    ),
  );

  for (const event of [
    'SCHEDULE_CREATED',
    'SCHEDULE_SUPERSEDED',
    'SCHEDULE_EXCEPTION_CREATED',
    'SCHEDULE_EXCEPTION_CANCELLED',
    'SCHEDULE_REVIEWED',
  ])
    assert(timeline.some(({ eventType }) => eventType === event));
  assert(!JSON.stringify(timeline).includes('SYNTHETIC restricted note'));

  if (browserEnabled) {
    const candidate = await invite(
      'fixture.schedule.browser',
      'Synthetic',
      'Browser Schedule',
    );
    data(
      await write('/admin/doctors/' + candidate.id + '/profile', {
        version: null,
        details: { ...profileInput, displayName: 'Synthetic Browser Schedule' },
      }),
    );
    const candidateProfile = data(
      await read('/admin/doctors/' + candidate.id),
    ).profile;
    now += 30_000;
    await withRecordBrowser(auth, (browser) =>
      scheduleBrowser(browser, {
        password,
        code: adminTotp.generate({ timestamp: now }),
        id: candidateProfile._id,
        from: shiftDay(today, 2),
        future: shiftDay(today, 15),
        until: shiftDay(today, 4),
      }),
    );
    now += 30_000;
    await withRecordBrowser(auth, (browser) =>
      scheduleSecurityBrowser(browser, {
        password,
        code: adminTotp.generate({ timestamp: now }),
        physician,
        physicianCode: physician.totp.generate({ timestamp: now }),
        patientMobile: '+639171115252',
        doctorId,
        serviceId: created.id,
        date: tomorrow,
      }),
    );
  }
  console.log(
    'Scheduling integration passed: real MFA, index safeguards, Manila dates, races, private notes, audit rollback, restored review, and service eligibility.',
  );
} finally {
  assert.equal(mongoose.connection.name, dbName);
  assert(dbName.startsWith('manito_scheduling_test_'));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
