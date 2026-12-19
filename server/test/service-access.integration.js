import { inspectPhase5Inventory } from '../../scripts/phase5-index-inventory.mjs';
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
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';
import { manilaDate } from '../src/auth/policy.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { shiftDay, weekdays } from '../src/scheduling/rules.js';
import { ScheduleException } from '../src/scheduling/models.js';
import {
  directoryReadiness,
  installServiceAccessIndexes,
  requestReadiness,
} from '../src/service-access/indexes.js';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import { serviceAccessBrowser } from './service-access.browser.js';
import { verifyPhase5Races } from './phase5-races.js';
import {
  AvailabilityRequest,
  decideRequest,
} from '../src/service-access/requests.js';
import { authorizeDoctor } from '../src/patients/clinical.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = 'manito_service_access_test_' + randomUUID().replaceAll('-', '');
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
  GUARDIAN_REVIEW_ENABLED: 'true',
  STAFF_MFA_ACCOUNT_ATTEMPTS: '18',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  STAFF_MFA_ENCRYPTION_KEY: key(),
  STAFF_RECOVERY_KEY: key(),
  STAFF_INVITATION_KEY: key(),
  ...(browserEnabled && { CLIENT_URL: browserOrigin }),
});
const base = '/admin/availability-requests';
const password = 'AccessA8';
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
  const mobile = '+639171115252';
  const patient = supertest.agent(app);
  const guardian = await User.collection.insertOne({
    role: 'PATIENT',
    status: 'ACTIVE',
    firstName: 'Synthetic',
    lastName: 'Patient',
    mobileNumber: mobile,
    passwordHash: await hashPassword(password),
    mobileVerifiedAt: new Date(),
    activatedAt: new Date(),
    mobileVerificationProvider: 'simulation',
    securityVersion: 0,
  });
  data(await write('/login', { identifier: mobile, password }, patient));
  await installCatalogIndexes(db);
  const physician = await invite('fixture.care', 'Synthetic', 'Clinician');
  const legacy = await invite('fixture.legacy', 'Synthetic', 'Legacy');
  const own = '/doctor/professional-profile';
  const mySchedule = '/doctor/schedule';
  const requests = '/doctor/availability-requests';
  const directory = '/patient/directory/';
  const services = directory + 'services';
  const doctors = directory + 'doctors';
  await read(own, patient).expect(403);
  await read(base, physician.agent).expect(403);
  await read(services, admin).expect(403);
  await read(services, patient).expect(503);
  await read(own + '?doctor=' + legacy.id, physician.agent).expect(400);
  assert.equal(data(await read(own, legacy.agent)).complete, false);
  await read('/me', legacy.agent).expect(200);

  data(
    await write('/admin/specialties', {
      code: 'FIXTURE_CARE',
      name: 'Synthetic specialty',
      status: 'ACTIVE',
    }),
  );
  const specialty = data(await read('/admin/specialties')).rows[0];
  const adminDoctor = '/admin/doctors/' + physician.id;
  data(
    await write(adminDoctor + '/profile', {
      version: null,
      details: {
        displayName: 'Synthetic Clinician',
        professionalTitle: 'Synthetic professional',
        primarySpecialtyId: specialty._id,
        licenseNumber: marker,
        biography: 'Synthetic approved biography',
      },
    }),
  );
  const profile = async () => data(await read(adminDoctor)).profile;
  const doctorId = (await profile())._id;
  const schedule = '/admin/schedules/' + doctorId;
  for (const protectedRead of [
    '/admin/doctors',
    '/admin/specialties',
    '/admin/services',
    '/admin/service-categories',
    schedule + '/calendar?from=2028-02-29',
    schedule + '/activity',
    adminDoctor + '/activity',
  ]) {
    await read(protectedRead, physician.agent).expect(403);
    await read(protectedRead, patient).expect(403);
    await supertest(app)
      .get(root + protectedRead)
      .expect(401);
  }
  for (const action of [
    'profile',
    'verification',
    'reveal',
    'publication',
    'operational-status',
    'restore',
  ]) {
    assert.equal(
      (await write(adminDoctor + '/' + action, {}, physician.agent)).status,
      403,
    );
  }
  for (const action of ['weekly', 'exceptions', 'review']) {
    assert.equal(
      (await write(schedule + '/' + action, {}, patient)).status,
      403,
    );
  }
  await admin
    .post(root + adminDoctor + '/publication')
    .set('Origin', env.CLIENT_URL)
    .send({ published: true })
    .expect(403);
  await read('/admin/doctors?status%5B%24eq%5D=ACTIVE').expect(400);
  await read('/admin/doctors?page=1000').expect(400);

  app = createApp({ auth });
  admin.app = app;
  physician.agent.app = app;
  patient.app = app;
  legacy.agent.app = app;
  const professional = data(await read(own, physician.agent));
  assert.equal(professional.complete, true);
  assert.equal(professional.maskedLicense, '••••' + marker.slice(-4));
  assert(!JSON.stringify(professional).includes(marker));
  await write(
    own,
    {
      biography: 'Synthetic forbidden edit',
      version: professional.version,
      operationalStatus: 'ACTIVE',
    },
    physician.agent,
  ).then((result) => assert.equal(result.status, 400));
  for (const status of ['PENDING_REVIEW', 'VERIFIED']) {
    data(
      await write(adminDoctor + '/verification', {
        version: (await profile()).version,
        confirmed: true,
        decision: { status, notes: 'Synthetic restricted review' },
      }),
    );
  }
  data(
    await write(adminDoctor + '/operational-status', {
      version: (await profile()).version,
      confirmed: true,
      status: 'ACTIVE',
    }),
  );
  const publishDoctor = async (published = true) => {
    const preview = data(await read(adminDoctor + '/preview'));
    return write(adminDoctor + '/publication', {
      version: (await profile()).version,
      confirmed: true,
      published,
      token: preview.token,
    });
  };
  assert.equal(
    (await publishDoctor()).body.error?.code,
    'DIRECTORY_INDEXES_REQUIRED',
  );
  const directoryIndex = await db
    .collection('doctors')
    .createIndex({ directoryRef: 1 });
  const incompatible = (await inspectPhase5Inventory(db)).find(
    (row) =>
      row.collection === 'doctors' && row.expected.name === directoryIndex,
  );
  assert.equal(incompatible.status, 'INCOMPATIBLE');
  assert.equal((await publishDoctor()).status, 503);
  await db.collection('doctors').dropIndex(directoryIndex);
  const publicationBlocked = await DoctorProfile.findById(doctorId).lean();
  assert.equal(publicationBlocked.published, false);
  assert.equal(publicationBlocked.directoryRef, undefined);
  const today = manilaDate(new Date(now));
  const tomorrow = shiftDay(today, 1);
  const future = shiftDay(today, 8);
  const day = {
    work: [{ start: 480, end: 960 }],
    breaks: [{ start: 720, end: 780 }],
  };
  const days = Object.fromEntries(weekdays.map((name) => [name, day]));
  const myCalendar = async (from = tomorrow) =>
    data(await read(mySchedule + '?from=' + from, physician.agent));
  const revision = async () => (await myCalendar()).scheduleRevision;
  const weekly = {
    type: 'WEEKLY',
    from: tomorrow,
    until: null,
    days,
    revision: 0,
    confirmed: true,
  };
  const submit = (proposal, agent = physician.agent) =>
    write(requests, { proposal, reason: 'Synthetic change request' }, agent);
  const detail = async (id) => data(await read(base + '/' + id));
  const decide = (id, action, version, extra) =>
    write(base + '/' + id + '/' + action, {
      version,
      confirmed: true,
      ...extra,
    });
  assert.equal(
    (await submit(weekly)).body.error.code,
    'REQUEST_INDEXES_REQUIRED',
  );
  const wrong = await db
    .collection(AvailabilityRequest.collection.name)
    .createIndex(
      { doctorId: 1, createdAt: 1, _id: -1 },
      { name: 'doctorId_1_createdAt_-1__id_-1' },
    );
  assert(
    (await requestReadiness(db)).issues.some(
      ({ index, issue }) => index === wrong && issue === 'CONFLICT',
    ),
  );
  assert.equal(
    (await submit(weekly)).body.error.code,
    'REQUEST_INDEXES_REQUIRED',
  );
  await db.collection(AvailabilityRequest.collection.name).dropIndex(wrong);
  await installServiceAccessIndexes(db);
  data(await publishDoctor());
  const docReference = (await DoctorProfile.findById(doctorId)).directoryRef;
  assert.match(docReference, /^[a-f0-9-]{36}$/);

  assert(
    (await requestReadiness(db)).ready && (await directoryReadiness(db)).ready,
  );
  assert.equal(
    (await submit(weekly)).body.error.code,
    'SCHEDULE_INDEXES_REQUIRED',
  );
  await installScheduleIndexes(db);
  const inventory = await inspectPhase5Inventory(db);
  assert.equal(inventory.length, 18);
  assert(inventory.every(({ status }) => status === 'COMPATIBLE'));
  await assert.rejects(
    db.collection('doctors').insertOne({
      accountId: new mongoose.Types.ObjectId(),
      directoryRef: docReference,
    }),
    { code: 11000 },
  );

  assert.equal(
    data(await read(doctors, patient)).rows[0].biography,
    'Synthetic approved biography',
  );
  assert.equal(
    data(await read(doctors + '/' + docReference, patient)).displayName,
    'Synthetic Clinician',
  );
  assert(
    !JSON.stringify(data(await read(doctors, patient))).includes(doctorId),
  );
  const beforeEdit = data(await read(own, physician.agent));
  data(
    await write(
      own,
      { biography: 'Synthetic pending biography', version: beforeEdit.version },
      physician.agent,
    ),
  );
  await read(doctors + '/' + docReference, patient).expect(404);
  assert.equal(
    (
      await write(
        own,
        { biography: 'Synthetic stale', version: beforeEdit.version },
        physician.agent,
      )
    ).status,
    409,
  );
  data(await publishDoctor());
  assert.equal(
    data(await read(doctors + '/' + docReference, patient)).biography,
    'Synthetic pending biography',
  );

  assert.equal(
    (await submit({ ...weekly, from: today })).body.error.code,
    'SCHEDULE_FUTURE_REQUIRED',
  );
  assert.equal((await submit({ ...weekly, doctorId })).status, 400);
  const attempts = await Promise.all([submit(weekly), submit(weekly)]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
  const request = attempts.find(({ status }) => status === 200).body.data;
  assert.equal((await myCalendar()).dates[0].state, 'NO_SCHEDULE');
  const pending = await detail(request.id);
  assert.equal(pending.validation, 'VALID');
  assert.equal(pending.current[0].state, 'NO_SCHEDULE');
  assert.equal(pending.reason, 'Synthetic change request');
  const listed = data(await read(base + '?search=Synthetic%20Clinician'));
  assert.equal(listed.counts.PENDING, 1);
  assert.equal(listed.rows[0]._id, request.id);
  assert(!JSON.stringify(listed).includes('Synthetic change request'));
  await read(requests + '/' + request.id, legacy.agent).expect(404);
  assert.equal(
    (
      await write(
        requests + '/' + request.id + '/withdraw',
        { version: 0, confirmed: true },
        legacy.agent,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await write(
        base + '/' + request.id + '/approve',
        { version: 0, confirmed: true },
        physician.agent,
      )
    ).status,
    403,
  );
  const approvals = await Promise.all([
    decide(request.id, 'approve', 0),
    decide(request.id, 'approve', 0),
  ]);
  assert.deepEqual(approvals.map(({ status }) => status).sort(), [200, 409]);
  const approved = await detail(request.id);
  assert.equal(approved.status, 'APPROVED');
  assert(approved.resultId);
  assert.deepEqual((await myCalendar()).dates[0].effective, [
    { start: 480, end: 720 },
    { start: 780, end: 960 },
  ]);
  assert.equal(
    (
      await write(
        requests + '/' + request.id + '/withdraw',
        { version: approved.__v, confirmed: true },
        physician.agent,
      )
    ).status,
    409,
  );

  const exception = (type, from, extra = {}, revision = 1) => ({
    type,
    from,
    revision,
    confirmed: true,
    reason: 'UNAVAILABLE',
    ...extra,
  });
  const partial = exception('PARTIAL_DAY', future, {
    interval: { start: 480, end: 540 },
  });
  const leave = exception('FULL_DAY', future, { until: shiftDay(future, 1) });
  const replacement = exception('REPLACEMENT', future, { hours: day });
  const partialRequest = data(await submit(partial));
  assert.equal(
    (await submit(leave)).body.error.code,
    'PENDING_PROPOSAL_CONFLICT',
  );
  assert.equal(
    (await submit({ ...partial, interval: { start: 540, end: 480 } })).status,
    400,
  );
  const replacementRequest = data(await submit(replacement));
  data(
    await write(
      requests + '/' + replacementRequest.id + '/withdraw',
      { version: 0, confirmed: true },
      physician.agent,
    ),
  );
  data(await decide(partialRequest.id, 'reject', 0, { reason: 'OTHER' }));
  assert.equal((await detail(partialRequest.id)).decisionReason, 'OTHER');
  assert.deepEqual((await myCalendar(future)).dates[0].configured, day.work);
  const leaveRequest = data(await submit(leave));
  const original = AuditLog.create;
  try {
    AuditLog.create = function (...args) {
      if (args[0][0].eventType === 'AVAILABILITY_APPROVED')
        throw new Error('Synthetic audit failure');
      return original.apply(this, args);
    };
    assert.equal((await decide(leaveRequest.id, 'approve', 0)).status, 500);
  } finally {
    AuditLog.create = original;
  }
  assert.equal((await detail(leaveRequest.id)).status, 'PENDING');
  assert.equal(await ScheduleException.countDocuments({ doctorId }), 0);
  assert.equal(await revision(), 1);
  const competing = await Promise.all([
    decide(leaveRequest.id, 'approve', 0),
    write(
      requests + '/' + leaveRequest.id + '/withdraw',
      { version: 0, confirmed: true },
      physician.agent,
    ),
  ]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  const currentRevision = await revision();
  const expired = data(
    await submit(
      exception(
        'PARTIAL_DAY',
        today,
        { interval: { start: 0, end: 10 } },
        currentRevision,
      ),
    ),
  );
  const adminAccount = await User.findOne({ role: 'ADMIN' });
  await assert.rejects(
    decideRequest(
      {
        principal: {
          userId: adminAccount.id,
          role: 'ADMIN',
          mfaVerified: true,
        },
        requestId: randomUUID(),
        clock: () => now + 86_400_000,
      },
      expired.id,
      'APPROVED',
      { version: 0, confirmed: true },
    ),
    { code: 'SCHEDULE_PAST_DATE' },
  );
  data(
    await write(schedule + '/exceptions', {
      type: 'PARTIAL_DAY',
      from: shiftDay(future, 4),
      interval: { start: 480, end: 540 },
      revision: currentRevision,
      confirmed: true,
      reason: 'OTHER',
      notes: 'Synthetic administrative-only note',
    }),
  );
  assert.equal(
    (await decide(expired.id, 'approve', 0)).body.error.code,
    'SCHEDULE_CONFLICT',
  );
  const safeSchedule = await myCalendar(shiftDay(future, 4));
  assert(
    !JSON.stringify(safeSchedule).includes(
      'Synthetic administrative-only note',
    ),
  );

  app = createApp({ auth });
  admin.app = app;
  physician.agent.app = app;
  legacy.agent.app = app;
  patient.app = app;

  const category = data(
    await write('/admin/service-categories', {
      code: 'FIXTURE_ACCESS',
      name: 'Synthetic care category',
      status: 'ACTIVE',
    }),
  );
  const serviceFields = {
    name: 'Synthetic directory service',
    categoryId: category.id,
    description: 'Synthetic service',
    preparation: '<b>Synthetic preparation</b>',
    durationMinutes: 25,
  };
  const service = data(await write('/admin/services', serviceFields));
  const servicePath = '/admin/services/' + service.id;
  const serviceVersion = async () => data(await read(servicePath)).version;
  const publication = (published, version) =>
    write(servicePath + '/publication', {
      version,
      confirmed: true,
      published,
      categoryVersion: 0,
    });
  data(
    await write(servicePath + '/status', {
      version: await serviceVersion(),
      confirmed: true,
      status: 'ACTIVE',
      reason: 'OTHER',
    }),
  );
  assert.equal(data(await read(services, patient)).rows.length, 0);
  assert.equal((await publication(true, 0)).status, 409);
  data(await publication(true, await serviceVersion()));
  const visible = data(await read(services, patient)).rows[0];
  assert.equal(visible.deliverable, false);
  assert.equal(visible.category, 'Synthetic care category');
  assert(!JSON.stringify(visible).includes(service.id));
  await read(services + '/' + service.id, patient).expect(400);
  const assigned = data(
    await write(servicePath + '/assign', {
      version: await serviceVersion(),
      confirmed: true,
      doctorId,
      reason: 'CARE_ASSIGNMENT',
    }),
  );
  assert.equal(
    data(await read(services + '/' + visible.ref, patient)).deliverable,
    true,
  );
  assert.equal(
    data(await read(doctors + '?service=' + visible.ref, patient)).rows[0].ref,
    docReference,
  );
  assert.equal(
    data(await read(services + '/' + visible.ref, patient)).relationships[0]
      .ref,
    docReference,
  );
  assert.equal(
    data(await read('/doctor/services', physician.agent)).rows[0].eligibility,
    'ELIGIBLE',
  );
  await read('/doctor/services?doctor=' + doctorId, legacy.agent).expect(400);
  await read('/doctor/services', legacy.agent).expect(404);
  assert.equal(
    (
      await write(
        servicePath + '/publication',
        { version: await serviceVersion(), confirmed: true, published: false },
        physician.agent,
      )
    ).status,
    403,
  );

  const dependent = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Dependent',
    dateOfBirth: shiftDay(today, -3650),
  });
  const guardianGrant = await GuardianRelationship.create({
    guardianAccountId: guardian.insertedId,
    dependentPatientProfileId: dependent._id,
    relationshipType: 'legalGuardian',
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: ['ADMINISTRATIVE_PROFILE'],
  });
  assert.equal(
    data(await read(services + '?profile=' + dependent.id, patient)).rows[0]
      .ref,
    visible.ref,
  );
  await read(
    services + '?profile=' + new mongoose.Types.ObjectId(),
    patient,
  ).expect(404);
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
  assert.equal(
    data(await read('/doctor/services', physician.agent)).rows[0].eligibility,
    'ASSIGNMENT_INACTIVE',
  );
  assert.equal(
    data(await read(services + '/' + visible.ref, patient)).deliverable,
    false,
  );
  assert.deepEqual(
    data(await read(services + '/' + visible.ref, patient)).relationships,
    [],
  );
  await assert.rejects(
    authorizeDoctor(
      {
        userId: physician.id,
        role: 'DOCTOR',
        accountStatus: 'ACTIVE',
        mfaVerified: true,
      },
      dependent.id,
      'READ_CLINICAL',
      null,
    ),
  );

  if (browserEnabled) {
    now += 30_000;
    await withRecordBrowser(auth, (browser) =>
      serviceAccessBrowser(browser, {
        password,
        mobile,
        username: physician.username,
        doctorCode: physician.totp.generate({ timestamp: now }),
        adminCode: adminTotp.generate({ timestamp: now }),
        serviceId: service.id,
        future: shiftDay(future, 9),
        dependentId: dependent.id,
        revoke: () =>
          GuardianRelationship.updateOne(
            { _id: guardianGrant._id },
            { $set: { status: 'REVOKED', revokedAt: new Date() } },
          ),
      }),
    );
  }
  await GuardianRelationship.updateOne(
    { _id: guardianGrant._id },
    { $set: { status: 'REVOKED', revokedAt: new Date() } },
  );
  await read(services + '?profile=' + dependent.id, patient).expect(404);
  await read(services, patient).expect(200);
  app = createApp({ auth });
  admin.app = app;
  physician.agent.app = app;
  patient.app = app;
  await verifyPhase5Races({
    data,
    doctorId,
    physician,
    read,
    write,
    decide,
    submit,
    revision,
    days,
    schedule,
    requests,
    own,
    adminDoctor,
    profile,
    publishDoctor,
    doctors,
    docReference,
    servicePath,
    serviceVersion,
    serviceId: service.id,
    services,
    serviceRef: visible.ref,
    serviceFields,
    patient,
    initialDate: future,
    reauthenticate: async () => {
      tokens.delete(physician.agent);
      data(
        await write(
          '/login',
          { identifier: physician.username, password },
          physician.agent,
        ),
      );
      now += 30_000;
      data(
        await write(
          '/mfa/verify',
          { code: physician.totp.generate({ timestamp: now }) },
          physician.agent,
        ),
      );
    },
  });
  app = createApp({ auth });
  admin.app = app;
  physician.agent.app = app;
  patient.app = app;
  // The added lifecycle races end with a restored, inactive Doctor. Re-establish the original fixture
  // standing for the separate post-browser category and archival regression below.
  if ((await profile()).verificationStatus === 'UNVERIFIED')
    data(
      await write(adminDoctor + '/verification', {
        version: (await profile()).version,
        confirmed: true,
        decision: {
          status: 'PENDING_REVIEW',
          notes: 'Synthetic verification reset',
        },
      }),
    );
  data(
    await write(adminDoctor + '/verification', {
      version: (await profile()).version,
      confirmed: true,
      decision: {
        status: 'VERIFIED',
        notes: 'Synthetic verification restored',
      },
    }),
  );
  data(
    await write(adminDoctor + '/operational-status', {
      version: (await profile()).version,
      confirmed: true,
      status: 'ACTIVE',
    }),
  );
  data(
    await write(schedule + '/review', {
      revision: await revision(),
      confirmed: true,
    }),
  );
  data(await publication(false, await serviceVersion()));
  await read(services + '/' + visible.ref, patient).expect(404);
  data(await publication(true, await serviceVersion()));
  data(
    await write(servicePath, {
      version: await serviceVersion(),
      details: { ...serviceFields, name: 'Synthetic revised service' },
    }),
  );
  await read(services + '/' + visible.ref, patient).expect(404);
  assert.equal(
    data(await read(services + '?search=Synthetic%20revised', patient)).rows
      .length,
    0,
  );
  data(await publication(true, await serviceVersion()));
  const categoryPath = '/admin/service-categories/' + category.id;
  const categoryVersion = data(
    await read('/admin/service-categories'),
  ).rows.find(({ _id }) => _id === category.id).version;
  data(
    await write(categoryPath, {
      version: categoryVersion,
      details: { name: 'Synthetic renamed category', status: 'ACTIVE' },
    }),
  );
  await read(services + '/' + visible.ref, patient).expect(404);
  assert.equal((await publication(true, await serviceVersion())).status, 409);
  const revisedServiceVersion = await serviceVersion();
  data(
    await write(servicePath + '/publication', {
      version: revisedServiceVersion,
      confirmed: true,
      published: true,
      categoryVersion: 1,
    }),
  );
  assert.equal(
    data(await read(services + '/' + visible.ref, patient)).category,
    'Synthetic renamed category',
  );
  data(
    await write(servicePath + '/archive', {
      version: await serviceVersion(),
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  await read(services + '/' + visible.ref, patient).expect(404);
  data(
    await write(servicePath + '/restore', {
      version: await serviceVersion(),
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  await read(services + '/' + visible.ref, patient).expect(404);

  const baseRevision = await revision();
  const archivePending = data(
    await submit(
      exception(
        'FULL_DAY',
        shiftDay(future, 21),
        { until: shiftDay(future, 21) },
        baseRevision,
      ),
    ),
  );
  data(
    await write(adminDoctor + '/archive', {
      version: (await profile()).version,
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  assert.equal((await decide(archivePending.id, 'approve', 0)).status, 409);
  assert.equal((await detail(archivePending.id)).status, 'PENDING');
  data(await decide(archivePending.id, 'reject', 0, { reason: 'OTHER' }));
  data(
    await write(adminDoctor + '/restore', {
      version: (await profile()).version,
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  assert.equal((await myCalendar()).scheduleReviewRequired, true);
  assert.deepEqual((await myCalendar()).dates[0].usable, []);
  await read(doctors + '/' + docReference, patient).expect(404);

  assert.equal(
    await AuditLog.countDocuments({
      resourceType: 'AVAILABILITY_REQUEST',
      eventType: 'AVAILABILITY_APPROVED',
    }),
    await AvailabilityRequest.countDocuments({ status: 'APPROVED' }),
  );
  console.log(
    'Service access integration passed: profile, requests, review, rollback, publication, directory and Guardian scope.',
  );
} finally {
  assert.equal(mongoose.connection.name, dbName);
  assert(dbName.startsWith('manito_service_access_test_'));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
