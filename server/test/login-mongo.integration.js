import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { registrationLegalVersions } from '@manito/shared';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { configureRegistration } from '../src/auth/registration/runtime.js';
import { createLoginRoutes, eligiblePatient } from '../src/auth/login.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
  revokeAccountSessions,
} from '../src/auth/session.js';
import { User, AuditLog } from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const suffix = randomBytes(6).toString('hex');
const secret = () => randomBytes(32).toString('base64url');
const origin = 'http://localhost:5173';
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: `mongodb://127.0.0.1:${port}/`,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  OTP_PROVIDER: 'simulation',
  REGISTRATION_ENABLED: 'true',
  LOGIN_ENABLED: 'true',
  SESSION_SECRET: secret(),
  OTP_HMAC_SECRET: secret(),
});
await mongoose.connect(env.MONGODB_URI, {
  dbName: `manito_health_login_test_${suffix}`,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 3000,
});
let instant = Date.now();
try {
  const registration = await configureRegistration(env, mongoose.connection);
  const login = await createLoginRoutes({ env, clock: () => instant });
  const sessions = sessionMiddleware(
    env,
    createMongoSessionStore(mongoose.connection, env),
  );
  const app = createApp({ auth: { origin, sessions, registration, login } });
  const browser = request.agent(app);
  const post = (agent, token, path, body) =>
    agent
      .post('/api/auth' + path)
      .set('Origin', origin)
      .set('X-CSRF-Token', token)
      .send(body);
  const csrf = async (agent) =>
    (await agent.get('/api/auth/csrf').expect(200)).body.data.csrfToken;
  const credentials = {
    identifier: '0917 000 0961',
    password: 'fictional password for sign-in integration',
  };
  const initial = await browser.get('/api/auth/registration').expect(200);
  const preCookie = initial.headers['set-cookie'][0].split(';')[0];
  const signupCsrf = initial.body.data.csrfToken;
  const draft = (
    await post(browser, signupCsrf, '/register', {
      mode: 'self',
      submissionId: randomUUID(),
      mobileNumber: credentials.identifier,
      password: credentials.password,
      email: 'signed-in@example.invalid',
      patient: {
        firstName: 'Demo',
        lastName: 'Signed-in',
        dateOfBirth: '1990-01-01',
      },
      address: {
        province: 'fixture-province-a',
        municipality: 'fixture-town-a',
        barangay: 'fixture-village-a',
      },
      privacy: true,
      terms: true,
      privacyVersion: registrationLegalVersions.privacy,
      termsVersion: registrationLegalVersions.terms,
    }).expect(201)
  ).body.data;
  const code = (
    await post(browser, signupCsrf, '/registration/simulation', {
      challengeId: draft.challengeId,
    }).expect(200)
  ).body.data.code;
  await post(browser, signupCsrf, '/verification/check', {
    challengeId: draft.challengeId,
    code,
  }).expect(200);
  await browser.get('/api/auth/me').expect(401);
  await post(browser, 'wrong', '/login', credentials).expect(403);
  await post(browser, signupCsrf, '/login', {
    ...credentials,
    role: 'ADMIN',
  }).expect(400);
  const wrong = await post(browser, signupCsrf, '/login', {
    ...credentials,
    password: 'wrong',
  }).expect(401);
  const email = await post(browser, signupCsrf, '/login', {
    ...credentials,
    identifier: 'signed-in@example.invalid',
  }).expect(401);
  const unknown = await post(browser, signupCsrf, '/login', {
    ...credentials,
    identifier: '09170000969',
  }).expect(401);
  for (const response of [wrong, email, unknown])
    assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
  const active = await post(browser, signupCsrf, '/login', credentials).expect(
    200,
  );
  const cookie = active.headers['set-cookie'][0].split(';')[0];
  assert.notEqual(cookie, preCookie);
  assert.equal(active.body.data.user.role, 'PATIENT');
  assert.equal(active.body.data.user.displayName, 'Demo Signed-in');
  assert.equal(active.body.data.user.emailVerified, false);
  assert(!active.text.includes(credentials.password));
  assert(!active.text.includes('+639170000961'));
  await request(app).get('/api/auth/me').set('Cookie', preCookie).expect(401);
  const me = await browser.get('/api/auth/me').expect(200);
  assert.equal(me.headers['cache-control'], 'no-store');
  assert.deepEqual(me.body.data.user, active.body.data.user);
  const authToken = await csrf(browser);
  assert.notEqual(authToken, signupCsrf);
  await post(browser, signupCsrf, '/session/continue', {}).expect(403);
  instant += 600_000;
  const cont = (
    await post(browser, authToken, '/session/continue', {}).expect(200)
  ).body.data;
  assert.equal(
    cont.session.idleExpiresAt,
    active.body.data.session.idleExpiresAt + 600_000,
  );
  assert.equal(
    cont.session.absoluteExpiresAt,
    active.body.data.session.absoluteExpiresAt,
  );
  instant += 1_800_000;
  assert.equal(
    (await browser.get('/api/auth/me').expect(401)).body.error.code,
    'SESSION_EXPIRED',
  );
  const newLogin = await post(browser, authToken, '/login', credentials).expect(
    200,
  );
  const newCookie = newLogin.headers['set-cookie'][0].split(';')[0];
  assert.notEqual(newCookie, cookie);
  const logout = await post(browser, await csrf(browser), '/logout', {}).expect(
    204,
  );
  assert(logout.headers['set-cookie'][0].includes('Expires='));
  await request(app).get('/api/auth/me').set('Cookie', newCookie).expect(401);
  const patient = await User.findById(active.body.data.user.id).select(
    '+mobileVerificationProvider +securityVersion',
  );
  assert.equal(
    eligiblePatient(patient, { ...env, NODE_ENV: 'production' }),
    false,
  );

  await User.updateOne(
    { _id: patient.id },
    { $set: { emailVerifiedAt: new Date() } },
  );
  const viaEmail = await post(browser, await csrf(browser), '/login', {
    ...credentials,
    identifier: ' SIGNED-IN@EXAMPLE.INVALID ',
  }).expect(200);
  assert.equal(viaEmail.body.data.user.emailVerified, true);
  assert.equal(await revokeAccountSessions(patient.id, 0), true);
  await browser.get('/api/auth/me').expect(401);

  const staffAgent = request.agent(app);
  await User.create({
    role: 'DOCTOR',
    status: 'ACTIVE',
    firstName: 'Synthetic',
    lastName: 'Staff Test',
    mfaEnabled: true,
    mobileNumber: '09170000962',
    passwordHash: await hashPassword(credentials.password),
  });
  await post(staffAgent, await csrf(staffAgent), '/login', {
    ...credentials,
    identifier: '09170000962',
  }).expect(403);
  await staffAgent.get('/api/auth/me').expect(401);

  const abuse = request.agent(app);
  const abuseCsrf = await csrf(abuse);
  for (let n = 0; n < 8; n++)
    await post(abuse, abuseCsrf, '/login', {
      ...credentials,
      identifier: n % 2 ? '0917 000 0968' : '+639170000968',
    }).expect(401);
  const limited = await post(abuse, abuseCsrf, '/login', {
    ...credentials,
    identifier: '639170000968',
  }).expect(429);
  assert(Number(limited.headers['retry-after']) > 0);
  assert((await AuditLog.countDocuments({ eventType: 'AUTH_SUCCESS' })) >= 3);
  assert(
    (await AuditLog.countDocuments({ eventType: 'SESSION_REVOKED' })) >= 1,
  );
  console.log(
    'Login integration passed: registered patient, verified email, generic errors, rotation, restore, CSRF, continuation, expiry, logout, revocation, staff rejection and normalized rate limits.',
  );
} finally {
  await mongoose.disconnect();
}
