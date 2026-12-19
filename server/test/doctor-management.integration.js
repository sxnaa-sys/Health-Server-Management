import { installServiceAccessIndexes } from '../src/service-access/indexes.js';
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
import { AuditLog, DoctorProfile, User } from '../src/auth/models.js';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import {
  doctorManagementBrowser,
  specialtyManagementBrowser,
} from './doctor-management.browser.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName =
  'manito_doctor_management_test_' + randomUUID().replaceAll('-', '');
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
const base = '/admin/doctors';
const taxonomy = '/admin/specialties';
const password = 'Doctors8';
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
  const doctor = await invite('fixture.doctor', 'Synthetic', 'Legacy');
  await read(base, doctor.agent).expect(403);
  assert.equal(
    (await write(base + '/' + doctor.id + '/reveal', {}, doctor.agent)).status,
    403,
  );
  const legacy = await DoctorProfile.create({
    accountId: doctor.id,
    displayName: 'Synthetic Legacy',
  });
  const path = base + '/' + doctor.id;
  const missing = await catalogReadiness(db);
  assert.equal(missing.doctorWritesReady, false);
  assert.equal(data(await read(base + '/readiness')).doctorWritesReady, false);
  assert.deepEqual(await catalogReadiness(db), missing);
  const specialtyInput = { code: 'FIXTURE_GENERAL', name: 'Synthetic general' };
  const blocked = await write(taxonomy, specialtyInput);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.body.error.code, 'CATALOG_INDEXES_REQUIRED');
  await read('/me').expect(200);
  await read('/admin/patients').expect(200);
  data(await read(base));
  await db.collection('doctor_specialties').createIndex({ code: 1 });
  assert(
    (await catalogReadiness(db)).issues.some(
      ({ issue }) => issue === 'CONFLICT',
    ),
  );
  const duplicates = await db
    .collection('doctor_specialties')
    .insertMany([
      { code: 'SYNTHETIC_DUPLICATE' },
      { code: 'SYNTHETIC_DUPLICATE' },
    ]);
  assert(
    (await catalogReadiness(db, { scan: true })).issues.some(
      ({ issue }) => issue === 'DUPLICATES',
    ),
  );
  await db
    .collection('doctor_specialties')
    .deleteMany({ _id: { $in: Object.values(duplicates.insertedIds) } });
  await db.collection('doctor_specialties').dropIndex('code_1');
  await installCatalogIndexes(db);
  await installServiceAccessIndexes(db);
  assert.equal((await catalogReadiness(db, { scan: true })).ready, true);
  data(await write(taxonomy, specialtyInput));
  assert.equal((await write(taxonomy, specialtyInput)).status, 409);
  let specialty = data(await read(taxonomy)).rows[0];
  assert.equal(specialty.status, 'INACTIVE');
  data(
    await write(taxonomy + '/' + specialty._id, {
      version: specialty.version,
      details: {
        name: specialty.name,
        description: specialty.description,
        status: 'ACTIVE',
      },
    }),
  );
  specialty = data(await read(taxonomy)).rows[0];
  assert.equal(specialty.status, 'ACTIVE');
  assert.equal(
    data(await read(base + '?search=legacy&completeness=incomplete')).total,
    1,
  );
  await read(base + '?sort=licenseNumber').expect(400);
  await read(base + '?page=1000').expect(400);
  await read(base + '?search%5Bunexpected%5D=x').expect(400);
  assert.deepEqual(data(await read(base + '/statistics')), {
    total: 1,
    active: 0,
    pending: 0,
    incomplete: 1,
  });

  const initial = data(await read(path));
  assert.equal(initial.profile._id, legacy.id);
  const details = {
    displayName: 'Synthetic Legacy',
    professionalTitle: 'Synthetic title',
    primarySpecialtyId: specialty._id,
    licenseNumber: marker,
  };
  const profile = (body, version = initial.profile.version) =>
    write(path + '/profile', { version, details: body });
  assert.equal(
    (await profile({ ...details, accountId: doctor.id })).status,
    400,
  );
  assert.equal(
    (
      await profile({
        ...details,
        additionalSpecialtyIds: [specialty._id.toUpperCase()],
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await profile({
        ...details,
        primarySpecialtyId: new mongoose.Types.ObjectId().toString(),
      })
    ).status,
    404,
  );
  data(
    await write(taxonomy, {
      code: 'FIXTURE_ARCHIVED',
      name: 'Synthetic archived specialty',
    }),
  );
  const historical = data(await read(taxonomy + '?search=FIXTURE_ARCHIVED'))
    .rows[0];
  data(
    await write(taxonomy + '/' + historical._id + '/archive', {
      version: historical.version,
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  assert.equal(
    (await profile({ ...details, additionalSpecialtyIds: [historical._id] }))
      .status,
    404,
  );
  const archivedSpecialty = data(
    await read(taxonomy + '?scope=archived&search=FIXTURE_ARCHIVED'),
  ).rows[0];
  data(
    await write(taxonomy + '/' + historical._id + '/restore', {
      version: archivedSpecialty.version,
      confirmed: true,
      reason: 'OTHER',
    }),
  );
  assert.equal(
    data(await read(taxonomy + '?search=FIXTURE_ARCHIVED')).rows[0].status,
    'INACTIVE',
  );
  const restoredSpecialty = data(
    await read(taxonomy + '?search=FIXTURE_ARCHIVED'),
  ).rows[0];
  data(
    await write(taxonomy + '/' + historical._id, {
      version: restoredSpecialty.version,
      details: {
        name: restoredSpecialty.name,
        description: restoredSpecialty.description,
        status: 'ACTIVE',
      },
    }),
  );
  data(await profile(details));
  assert.equal((await profile(details)).status, 409);
  const current = async () => data(await read(path)).profile;
  const complete = await current();
  assert.equal(complete._id, legacy.id);
  assert.equal(complete.hasLicense, true);
  assert(!JSON.stringify(data(await read(path))).includes(marker));
  assert(!JSON.stringify(data(await read(base))).includes(marker));
  const revealed = await write(path + '/reveal', {});
  assert.equal(data(revealed).licenseNumber, marker);
  assert.equal(revealed.headers['cache-control'], 'no-store');
  const revealAudits = {
    eventType: 'CATALOG_LICENSE_REVEALED',
    targetReference: complete._id,
  };
  const beforeRevealFailure = await AuditLog.countDocuments(revealAudits);
  const append = AuditLog.create;
  try {
    AuditLog.create = function (...args) {
      if (args[0][0].eventType === revealAudits.eventType)
        throw new Error('Synthetic reveal audit write failure');
      return append.apply(this, args);
    };
    const denied = await write(path + '/reveal', {});
    assert.equal(denied.status, 404);
    assert.equal(denied.body.error.code, 'CATALOG_UNAVAILABLE');
    assert(!JSON.stringify(denied.body).includes(marker));
    assert.equal(
      await AuditLog.countDocuments(revealAudits),
      beforeRevealFailure,
    );
  } finally {
    AuditLog.create = append;
  }

  const mutate = async (action, body, version) =>
    write(path + '/' + action, {
      version: version ?? (await current()).version,
      confirmed: true,
      ...body,
    });
  const decision = (status, version) =>
    mutate(
      'verification',
      { decision: { status, notes: 'Synthetic restricted reason' } },
      version,
    );
  data(await decision('PENDING_REVIEW'));
  data(await decision('REJECTED'));
  data(await decision('PENDING_REVIEW'));
  const reviewedVersion = (await current()).version;
  data(await decision('VERIFIED', reviewedVersion));
  assert.equal((await decision('REJECTED', reviewedVersion)).status, 409);
  data(await mutate('operational-status', { status: 'ACTIVE' }));
  assert.equal(data(await read(path)).status, 'ACTIVE');
  let preview = data(await read(path + '/preview'));
  assert.equal(preview.eligible, true);
  assert.equal(preview.published, false);
  assert(!JSON.stringify(preview).includes(marker));
  const latestSpecialty = data(await read(taxonomy + '?search=FIXTURE_GENERAL'))
    .rows[0];
  data(
    await write(taxonomy + '/' + specialty._id, {
      version: latestSpecialty.version,
      details: { name: 'Synthetic edited specialty' },
    }),
  );
  assert.equal(
    (
      await mutate(
        'publication',
        { published: true, token: preview.token },
        preview.version,
      )
    ).status,
    409,
  );
  preview = data(await read(path + '/preview'));
  data(
    await mutate(
      'publication',
      { published: true, token: preview.token },
      preview.version,
    ),
  );
  assert.equal(data(await read(path + '/preview')).published, true);
  const sameVersion = (await current()).version;
  const races = await Promise.all([
    profile(
      {
        ...details,
        licenseNumber: undefined,
        professionalTitle: 'Synthetic title A',
      },
      sameVersion,
    ),
    profile(
      {
        ...details,
        licenseNumber: undefined,
        professionalTitle: 'Synthetic title B',
      },
      sameVersion,
    ),
  ]);
  assert.deepEqual(races.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(data(await read(path + '/preview')).published, false);
  data(
    await write(path + '/profile', {
      version: (await current()).version,
      confirmLicenseChange: true,
      details: { ...details, licenseNumber: marker + '-changed' },
    }),
  );
  assert.equal((await current()).verificationStatus, 'UNVERIFIED');
  const activity = data(await read(path + '/activity'));
  assert(
    activity.rows.some(
      ({ eventType }) => eventType === 'CATALOG_LICENSE_REVEALED',
    ),
  );
  assert(!JSON.stringify(activity).includes(marker));
  assert(
    !JSON.stringify(
      await AuditLog.find({ resourceType: 'DOCTOR_PROFILE' }).lean(),
    ).includes(marker),
  );
  await read(path + '/activity', doctor.agent).expect(403);

  data(await decision('PENDING_REVIEW'));
  data(await decision('VERIFIED'));
  preview = data(await read(path + '/preview'));
  data(
    await mutate(
      'publication',
      { published: true, token: preview.token },
      preview.version,
    ),
  );
  const actor2 = supertest.agent(createApp({ auth }));
  now += 330_000;
  assert.equal((await write(path + '/reveal', {})).status, 403);
  data(await adminLogin(actor2));
  data(
    await write(
      '/mfa/verify',
      { code: adminTotp.generate({ timestamp: now }) },
      actor2,
    ),
  );
  // Reset only the in-memory request limiter. Use the same MongoDB-backed sessions.
  app = actor2.app;
  admin.app = app;
  doctor.agent.app = app;
  data(
    await write(
      '/staff/accounts/suspend',
      { id: doctor.id, reason: 'ACCESS_REVIEW', confirmed: true },
      actor2,
    ),
    204,
  );
  await read('/me', doctor.agent).expect(401);
  data(
    await write(
      '/staff/accounts/reactivate',
      { id: doctor.id, reason: 'ACCESS_REVIEW', confirmed: true },
      actor2,
    ),
    204,
  );
  assert.equal(data(await read(path + '/preview')).approved, false);
  assert.equal((await current()).verificationStatus, 'VERIFIED');
  data(await mutate('archive', { reason: 'OTHER' }));
  assert.equal(data(await read(base)).total, 0);
  assert.equal(data(await read(base + '?scope=archived')).total, 1);
  data(await mutate('restore', { reason: 'OTHER' }));
  const restored = await current();
  assert.equal(restored._id, legacy.id);
  assert.equal(restored.operationalStatus, 'INACTIVE');
  assert.equal(restored.published, false);
  assert.equal(restored.verificationStatus, 'UNVERIFIED');

  // A second fixture population verifies stable paging without changing the earlier counts.
  await User.collection.insertMany(
    Array.from({ length: 21 }, (_, index) => ({
      role: 'DOCTOR',
      status: 'PENDING_SETUP',
      username: 'fixture.page.' + index,
      firstName: 'Fixture Page',
      lastName: 'Same name',
    })),
  );
  const firstPage = data(
    await read(base + '?search=Fixture%20Page&sort=name&page=1'),
  );
  const nextPage = data(
    await read(base + '?search=Fixture%20Page&sort=name&page=2'),
  );
  assert.equal(firstPage.total, 21);
  assert.equal(firstPage.rows.length, 20);
  assert.equal(nextPage.rows.length, 1);
  assert(!firstPage.rows.some(({ _id }) => _id === nextPage.rows[0]._id));
  assert.deepEqual(
    data(await read(base + '?search=Fixture%20Page&sort=name&page=1')).rows,
    firstPage.rows,
  );
  if (browserEnabled) {
    admin.app = actor2.app;
    const trainee = await invite(
      'fixture.trainee',
      'Synthetic',
      'Browser Legacy',
      actor2,
    );
    await DoctorProfile.create({
      accountId: trainee.id,
      displayName: 'Synthetic Browser Legacy',
    });
    const fixture = {
      password,
      trainee,
      clock: (ms = 30_000) => {
        now += ms;
        return adminTotp.generate({ timestamp: now });
      },
      doctorCode: () => trainee.totp.generate({ timestamp: now }),
    };
    await withRecordBrowser(auth, (browser) =>
      doctorManagementBrowser(browser, fixture),
    );
    await withRecordBrowser(auth, (browser) =>
      specialtyManagementBrowser(browser, fixture),
    );
  }
  console.log(
    'Doctor management integration passed: real staff MFA, index readiness, directory, legacy completion, reveal, review, publication, edit race, archive and restore.',
  );
} finally {
  assert.equal(mongoose.connection.name, dbName);
  assert(dbName.startsWith('manito_doctor_management_test_'));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
