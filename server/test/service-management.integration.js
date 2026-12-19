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
import {
  installCatalogIndexes,
  catalogReadiness,
} from '../src/catalog/indexes.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';
import { AuditLog, User } from '../src/auth/models.js';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import {
  serviceBrowser,
  serviceGuardsBrowser,
} from './service-management.browser.js';
import { DoctorService, HealthcareService } from '../src/catalog/models.js';
import { PatientProfile } from '../src/auth/models.js';
import { authorizeDoctor } from '../src/patients/clinical.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName =
  'manito_service_management_test_' + randomUUID().replaceAll('-', '');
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
const base = '/admin/services';
const taxonomy = '/admin/service-categories';
const password = 'Service8';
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
  await read(taxonomy, patient).expect(403);
  const account = await invite('fixture.provider', 'Synthetic', 'Provider');
  await read(base, account.agent).expect(403);
  await read(base + '/statistics', patient).expect(403);
  const categoryInput = {
    code: ' fixture_care ',
    name: 'Synthetic category',
    status: 'ACTIVE',
  };
  assert.equal(
    (await write(taxonomy, categoryInput)).body.error.code,
    'CATALOG_INDEXES_REQUIRED',
  );
  assert.equal(
    (
      await write(base, {
        name: 'Synthetic blocked',
        description: 'Synthetic text',
        durationMinutes: 20,
        categoryId: new mongoose.Types.ObjectId().toString(),
      })
    ).status,
    503,
  );
  await read('/me').expect(200);
  await read('/admin/patients').expect(200);
  const metadata = await catalogReadiness(db);
  assert.equal(data(await read(base + '/readiness')).ready, false);
  assert.deepEqual(await catalogReadiness(db), metadata);
  await installCatalogIndexes(db);
  assert.equal(data(await read(base + '/readiness')).ready, true);
  const category = data(await write(taxonomy, categoryInput));
  assert.equal(category.code, 'FIXTURE_CARE');
  assert.equal(
    (await write(taxonomy, { ...categoryInput, code: 'FIXTURE_CARE' })).status,
    409,
  );
  const input = {
    name: 'Synthetic primary service',
    categoryId: category.id,
    description: 'Synthetic description',
    preparation: 'Synthetic instruction\nSecond line',
    durationMinutes: 25,
  };
  for (const invalid of [
    { status: 'ACTIVE' },
    { price: 10 },
    { serviceId: 'MH-S-999999' },
    { durationMinutes: 0 },
    { durationMinutes: 10.5 },
    { durationMinutes: 1441 },
    { durationMinutes: '20' },
  ])
    assert.equal((await write(base, { ...input, ...invalid })).status, 400);
  assert.equal(
    (
      await write(base, {
        ...input,
        categoryId: new mongoose.Types.ObjectId().toString(),
      })
    ).status,
    409,
  );
  const [created, other] = (
    await Promise.all([
      write(base, input),
      write(base, { ...input, name: 'Synthetic secondary service' }),
    ])
  ).map((response) => data(response));
  assert.match(created.serviceId, /^MH-S-\d{6,}$/);
  assert.notEqual(created.serviceId, other.serviceId);
  assert.equal(created.status, 'INACTIVE');
  const path = base + '/' + created.id;
  const otherPath = base + '/' + other.id;
  const current = async (url = path) => data(await read(url));
  const categoryCurrent = async () =>
    data(await read(taxonomy)).rows.find(({ _id }) => _id === category.id);
  async function lifecycle(url, action, more = {}, version) {
    return write(url + '/' + action, {
      version: version ?? (await current(url)).version,
      reason: 'OTHER',
      confirmed: true,
      ...more,
    });
  }
  const initial = await current();
  assert.equal(initial.preparation, input.preparation);
  const edits = await Promise.all([
    write(path, {
      version: initial.version,
      details: { ...input, durationMinutes: 30 },
    }),
    write(path, {
      version: initial.version,
      details: { ...input, durationMinutes: 35 },
    }),
  ]);
  assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409]);
  assert.equal((await current()).serviceId, created.serviceId);
  const version = (await current()).version;
  const originalDuration = (await current()).durationMinutes;
  const appendAudit = AuditLog.create;
  AuditLog.create = async () => {
    throw new Error('Synthetic transactional audit failure');
  };
  try {
    assert.equal(
      (
        await write(path, {
          version,
          details: { ...input, durationMinutes: 49 },
        })
      ).status,
      404,
    );
  } finally {
    AuditLog.create = appendAudit;
  }
  assert.equal((await current()).durationMinutes, originalDuration);
  assert.equal((await current()).version, version);
  data(await lifecycle(path, 'status', { status: 'ACTIVE' }));
  assert.equal((await current()).deliverable, false);
  assert.deepEqual(data(await read(base + '/statistics')), {
    current: 2,
    active: 1,
    unstaffed: 1,
    categories: 1,
  });
  assert.equal(
    (
      await lifecycle(
        taxonomy + '/' + category.id,
        'archive',
        {},
        (await categoryCurrent()).version,
      )
    ).body.error.code,
    'CATEGORY_HAS_ACTIVE_SERVICES',
  );
  assert.equal(
    (
      await write(taxonomy + '/' + category.id, {
        version: (await categoryCurrent()).version,
        details: { name: 'Synthetic category', status: 'INACTIVE' },
      })
    ).status,
    409,
  );

  data(
    await write('/admin/specialties', {
      code: 'FIXTURE_PRIMARY',
      name: 'Synthetic specialty',
    }),
  );
  const specialtyEntry = data(await read('/admin/specialties')).rows.find(
    ({ code }) => code === 'FIXTURE_PRIMARY',
  );
  data(
    await write('/admin/specialties/' + specialtyEntry._id, {
      version: specialtyEntry.version,
      details: { status: 'ACTIVE' },
    }),
  );
  const doctorContext = {
    principal: {
      userId: account.id,
      role: 'DOCTOR',
      accountStatus: 'ACTIVE',
      mfaVerified: true,
    },
  };
  const doctorPath = '/admin/doctors/' + account.id;
  const profile = {
    displayName: 'Synthetic Provider',
    professionalTitle: 'Synthetic title',
    primarySpecialtyId: specialtyEntry._id,
    licenseNumber: marker,
  };
  assert.equal(
    (await current(path + '/candidates?search=Synthetic')).rows[0].eligibility,
    'PROFILE_INCOMPLETE',
  );
  data(
    await write(doctorPath + '/profile', { version: null, details: profile }),
  );
  const doctorRow = async () => (await current(doctorPath)).profile;
  const doctorId = (await doctorRow())._id;
  const assign = (version) => lifecycle(path, 'assign', { doctorId }, version);
  assert.equal((await assign()).body.error.code, 'DOCTOR_INELIGIBLE');
  const review = async () => {
    for (const status of ['PENDING_REVIEW', 'VERIFIED'])
      data(
        await write(doctorPath + '/verification', {
          version: (await doctorRow()).version,
          confirmed: true,
          decision: { status, notes: 'Restricted synthetic review' },
        }),
      );
  };
  await review();
  const operational = async (status) =>
    data(
      await write(doctorPath + '/operational-status', {
        version: (await doctorRow()).version,
        confirmed: true,
        status,
      }),
    );
  await operational('ACTIVE');
  const candidates = await current(path + '/candidates?search=Synthetic');
  assert.equal(
    candidates.rows.find(({ _id }) => _id === doctorId).eligibility,
    'ELIGIBLE',
  );
  assert(!JSON.stringify(candidates).includes(marker));
  const sameVersion = (await current()).version;
  const assignments = await Promise.all([
    assign(sameVersion),
    assign(sameVersion),
  ]);
  assert.deepEqual(assignments.map(({ status }) => status).sort(), [200, 409]);
  assert.equal((await assign()).status, 409);
  const assignmentsRead = () => current(path + '/assignments');
  const history = (await assignmentsRead()).rows[0];
  assert.equal(history.eligibility, 'ELIGIBLE');
  assert.equal((await current()).eligibleDoctors, 1);
  const syntheticPatient = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Unrelated',
    dateOfBirth: '1980-01-01',
  });
  await assert.rejects(
    authorizeDoctor(
      doctorContext.principal,
      syntheticPatient.id,
      'READ_CLINICAL',
      null,
    ),
  );
  await read(path + '/activity', account.agent).expect(403);
  assert.equal(
    (
      await lifecycle(
        otherPath,
        'revoke',
        { assignmentId: history._id },
        history.version,
      )
    ).status,
    404,
  );
  await operational('UNAVAILABLE');
  assert.equal((await current()).eligibleDoctors, 0);
  assert.equal((await current()).activeAssignments, 1);
  await operational('ACTIVE');
  assert.equal((await current()).eligibleDoctors, 1);
  data(
    await write('/staff/accounts/suspend', {
      id: account.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
    204,
  );
  await read('/me', account.agent).expect(401);
  assert.equal((await current()).deliverable, false);
  data(
    await write('/staff/accounts/reactivate', {
      id: account.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
    204,
  );
  assert.equal((await current()).deliverable, true);

  // Give the independent lifecycle scenarios a fresh instance of the existing IP limiter.
  app = createApp({ auth });
  admin.app = app;
  account.agent.app = app;
  data(
    await write(doctorPath + '/profile', {
      version: (await doctorRow()).version,
      confirmLicenseChange: true,
      details: { ...profile, licenseNumber: marker + '-new' },
    }),
  );
  assert.equal((await current()).deliverable, false);
  await review();
  const specialtyRow = data(await read('/admin/specialties')).rows[0];
  data(
    await lifecycle(
      '/admin/specialties/' + specialtyRow._id,
      'archive',
      {},
      specialtyRow.version,
    ),
  );
  assert.equal((await current()).deliverable, false);
  const archivedSpecialty = data(
    await read('/admin/specialties?scope=archived'),
  ).rows[0];
  data(
    await lifecycle(
      '/admin/specialties/' + specialtyRow._id,
      'restore',
      {},
      archivedSpecialty.version,
    ),
  );
  const restoredSpecialty = data(await read('/admin/specialties')).rows[0];
  data(
    await write('/admin/specialties/' + specialtyRow._id, {
      version: restoredSpecialty.version,
      details: { name: specialtyRow.name, status: 'ACTIVE' },
    }),
  );
  assert.equal((await current()).deliverable, true);

  data(
    await lifecycle(
      path,
      'revoke',
      { assignmentId: history._id },
      history.version,
    ),
  );
  const revoked = (await assignmentsRead()).rows[0];
  assert.equal(revoked.status, 'INACTIVE');
  assert.equal(revoked.deactivationReason, 'OTHER');
  assert.equal((await current()).deliverable, false);
  data(
    await lifecycle(path, 'reassign', {
      assignmentId: revoked._id,
      assignmentVersion: revoked.version,
      doctorId,
    }),
  );
  assert.equal((await assignmentsRead()).total, 2);
  assert.equal((await current()).deliverable, true);
  assert.equal(
    data(
      await read(
        base +
          '?search=' +
          created.serviceId +
          '&status=ACTIVE&eligibility=eligible&category=' +
          category.id,
      ),
    ).total,
    1,
  );
  assert.equal(
    data(await read(base + '?search=secondary&eligibility=ineligible')).total,
    1,
  );
  await read(base + '?page=1000').expect(400);
  await read(base + '?sort=licenseNumber').expect(400);
  assert.equal(data(await read(base + '/statistics')).unstaffed, 0);
  data(await lifecycle(path, 'status', { status: 'INACTIVE' }));
  assert.equal((await current()).activeAssignments, 1);
  assert.equal((await current()).deliverable, false);
  const archivedCategoryVersion = (await categoryCurrent()).version;
  const activateVersion = (await current()).version;
  const concurrent = await Promise.all([
    lifecycle(
      taxonomy + '/' + category.id,
      'archive',
      {},
      archivedCategoryVersion,
    ),
    lifecycle(path, 'status', { status: 'ACTIVE' }, activateVersion),
  ]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 409]);
  if (concurrent[0].status === 200) {
    const row = data(await read(taxonomy + '?scope=archived')).rows[0];
    data(
      await lifecycle(taxonomy + '/' + category.id, 'restore', {}, row.version),
    );
    assert.equal((await current()).status, 'INACTIVE');
    const restored = await categoryCurrent();
    data(
      await write(taxonomy + '/' + category.id, {
        version: restored.version,
        details: { name: restored.name, status: 'ACTIVE' },
      }),
    );
  } else data(await lifecycle(path, 'status', { status: 'INACTIVE' }));
  data(await lifecycle(path, 'archive'));
  assert.equal((await assign()).status, 404);
  assert.equal(data(await read(base + '?scope=archived')).total, 1);
  assert.equal(data(await read(base + '/statistics')).current, 1);
  data(await lifecycle(path, 'restore'));
  assert.equal((await current()).serviceId, created.serviceId);
  assert.equal((await current()).status, 'INACTIVE');
  assert.equal((await current()).published, false);
  assert.equal(
    (await assignmentsRead()).rows.filter(({ status }) => status === 'ACTIVE')
      .length,
    0,
  );
  const timeline = await current(path + '/activity');
  for (const eventType of [
    'CATALOG_ACTIVATED',
    'CATALOG_REVOKED',
    'CATALOG_REASSIGNED',
    'CATALOG_ARCHIVED',
    'CATALOG_RESTORED',
  ])
    assert(timeline.rows.some((row) => row.eventType === eventType));
  assert(!JSON.stringify(timeline).includes(marker));
  assert(
    !JSON.stringify(
      await AuditLog.find({
        resourceType: { $in: ['DOCTOR_SERVICE', 'HEALTHCARE_SERVICE'] },
      }).lean(),
    ).includes(marker),
  );

  // Make a matching deliverable service sort after two pages of ineligible rows.
  await HealthcareService.collection.insertMany(
    Array.from({ length: 21 }, (_, index) => ({
      name: 'Synthetic paged row ' + String(index).padStart(2, '0'),
      serviceId: 'MH-S-' + (900000 + index),
      categoryId: new mongoose.Types.ObjectId(category.id),
      description: 'Synthetic pagination',
      durationMinutes: 20,
      status: 'INACTIVE',
    })),
  );
  data(await lifecycle(otherPath, 'status', { status: 'ACTIVE' }));
  const availableVersion = (await current(otherPath)).version;
  const licenseVersion = (await doctorRow()).version;
  const changedLicense = { ...profile, licenseNumber: marker + '-race' };
  const [attemptedAssignment, invalidation] = await Promise.all([
    lifecycle(otherPath, 'assign', { doctorId }, availableVersion),
    write(doctorPath + '/profile', {
      version: licenseVersion,
      confirmLicenseChange: true,
      details: changedLicense,
    }),
  ]);
  assert([200, 409].includes(attemptedAssignment.status));
  if (invalidation.status === 409)
    data(
      await write(doctorPath + '/profile', {
        version: (await doctorRow()).version,
        confirmLicenseChange: true,
        details: changedLicense,
      }),
    );
  else data(invalidation);
  assert.equal((await current(otherPath)).deliverable, false);
  await review();
  if (attemptedAssignment.status !== 200)
    data(await lifecycle(otherPath, 'assign', { doctorId }));
  const filtered = data(await read(base + '?eligibility=eligible'));
  assert.deepEqual(
    filtered.rows.map(({ serviceId }) => serviceId),
    [other.serviceId],
  );
  assert.equal(data(await read(base + '?page=2')).rows.length, 3);
  const stillActive = await DoctorService.countDocuments({ status: 'ACTIVE' });
  data(await lifecycle(doctorPath, 'archive', {}, (await doctorRow()).version));
  assert.equal(
    (await lifecycle(otherPath, 'assign', { doctorId })).status,
    404,
  );
  data(await lifecycle(doctorPath, 'restore', {}, (await doctorRow()).version));
  assert.equal(
    await DoctorService.countDocuments({ status: 'ACTIVE' }),
    stillActive - 1,
  );
  if (browserEnabled) {
    await review();
    await operational('ACTIVE');
    now += 30_000;
    await withRecordBrowser(auth, (browser) =>
      serviceBrowser(browser, {
        username: 'fixture.admin',
        password,
        code: adminTotp.generate({ timestamp: now }),
      }),
    );
    await withRecordBrowser(auth, (browser) =>
      serviceGuardsBrowser(browser, {
        password,
        doctor: account,
        servicePath: otherPath,
        doctorPath,
        nextAdminCode: () => {
          now += 30_000;
          return adminTotp.generate({ timestamp: now });
        },
        nextDoctorCode: () => {
          now += 30_000;
          return account.totp.generate({ timestamp: now });
        },
        dropIndex: () =>
          DoctorService.collection.dropIndex('unique_active_doctor_service'),
        restoreIndex: () => installCatalogIndexes(db),
      }),
    );
  }
  console.log(
    'Service management integration passed: MFA, readiness, versions, assignment eligibility, audit rollback, lifecycle races, and pre-pagination eligibility filtering.',
  );
} finally {
  assert.equal(mongoose.connection.name, dbName);
  assert(dbName.startsWith('manito_service_management_test_'));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
