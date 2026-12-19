import { restoreLegacyGuardianDraft } from './legacy-guardian-fixture.js';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { configureRegistration } from '../src/auth/registration/runtime.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import {
  User,
  PatientProfile,
  GuardianRelationship,
  VerificationChallenge,
  AuditLog,
} from '../src/auth/models.js';
import { registrationLegalVersions } from '@manito/shared';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = `manito_health_registration_test_${randomBytes(6).toString('hex')}`;
const origin = 'http://localhost:5173';
const random = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: `mongodb://127.0.0.1:${port}/`,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  REGISTRATION_ENABLED: 'true',
  SESSION_SECRET: random(),
  OTP_PROVIDER: 'simulation',
  OTP_HMAC_SECRET: random(),
});
await mongoose.connect(env.MONGODB_URI, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 3000,
});
const addresses = {
  region: '0500000000',
  province: '0500500000',
  municipality: '0500511000',
  barangay: '0500511001',
};
const birth = '1990-04-21';
const input = (mobileNumber) => ({
  mode: 'self',
  submissionId: randomUUID(),
  patient: { firstName: 'Niña', lastName: 'Halimbawa', dateOfBirth: birth },
  address: addresses,
  mobileNumber,
  password: 'Patient8',
  privacy: true,
  terms: true,
  privacyVersion: registrationLegalVersions.privacy,
  termsVersion: registrationLegalVersions.terms,
});
try {
  const registration = await configureRegistration(env, mongoose.connection);
  const sessions = sessionMiddleware(
    env,
    createMongoSessionStore(mongoose.connection, env),
  );
  const app = createApp({ auth: { registration, sessions, origin } });
  const client = request.agent(app);
  const other = request.agent(app);
  const bootstrap = (agent) =>
    agent.get('/api/auth/registration').set('Origin', origin).expect(200);
  const post = (agent, token, path, data) =>
    agent
      .post('/api/auth' + path)
      .set('Origin', origin)
      .set('X-CSRF-Token', token)
      .send(data);
  const initial = await bootstrap(client);
  const csrf = initial.body.data.csrfToken;
  const otherCsrf = (await bootstrap(other)).body.data.csrfToken;
  assert.equal(initial.body.data.status, 'EMPTY');
  await client
    .post('/api/auth/register')
    .send(input('09170000321'))
    .expect(403);
  await post(client, otherCsrf, '/register', input('09170000321')).expect(403);
  for (const bad of [
    { role: 'ADMIN' },
    { privacy: false },
    { password: 'patient8' },
    { password: 'Pass8' },
    {
      patient: {
        firstName: 'Demo',
        lastName: 'Child',
        dateOfBirth: '2020-01-01',
      },
    },
    { address: { ...addresses, barangay: '1380601001' } },
    { mobileNumber: { $ne: null } },
  ]) {
    await post(client, csrf, '/register', {
      ...input('09170000321'),
      ...bad,
    }).expect(400);
  }
  const reg = input('09170000321');
  const started = await post(client, csrf, '/register', reg).expect(201);
  const draft = started.body.data;
  assert.equal(draft.status, 'PENDING');
  assert(!started.text.includes(reg.password));
  assert(!Object.hasOwn(draft, 'code'));
  assert.equal(await User.countDocuments(), 0);
  const retry = await post(client, csrf, '/register', reg).expect(200);
  assert.equal(retry.body.data.challengeId, draft.challengeId);
  await post(other, otherCsrf, '/register', input('09170000321')).expect(409);
  await post(other, otherCsrf, '/registration/simulation', {
    challengeId: draft.challengeId,
  }).expect(404);
  await post(client, csrf, '/verification/resend', {}).expect(429);
  const resumed = (await bootstrap(client)).body.data;
  assert.equal(resumed.challengeId, draft.challengeId);
  const delivery = await post(client, csrf, '/registration/simulation', {
    challengeId: draft.challengeId,
  }).expect(200);
  const code = delivery.body.data.code;
  assert.match(code, /^[0-9]{6}$/);
  const raw = await VerificationChallenge.collection.findOne({
    challengeId: draft.challengeId,
  });
  assert(!Object.hasOwn(raw, 'code'));
  assert.match(raw.codeDigest, /^[0-9a-f]{64}$/);
  await post(client, csrf, '/verification/check', {
    challengeId: draft.challengeId,
    code: code === '000000' ? '111111' : '000000',
  }).expect(400);
  const results = await Promise.all([
    post(client, csrf, '/verification/check', {
      challengeId: draft.challengeId,
      code,
    }),
    post(client, csrf, '/verification/check', {
      challengeId: draft.challengeId,
      code,
    }),
  ]);
  assert(
    results.some(
      ({ status, body }) => status === 200 && body.data.status === 'ACTIVE',
    ),
  );
  const finish = await post(client, csrf, '/verification/check', {
    challengeId: draft.challengeId,
    code,
  }).expect(200);
  assert.equal(finish.body.data.simulated, true);
  assert.equal(await User.countDocuments(), 1);
  assert.equal(await PatientProfile.countDocuments(), 1);
  const account = await User.findOne().select(
    '+passwordHash +registrationAcknowledgments +mobileVerificationProvider',
  );
  assert.equal(account.status, 'ACTIVE');
  assert.equal(account.mobileVerificationProvider, 'simulation');
  assert(account.mobileVerifiedAt instanceof Date);
  assert(!account.emailVerifiedAt);
  const personal = await PatientProfile.findOne({ accountId: account._id });
  assert.match(personal.patientId, /^MH-[0-9]{6,}$/);
  assert.equal(personal.registrationSource, 'ONLINE_SELF');
  assert.equal(String(personal.createdBy), account.id);
  assert.equal(finish.body.data.patientId, undefined);
  assert.equal(finish.body.data.candidates, undefined);
  assert.match(account.passwordHash, /^\$argon2id\$/);
  assert.equal(
    account.registrationAcknowledgments.privacy,
    registrationLegalVersions.privacy,
  );
  assert(
    !(
      await mongoose.connection.db.collection('auth_sessions').find().toArray()
    ).some((row) => JSON.stringify(row).includes('authenticatedAt')),
  );
  assert.equal(
    await AuditLog.countDocuments({ eventType: 'ACCOUNT_ACTIVATED' }),
    1,
  );

  const guardian = request.agent(app);
  const gcsrf = (await bootstrap(guardian)).body.data.csrfToken;
  const g = {
    ...input('09170000322'),
    mode: 'guardian',
    guardian: { firstName: 'Demo', lastName: 'Guardian', dateOfBirth: birth },
    patient: {
      firstName: 'Demo',
      lastName: 'Dependent',
      dateOfBirth: '2018-02-01',
    },
    relationship: 'legal',
    authority: true,
  };
  const retired = await post(guardian, gcsrf, '/register', g).expect(400);
  assert.equal(retired.body.error.code, 'ADULT_ACCOUNT_REQUIRED');
  assert.equal((await bootstrap(guardian)).body.data.status, 'EMPTY');
  const gd = await restoreLegacyGuardianDraft(
    guardian,
    (agent, path, values) => post(agent, gcsrf, path, values),
    g,
  );
  const gcode = (
    await post(guardian, gcsrf, '/registration/simulation', {
      challengeId: gd.challengeId,
    }).expect(200)
  ).body.data.code;
  await post(guardian, gcsrf, '/verification/check', {
    challengeId: gd.challengeId,
    code: gcode,
  }).expect(200);
  const relation = await GuardianRelationship.findOne();
  assert.equal(relation.status, 'PENDING_REVIEW');
  const dependent = await PatientProfile.findById(
    relation.dependentPatientProfileId,
  );
  assert.equal(dependent.accountId, undefined);
  assert.match(dependent.patientId, /^MH-[0-9]{6,}$/);
  assert.notEqual(dependent.patientId, personal.patientId);
  assert.equal(dependent.registrationSource, 'GUARDIAN_ASSISTED');
  assert.equal(String(dependent.createdBy), String(relation.guardianAccountId));
  assert.equal(await User.countDocuments(), 2);
  assert.equal(await PatientProfile.countDocuments(), 2);

  const correction = request.agent(app);
  const ctoken = (await bootstrap(correction)).body.data.csrfToken;
  const old = (
    await post(correction, ctoken, '/register', input('09170000323')).expect(
      201,
    )
  ).body.data;
  const reset = await post(
    correction,
    ctoken,
    '/registration/restart',
    {},
  ).expect(200);
  assert.notEqual(reset.body.data.csrfToken, ctoken);
  const nextToken = (await bootstrap(correction)).body.data.csrfToken;
  const corrected = (
    await post(correction, nextToken, '/register', input('09170000324')).expect(
      201,
    )
  ).body.data;
  assert.notEqual(old.challengeId, corrected.challengeId);
  await post(correction, nextToken, '/verification/check', {
    challengeId: old.challengeId,
    code: '000000',
  }).expect(409);
  await VerificationChallenge.collection.updateOne(
    { challengeId: corrected.challengeId },
    { $set: { resendAvailableAt: new Date(Date.now() - 1000) } },
  );
  const replacement = (
    await post(correction, nextToken, '/verification/resend', {}).expect(200)
  ).body.data;
  assert.notEqual(replacement.challengeId, corrected.challengeId);
  await post(correction, nextToken, '/registration/simulation', {
    challengeId: corrected.challengeId,
  }).expect(404);
  const replacementCode = (
    await post(correction, nextToken, '/registration/simulation', {
      challengeId: replacement.challengeId,
    }).expect(200)
  ).body.data.code;
  const incorrect = replacementCode === '000000' ? '111111' : '000000';
  for (let attempt = 0; attempt < 5; attempt++)
    await post(correction, nextToken, '/verification/check', {
      challengeId: replacement.challengeId,
      code: incorrect,
    }).expect(400);
  const locked = await post(correction, nextToken, '/verification/check', {
    challengeId: replacement.challengeId,
    code: replacementCode,
  }).expect(400);
  assert.equal(locked.body.error.code, 'ATTEMPT_LIMIT');
  await VerificationChallenge.collection.updateOne(
    { challengeId: replacement.challengeId },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  const expired = await post(correction, nextToken, '/verification/check', {
    challengeId: replacement.challengeId,
    code: replacementCode,
  }).expect(409);
  assert.equal(expired.body.error.code, 'VERIFICATION_EXPIRED');
  const expiredGuardian = request.agent(app);
  const expiredCsrf = (await bootstrap(expiredGuardian)).body.data.csrfToken;
  const expiredInput = {
    ...g,
    submissionId: randomUUID(),
    mobileNumber: '09170000329',
  };
  const older = await restoreLegacyGuardianDraft(
    expiredGuardian,
    (agent, path, values) => post(agent, expiredCsrf, path, values),
    expiredInput,
  );
  const oldCode = (
    await post(expiredGuardian, expiredCsrf, '/registration/simulation', {
      challengeId: older.challengeId,
    })
  ).body.data.code;
  await mongoose.connection.db
    .collection('pending_registrations')
    .updateOne(
      { submissionId: expiredInput.submissionId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
  const expiredLegacy = await post(
    expiredGuardian,
    expiredCsrf,
    '/verification/check',
    { challengeId: older.challengeId, code: oldCode },
  ).expect(409);
  assert.equal(expiredLegacy.body.error.code, 'REGISTRATION_EXPIRED');
  assert.equal(await User.countDocuments(), 2);
  console.log(
    'Registration integration passed: adult, guardian, cookie and CSRF isolation, duplicate submission, single activation, resend cooldown, restart, and secure storage.',
  );
} finally {
  await mongoose.disconnect();
}
