import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { registrationLegalVersions } from '@manito/shared';
import { createApp } from '../src/app.js';
import { createLoginRoutes } from '../src/auth/login.js';
import { configureRegistration } from '../src/auth/registration/runtime.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';
import { DuplicateReview } from '../src/patients/models.js';
import { parseEnv } from '../src/config/env.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  ADMIN_LOCAL_PASSWORD_LOGIN: 'true',
  LOGIN_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  GUARDIAN_REVIEW_ENABLED: 'true',
  AUTH_ACCOUNT_RATE_LIMIT: '30',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
});
assert.throws(
  () => parseEnv({ ...env, MONGODB_URI: 'mongodb+srv://example.test/' }),
  /GUARDIAN_REVIEW_ENABLED/,
);
const password = 'synthetic guardian passphrase';
const adminPassword = 'synthetic administrator passphrase';
const mobile = '09170000958';
const dependent = {
  firstName: 'Synthetic',
  lastName: 'Dependent',
  dateOfBirth: '2017-05-01',
};

try {
  await mongoose.connect(env.MONGODB_URI, {
    dbName: `manito_guardian_test_${randomUUID().replaceAll('-', '')}`,
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 3000,
  });
  const registration = await configureRegistration(env, mongoose.connection);
  await provisionFirstAdministrator(
    {
      username: 'guardian.admin',
      password: adminPassword,
      confirmation: adminPassword,
    },
    { localOnly: true },
  );
  const app = createApp({
    auth: {
      origin: env.CLIENT_URL,
      registration,
      sessions: sessionMiddleware(
        env,
        createMongoSessionStore(mongoose.connection, env),
      ),
      login: await createLoginRoutes({ env }),
    },
  });
  const guardian = request.agent(app);
  const admin = request.agent(app);
  const url = (path) => '/api/auth' + path;
  const post = async (agent, path, body) => {
    const csrf = (await agent.get(url('/csrf')).expect(200)).body.data
      .csrfToken;
    return agent
      .post(url(path))
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send(body);
  };
  await guardian.get(url('/patient/profiles')).expect(401);
  const registrationResponse = await post(guardian, '/register', {
    submissionId: randomUUID(),
    mode: 'guardian',
    mobileNumber: mobile,
    password,
    patient: dependent,
    guardian: {
      firstName: 'Synthetic',
      lastName: 'Guardian',
      dateOfBirth: '1980-01-01',
    },
    relationship: 'legal',
    authority: true,
    privacy: true,
    terms: true,
    privacyVersion: registrationLegalVersions.privacy,
    termsVersion: registrationLegalVersions.terms,
    address: {
      province: 'fixture-province-a',
      municipality: 'fixture-town-a',
      barangay: 'fixture-village-a',
    },
  });
  assert.equal(registrationResponse.status, 201);
  const { challengeId } = registrationResponse.body.data;
  const code = (
    await post(guardian, '/registration/simulation', { challengeId })
  ).body.data.code;
  assert.equal(
    (await post(guardian, '/verification/check', { challengeId, code })).status,
    200,
  );
  const activation = await post(guardian, '/login', {
    identifier: mobile,
    password,
  });
  assert.equal(activation.status, 200);
  const accountId = activation.body.data.user.id;
  assert.equal(await PatientProfile.countDocuments({ accountId }), 0);
  assert.equal(
    (
      await post(admin, '/login', {
        identifier: 'guardian.admin',
        password: adminPassword,
      })
    ).status,
    200,
  );

  assert.equal((await post(admin, '/admin/patients', {})).status, 403);
  assert.equal(
    (await post(admin, '/admin/patient-account-links', {})).status,
    403,
  );
  assert.equal((await post(admin, '/register', {})).status, 403);
  assert.equal((await post(admin, '/verification/check', {})).status, 403);
  assert.equal(await PatientProfile.countDocuments(), 1);

  const pending = await GuardianRelationship.findOne({
    guardianAccountId: accountId,
  });
  const dependentId = String(pending.dependentPatientProfileId);
  const review = '/admin/guardian-relationships';
  const profiles = '/patient/profiles';
  await guardian.get(url(review)).expect(403);
  await admin.get(url(profiles)).expect(403);
  await guardian.get(url(profiles + '/' + dependentId)).expect(404);
  assert.deepEqual((await guardian.get(url(profiles))).body.data, []);
  const approve = {
    confirmed: true,
    verificationConfirmed: true,
    approvedScopes: ['ADMINISTRATIVE_PROFILE'],
    currentPassword: adminPassword,
  };
  const action = review + '/' + pending.id + '/approve';
  assert.equal((await post(guardian, action, approve)).status, 403);
  const adminCsrf = (await admin.get(url('/csrf')).expect(200)).body.data
    .csrfToken;
  const concurrent = (path, body) =>
    admin
      .post(url(path))
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send(body);
  const approvals = await Promise.all([
    concurrent(action, approve),
    concurrent(action, approve),
  ]);
  assert.deepEqual(approvals.map((entry) => entry.status).sort(), [200, 409]);
  assert.equal(
    approvals.find((entry) => entry.status === 200).body.data.status,
    'APPROVED',
  );
  const list = await admin.get(url(review + '?search=synth')).expect(200);
  assert.equal(list.body.data.rows.length, 1);
  const selected = await post(
    guardian,
    profiles + '/' + dependentId + '/select',
    {},
  );
  assert.equal(selected.status, 200);
  assert.deepEqual(selected.body.data.approvedScopes, [
    'ADMINISTRATIVE_PROFILE',
  ]);
  assert.equal((await guardian.get(url('/me'))).body.data.user.id, accountId);
  await guardian
    .get(url(profiles + '/' + new mongoose.Types.ObjectId()))
    .expect(404);
  await PatientProfile.updateOne(
    { _id: dependentId },
    { $set: { dateOfBirth: '2000-01-01' } },
  );
  await guardian.get(url(profiles + '/' + dependentId)).expect(404);
  await PatientProfile.updateOne(
    { _id: dependentId },
    { $set: { dateOfBirth: dependent.dateOfBirth } },
  );
  const revokePath = review + '/' + pending.id + '/revoke';
  const revokeBody = {
    confirmed: true,
    currentPassword: adminPassword,
    reason: 'AUTHORITY_CHANGED',
  };
  const revocations = await Promise.all([
    concurrent(revokePath, revokeBody),
    concurrent(revokePath, revokeBody),
  ]);
  assert.deepEqual(revocations.map((entry) => entry.status).sort(), [200, 409]);
  await guardian.get(url(profiles + '/' + dependentId)).expect(404);
  assert.equal(await PatientProfile.countDocuments({ _id: dependentId }), 1);
  const input = {
    ...dependent,
    submissionId: randomUUID(),
    relationshipType: 'legalGuardian',
    requestedScopes: ['ADMINISTRATIVE_PROFILE'],
    authorityConfirmed: true,
  };
  const requestPath = '/patient/guardian-relationships';
  assert.equal(
    (await post(guardian, requestPath, { ...input, status: 'APPROVED' }))
      .status,
    400,
  );
  const newRequest = await post(guardian, requestPath, input);
  assert.equal(newRequest.status, 201);
  assert.equal((await post(guardian, requestPath, input)).status, 409);
  const newRow = await GuardianRelationship.findById(newRequest.body.data.id);
  assert.equal(
    (
      await post(admin, review + '/' + newRow.id + '/reject', {
        confirmed: true,
        currentPassword: adminPassword,
        reason: 'INSUFFICIENT_VERIFICATION',
      })
    ).status,
    200,
  );
  await guardian
    .get(url(profiles + '/' + newRow.dependentPatientProfileId))
    .expect(404);
  const states = await guardian.get(url(requestPath)).expect(200);
  assert(
    states.body.data.rows.every(
      (row) => !row.profile && !row.reviewReason && !row.revocationReason,
    ),
  );
  assert.equal(
    await AuditLog.countDocuments({ eventType: 'GUARDIAN_APPROVED' }),
    1,
  );
  assert.equal(
    await AuditLog.countDocuments({ eventType: 'GUARDIAN_REVOKED' }),
    1,
  );
  assert.equal(await User.countDocuments({ role: 'PATIENT' }), 1);
  const other = request.agent(app);
  const adultRegistration = await post(other, '/register', {
    mode: 'self',
    submissionId: randomUUID(),
    patient: {
      firstName: 'Separate',
      lastName: 'Profile',
      dateOfBirth: '1980-01-01',
    },
    mobileNumber: '09170000959',
    password,
    privacy: true,
    terms: true,
    privacyVersion: registrationLegalVersions.privacy,
    termsVersion: registrationLegalVersions.terms,
    address: {
      province: 'fixture-province-a',
      municipality: 'fixture-town-a',
      barangay: 'fixture-village-a',
    },
  });
  assert.equal(adultRegistration.status, 201);
  assert.equal(
    await PatientProfile.countDocuments({ firstName: 'Separate' }),
    0,
  );
  const adultChallenge = adultRegistration.body.data.challengeId;
  const adultCode = await post(other, '/registration/simulation', {
    challengeId: adultChallenge,
  });
  assert.equal(
    (
      await post(other, '/verification/check', {
        challengeId: adultChallenge,
        code: adultCode.body.data.code,
      })
    ).status,
    200,
  );
  const otherAccount = await User.findOne({ firstName: 'Separate' });
  const otherProfile = await PatientProfile.findOne({
    accountId: otherAccount._id,
  });
  assert.match(otherProfile.patientId, /^MH-[0-9]{6,}$/);
  await guardian.get(url(profiles + '/' + otherProfile.id)).expect(404);
  assert.equal(
    (await post(other, '/login', { identifier: '09170000959', password }))
      .status,
    200,
  );
  const own = await other
    .get(url(profiles + '/' + otherProfile.id))
    .expect(200);
  assert.equal(own.body.data.kind, 'own');
  await other.get(url(profiles + '/' + dependentId)).expect(404);
  const directory = '/admin/patients';
  const record = directory + '/' + otherProfile.patientId;
  await request(app).get(url(directory)).expect(401);
  await other.get(url(directory)).expect(403);
  const stats = (await admin.get(url(directory + '/statistics')).expect(200))
    .body.data;
  assert.equal(stats.total, 3);
  assert.equal(stats.active, 3);
  assert.equal(stats.newThisMonth, 3);
  assert.equal(
    (await admin.get(url(directory + '?page=999')).expect(200)).body.data.page,
    1,
  );
  for (const search of ['  separate prof  ', otherProfile.patientId]) {
    const found = await post(admin, directory + '/search', {
      search,
      sort: 'id',
      size: '10',
    });
    assert.equal(found.status, 200);
    assert.equal(found.body.data.rows[0].patientId, otherProfile.patientId);
    assert.equal(found.body.data.total, 1);
  }
  assert.equal(
    (await post(admin, directory + '/search', { search: '.*' })).body.data
      .total,
    0,
  );
  assert.equal(
    (await post(admin, directory + '/search', { source: 'WALK_IN' })).status,
    400,
  );
  assert.equal(
    (await post(admin, directory + '/search', { representation: 'GUARDIAN' }))
      .body.data.total,
    2,
  );
  const details = (await admin.get(url(record)).expect(200)).body.data;
  assert.equal(details.account.mobileVerified, true);
  assert.deepEqual(details.guardian, []);
  assert(
    !('passwordHash' in details) &&
      !('accountId' in details) &&
      !('clinical' in details),
  );
  const patch = {
    version: details.version,
    reason: 'ADMINISTRATIVE_CORRECTION',
    currentPassword: adminPassword,
    profile: {
      firstName: 'Séparate',
      lastName: 'Profile',
      dateOfBirth: '1980-01-01',
      mobileNumber: '09170000960',
      address: details.address,
    },
  };
  const write = (method, path, data) =>
    admin[method](url(path))
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', adminCsrf)
      .send(data);
  await admin.patch(url(record)).send(patch).expect(403);
  await write('patch', record, {
    ...patch,
    profile: { ...patch.profile, patientId: 'MH-999999' },
  }).expect(400);
  await write('patch', record, {
    ...patch,
    profile: {
      ...patch.profile,
      address: { ...details.address, barangay: 'bad' },
    },
  }).expect(400);
  const edited = (await write('patch', record, patch).expect(200)).body.data;
  assert.equal(edited.firstName, 'Séparate');
  assert.equal(
    (await User.findById(otherAccount.id)).mobileNumber,
    otherAccount.mobileNumber,
  );
  assert.equal(
    await mongoose.connection.db
      .collection('patient_demographic_corrections')
      .countDocuments({ patientProfileId: otherProfile._id }),
    1,
  );
  await write('patch', record, patch).expect(409);
  const transition = {
    version: edited.version,
    reason: 'ADMINISTRATIVE_CORRECTION',
    currentPassword: adminPassword,
  };
  const archived = (
    await write('post', record + '/archive', transition).expect(200)
  ).body.data;
  assert.equal(
    (await post(admin, directory + '/search', { status: 'ARCHIVED' })).body.data
      .total,
    1,
  );
  const restored = (
    await write('post', record + '/restore', {
      ...transition,
      version: archived.version,
    }).expect(200)
  ).body.data;
  assert.equal(restored.patientId, otherProfile.patientId);
  assert.equal(restored.status, 'ACTIVE');
  const events = (await admin.get(url(record + '/activity')).expect(200)).body
    .data;
  for (const name of [
    'PATIENT_PROFILE_CREATED',
    'PATIENT_IDENTIFIER_ASSIGNED',
    'PATIENT_PROFILE_UPDATED',
    'PATIENT_PROFILE_ARCHIVED',
    'PATIENT_PROFILE_RESTORED',
  ])
    assert(events.some((event) => event.eventType === name));
  const duplicate = await DuplicateReview.create({
    patientProfileId: otherProfile._id,
    candidateProfileId: dependentId,
    requestedBy: otherAccount._id,
    status: 'FURTHER_REVIEW_REQUIRED',
  });
  const duplicatePath = '/admin/patient-duplicates';
  assert.equal(
    (await admin.get(url(duplicatePath)).expect(200)).body.data[0].patient
      .patientId,
    otherProfile.patientId,
  );
  await write('post', duplicatePath + '/' + duplicate.id + '/review', {
    status: 'DISTINCT_PATIENT_CONFIRMED',
    reason: 'IDENTITY_REVIEW',
    currentPassword: adminPassword,
  }).expect(200);
  assert.equal(await PatientProfile.countDocuments(), 3);
  console.log(
    'Administrator directory integration passed: verified enrollment, scoped projections, statistics, search, editing, conflict handling, review, history and archive/restore.',
  );
  await User.updateOne(
    { _id: otherAccount.id },
    { $set: { status: 'SUSPENDED' } },
  );
  await other.get(url(profiles + '/' + otherProfile.id)).expect(401);
  await other.get(url(directory)).expect(401);
  console.log(
    'Guardian integration passed: registration, OTP, scoped review/switching, adult restriction, revocation, duplicate request, rejection, and protected projections.',
  );
} finally {
  await mongoose.disconnect();
}
