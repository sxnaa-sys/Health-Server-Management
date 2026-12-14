import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import request from 'supertest';
import { installAuthIndexes, inspectAuthIndexes } from '../src/auth/indexes.js';
import {
  User,
  PatientProfile,
  DoctorProfile,
  GuardianRelationship,
  VerificationChallenge,
  AuthRateCounter,
  AuditLog,
} from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
  establishSession,
  authenticate,
  revokeAccountSessions,
} from '../src/auth/session.js';
import { createVerificationService } from '../src/auth/verification.js';
import { createSimulationProvider } from '../src/auth/providers/simulation.js';
import {
  createRateLimiter,
  incrementRateCounter,
} from '../src/auth/rate-limit.js';
import { parseEnv } from '../src/config/env.js';
import { authRequestId } from '../src/auth/http.js';

// Only a local port and a generated test namespace are accepted. This test never reads .env.
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
  'Use a dedicated loopback MongoDB port.',
);
const dbName = `manito_health_test_${randomBytes(6).toString('hex')}`;
assert(/^manito_health_test_[a-f0-9]{12}$/.test(dbName));
const sessionSecret = randomBytes(32).toString('base64url');
const verificationSecret = randomBytes(32).toString('base64url');
const requestId = randomUUID();
await mongoose.connect(`mongodb://127.0.0.1:${port}/`, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 3000,
  maxPoolSize: 4,
});
let verified = 0;
function pass(name) {
  verified++;
  console.log(`PASS: ${name}`);
}
try {
  const { db } = mongoose.connection;
  await installAuthIndexes(db);
  const indexes = await inspectAuthIndexes(db);
  for (const { existing, planned } of indexes)
    for (const index of planned)
      assert(existing.some(({ name }) => name === index.name));
  assert(
    indexes
      .find(({ collection }) => collection === 'auth_sessions')
      .existing.some(
        ({ key, expireAfterSeconds }) =>
          key.expires === 1 && expireAfterSeconds === 0,
      ),
  );
  pass(
    'authentication and registration collection indexes installed in isolated MongoDB',
  );
  const passwordHash = await hashPassword('fictional test passphrase');
  const base = {
    firstName: 'Synthetic',
    lastName: 'Test',
    role: 'PATIENT',
    status: 'PENDING_VERIFICATION',
    passwordHash,
  };
  const user = await User.create({
    ...base,
    mobileNumber: '0917 100 0001',
    email: 'Demo+test@example.invalid',
  });
  await assert.rejects(
    User.create({ ...base, mobileNumber: '+639171000001' }),
    { code: 11000 },
  );
  await assert.rejects(
    User.create({
      ...base,
      mobileNumber: '09171000002',
      email: ' DEMO+test@EXAMPLE.INVALID ',
    }),
    { code: 11000 },
  );
  await User.create([
    { ...base, mobileNumber: '09171000002' },
    { ...base, mobileNumber: '09171000003' },
  ]);
  assert.equal((await User.findById(user.id).lean()).passwordHash, undefined);
  assert.equal(
    (await User.findById(user.id).select('+passwordHash')).passwordHash,
    passwordHash,
  );
  pass(
    'normalized account uniqueness, optional email, and hidden password projection',
  );
  const patient = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Dependent',
    dateOfBirth: '2015-02-28',
  });
  await PatientProfile.create({
    firstName: 'Another',
    lastName: 'Dependent',
    dateOfBirth: '2016-02-29',
  });
  await DoctorProfile.create({
    accountId: user.id,
    displayName: 'Fixture account reference',
  });
  await assert.rejects(
    DoctorProfile.create({ accountId: user.id, displayName: 'Duplicate' }),
    { code: 11000 },
  );
  const link = {
    guardianAccountId: user.id,
    dependentPatientProfileId: patient.id,
    relationshipType: 'legalGuardian',
  };
  await GuardianRelationship.create(link);
  await assert.rejects(
    GuardianRelationship.create({ ...link, status: 'APPROVED' }),
    { code: 11000 },
  );
  await GuardianRelationship.create({ ...link, status: 'REVOKED' });
  pass('profile identity and active guardian relationship uniqueness');
  const prod = parseEnv({
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://fixture.example.invalid/',
    SESSION_SECRET: sessionSecret,
    CLIENT_URL: 'https://fixture.example.invalid',
  });
  const store = createMongoSessionStore(mongoose.connection, prod);
  const app = express();
  app.set('trust proxy', 'loopback'); // Test harness alone simulates a trusted HTTPS terminator.
  app.use(authRequestId, sessionMiddleware(prod, store));
  await User.updateOne(
    { _id: user.id },
    { $set: { status: 'ACTIVE', mobileVerifiedAt: new Date() } },
  );
  app.post('/fixture/session', async (req, res) => {
    await establishSession(
      req,
      { id: user.id, role: 'PATIENT', status: 'ACTIVE', securityVersion: 0 },
      prod,
    );
    res.sendStatus(204);
  });
  app.get('/fixture/session', authenticate(), (req, res) =>
    res.json(req.principal),
  );
  const initialized = await request(app)
    .post('/fixture/session')
    .set('X-Forwarded-Proto', 'https')
    .expect(204);
  const cookie = initialized.headers['set-cookie'][0];
  assert.match(cookie, /Secure/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /Domain|Expires|Max-Age|PATIENT/);
  const storedSession = await db.collection('auth_sessions').findOne();
  assert(storedSession.expires instanceof Date);
  assert.equal(
    await AuditLog.countDocuments({ eventType: 'SESSION_CREATED' }),
    1,
  );
  assert(!JSON.stringify(storedSession).includes(passwordHash));
  await request(app)
    .get('/fixture/session')
    .set('Cookie', cookie.split(';')[0])
    .expect(200);
  assert.equal(await revokeAccountSessions(user.id, 0), true);
  assert.equal(await revokeAccountSessions(user.id, 0), false);
  await request(app)
    .get('/fixture/session')
    .set('Cookie', cookie.split(';')[0])
    .expect(401);
  pass(
    'persistent sessions, secure cookie, safe projection and atomic version revocation',
  );

  const counterKey = 'synthetic-concurrent-counter';
  let now = Date.now();
  await Promise.all(
    Array.from({ length: 12 }, () => incrementRateCounter(counterKey, 5, now)),
  );
  let count = await AuthRateCounter.collection.findOne({ _id: counterKey });
  assert.equal(count.count, 6);
  assert.equal(count.blockedUntil.getTime(), now + 2000);
  now += 2000;
  assert.equal(
    (await incrementRateCounter(counterKey, 5, now)).blockedUntil.getTime(),
    now + 4000,
  );
  now = count.resetAt.getTime();
  count = await incrementRateCounter(counterKey, 5, now);
  assert.equal(count.count, 1);
  pass('concurrent atomic rate counters, progressive delay and window expiry');

  // Request timestamps can be sampled in the opposite order from MongoDB writes.
  const ordered = Date.now();
  let tick = ordered + 1;
  const limiter = createRateLimiter({
    secret: verificationSecret,
    clock: () => tick,
    accountLimit: 2,
  });
  const attempt = () =>
    limiter.forBinding('accountSecurity', 'synthetic-ordered-guard');
  assert.deepEqual(await attempt(), { allowed: true, retryAfter: 0 });
  tick = ordered;
  assert.deepEqual(await attempt(), { allowed: true, retryAfter: 0 });
  tick = ordered + 2;
  assert.deepEqual(await attempt(), { allowed: false, retryAfter: 2 });
  assert.deepEqual(await attempt(), { allowed: false, retryAfter: 2 });
  pass(
    'out-of-order arrival preserves legitimate admissions and actual rate enforcement',
  );

  const delivery = new Map();
  let sequence = 40;
  let instant = Date.now();
  const provider = createSimulationProvider({
    environment: 'test',
    secret: verificationSecret,
    deliver: ({ challengeId, code }) => delivery.set(challengeId, code),
    generate: () => ++sequence,
  });
  const verifier = createVerificationService({
    provider,
    secret: verificationSecret,
    clock: () => instant,
  });
  const context = {
    purpose: 'PATIENT_REGISTRATION',
    subject: user.id,
    destination: '09171000001',
  };
  const siblings = await Promise.all([
    verifier.start(context, requestId),
    verifier.start(context, requestId),
  ]);
  assert.equal(siblings.filter(({ status }) => status === 'PENDING').length, 1);
  const first = siblings.find(({ status }) => status === 'PENDING');
  const attempt1 = {
    challengeId: first.challengeId,
    code: delivery.get(first.challengeId),
  };
  assert.match(attempt1.code, /^0000\d{2}$/);
  const raw = await VerificationChallenge.collection.findOne({
    challengeId: first.challengeId,
  });
  assert(
    raw.codeDigest &&
      !Object.hasOwn(raw, 'code') &&
      !Object.hasOwn(raw, 'destination'),
  );
  assert.equal(
    (await verifier.start(context, requestId)).status,
    'RESEND_COOLDOWN',
  );
  assert.equal(
    (
      await verifier.check(
        { ...context, purpose: 'PASSWORD_RECOVERY' },
        attempt1,
        requestId,
      )
    ).status,
    'VERIFICATION_FAILED',
  );
  assert.equal(
    (
      await verifier.check(
        { ...context, destination: '09171000002' },
        attempt1,
        requestId,
      )
    ).status,
    'VERIFICATION_FAILED',
  );
  assert.equal(
    (
      await verifier.check(
        { ...context, subject: 'b'.repeat(24) },
        attempt1,
        requestId,
      )
    ).status,
    'VERIFICATION_FAILED',
  );
  instant += 60_000;
  const replacement = await verifier.start(context, requestId);
  assert.equal(
    (await verifier.check(context, attempt1, requestId)).status,
    'VERIFICATION_FAILED',
  );
  const attempt2 = {
    challengeId: replacement.challengeId,
    code: delivery.get(replacement.challengeId),
  };
  const parallel = await Promise.all([
    verifier.check(context, attempt2, requestId),
    verifier.check(context, attempt2, requestId),
  ]);
  assert.deepEqual(parallel.map(({ status }) => status).sort(), [
    'VERIFICATION_FAILED',
    'VERIFIED',
  ]);
  assert.equal(
    (await verifier.check(context, attempt2, requestId)).status,
    'VERIFICATION_FAILED',
  );
  pass(
    'bound OTP, stable digits, cooldown, rotation, concurrent consume and replay rejection',
  );
  const brute = { ...context, subject: 'c'.repeat(24) };
  const challenge = await verifier.start(brute, requestId);
  const bad = { challengeId: challenge.challengeId, code: '999999' };
  await Promise.all(
    Array.from({ length: 5 }, () => verifier.check(brute, bad, requestId)),
  );
  assert.equal(
    (
      await verifier.check(
        brute,
        { ...bad, code: delivery.get(challenge.challengeId) },
        requestId,
      )
    ).status,
    'VERIFICATION_FAILED',
  );
  assert.equal(
    (
      await VerificationChallenge.collection.findOne({
        challengeId: challenge.challengeId,
      })
    ).attemptCount,
    5,
  );
  const stale = { ...context, subject: 'd'.repeat(24) };
  const expires = await verifier.start(stale, requestId);
  instant += 300_000;
  assert.equal(
    (
      await verifier.check(
        stale,
        {
          challengeId: expires.challengeId,
          code: delivery.get(expires.challengeId),
        },
        requestId,
      )
    ).status,
    'VERIFICATION_EXPIRED',
  );
  assert.equal(await AuditLog.countDocuments({ eventType: 'OTP_VERIFIED' }), 1);
  assert(
    !(await AuditLog.findOne({ eventType: 'OTP_VERIFIED' }).lean()).metadata
      .code,
  );
  pass(
    'five-attempt hard limit, logical expiry, and allowlisted audit persistence',
  );

  const twilio = {
    name: 'twilio',
    prepare: async () => ({ providerReference: 'VE' + 'a'.repeat(32) }),
    check: async () => true,
  };
  const mockLive = createVerificationService({
    provider: twilio,
    secret: verificationSecret,
    clock: () => instant,
  });
  const live = await mockLive.start(context, requestId);
  instant += 60_000;
  assert.equal(
    (
      await mockLive.start(
        { ...context, purpose: 'PASSWORD_RECOVERY' },
        requestId,
      )
    ).status,
    'RESEND_COOLDOWN',
  );
  assert.equal(
    (
      await mockLive.check(
        { ...context, purpose: 'PASSWORD_RECOVERY' },
        { challengeId: live.challengeId, code: '123456' },
        requestId,
      )
    ).status,
    'VERIFICATION_FAILED',
  );
  pass('Twilio recipient pinning across purposes using a mocked provider');
  console.log(`${verified} isolated MongoDB integration scenarios passed.`);
} finally {
  await mongoose.disconnect();
}
