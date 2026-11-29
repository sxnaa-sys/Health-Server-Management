import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLoginRoutes } from '../src/auth/login.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { AuditLog, User } from '../src/auth/models.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(Number.isInteger(port) && port >= 1024 && port <= 65535);

const input = {
  username: 'Synthetic.Admin',
  password: 'synthetic administrator passphrase',
  confirmation: 'synthetic administrator passphrase',
};

try {
  await mongoose.connect(`mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`, {
    dbName: `manito_staff_test_${randomUUID().replaceAll('-', '')}`,
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 2000,
  });
  await installAuthIndexes(mongoose.connection.db, { staff: true });
  await User.create({
    role: 'PATIENT',
    status: 'PENDING_VERIFICATION',
    firstName: 'Synthetic',
    lastName: 'Patient',
    email: 'duplicate@example.test',
    mobileNumber: '09170000007',
    passwordHash: await hashPassword(input.password),
  });
  const outcomes = await Promise.allSettled([
    provisionFirstAdministrator(input),
    provisionFirstAdministrator({
      ...input,
      username: 'another-admin',
    }),
  ]);
  assert.equal(
    outcomes.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  assert.equal(await User.countDocuments({ role: 'ADMIN' }), 1);
  const admin = await User.findOne({ role: 'ADMIN' }).select(
    '+passwordHash +mfaEnabled',
  );
  assert.equal(admin.status, 'PENDING_SETUP');
  assert.equal(admin.mfaEnabled, false);
  assert.equal(admin.emailVerifiedAt, undefined);
  assert.equal(await verifyPassword(admin.passwordHash, input.password), true);
  assert.equal(
    await AuditLog.countDocuments({
      eventType: 'ADMIN_PROVISIONED',
      targetReference: admin.id,
    }),
    1,
  );
  const key = () => randomBytes(32).toString('base64url');
  const env = parseEnv({
    NODE_ENV: 'development',
    MONGODB_DB_NAME: 'manito_health_registration_dev',
    MONGODB_URI: `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`,
    REGISTRATION_ENABLED: 'true',
    OTP_PROVIDER: 'simulation',
    LOGIN_ENABLED: 'true',
    STAFF_MFA_ENABLED: 'true',
    ADMIN_LOCAL_PASSWORD_LOGIN: 'true',
    // Exercise multiple MFA enrollment and login flows inside one test window.
    STAFF_MFA_ACCOUNT_ATTEMPTS: '18',
    SESSION_SECRET: key(),
    OTP_HMAC_SECRET: key(),
    STAFF_MFA_ENCRYPTION_KEY: key(),
    STAFF_RECOVERY_KEY: key(),
    STAFF_INVITATION_KEY: key(),
  });
  let timestamp = Date.now();
  const app = createApp({
    auth: {
      origin: env.CLIENT_URL,
      sessions: sessionMiddleware(
        env,
        createMongoSessionStore(mongoose.connection, env),
      ),
      login: await createLoginRoutes({ env, clock: () => timestamp }),
    },
  });
  const browser = request.agent(app);
  const post = async (path, payload) => {
    const csrf = (await browser.get('/api/auth/csrf').expect(200)).body.data
      .csrfToken;
    return browser
      .post('/api/auth' + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send(payload);
  };
  const passwordLogin = () =>
    post('/login', { identifier: admin.username, password: input.password });
  const login = await passwordLogin();
  assert.equal(login.status, 200);
  assert.equal(login.body.data.authenticationState, 'MFA_ENROLLMENT_REQUIRED');
  await browser.get('/api/auth/me').expect(401);
  const enrollment = await post('/mfa/enrollment/start', {});
  assert.equal(enrollment.status, 200);
  const totp = new TOTP({
    secret: Secret.fromBase32(enrollment.body.data.secret),
  });
  const code = totp.generate({ timestamp });
  const confirm = await post('/mfa/enrollment/confirm', { code });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.data.user.role, 'ADMIN');
  assert.equal(confirm.body.data.user.emailVerified, false);
  const recovery = confirm.body.data.recoveryCodes[0];
  const me = await browser.get('/api/auth/me').expect(200);
  assert.equal(me.body.data.recoveryCodes, undefined);
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal(
    (await passwordLogin()).body.data.authenticationState,
    'MFA_VERIFICATION_REQUIRED',
  );
  assert.equal((await post('/mfa/verify', { code })).status, 401);
  timestamp += 30_000;
  assert.equal(
    (await post('/mfa/verify', { code: totp.generate({ timestamp }) })).status,
    200,
  );
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal((await passwordLogin()).status, 200);
  assert.equal((await post('/mfa/recovery', { code: recovery })).status, 200);
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal((await passwordLogin()).status, 200);
  assert.equal((await post('/mfa/recovery', { code: recovery })).status, 401);
  timestamp += 5 * 60_000;
  await browser.get('/api/auth/mfa/status').expect(401);
  assert.equal((await passwordLogin()).status, 200);
  assert.equal(
    (await post('/mfa/verify', { code: totp.generate({ timestamp }) })).status,
    200,
  );
  const invitationForm = {
    username: 'Fixture.Doctor',
    firstName: 'Synthetic',
    lastName: 'Doctor',
  };
  const invite = await post('/staff/invitations', invitationForm);
  assert.equal(invite.status, 200);
  assert.equal(invite.body.data.simulation, true);
  const token = new URLSearchParams(
    new URL(invite.body.data.link).hash.slice(1),
  ).get('invite');
  const listing = await browser.get('/api/auth/staff/invitations').expect(200);
  assert(!JSON.stringify(listing.body).includes(token));
  const recipient = request.agent(app);
  const outsider = request.agent(app);
  const otherPost = async (agent, path, payload, expected) => {
    const csrf = (await agent.get('/api/auth/csrf').expect(200)).body.data
      .csrfToken;
    return agent
      .post('/api/auth' + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send(payload)
      .expect(expected);
  };
  await recipient.get('/api/auth/staff/invitations').expect(401);
  const doctorPassword = 'synthetic doctor passphrase';
  const sameSession = await post('/staff/invitations/accept', {
    token,
    password: doctorPassword,
  });
  assert.equal(sameSession.status, 409);
  assert.equal(sameSession.body.error.code, 'INVITATION_ACTIVE_SESSION');
  const short = await otherPost(
    recipient,
    '/staff/invitations/accept',
    { token, password: 'short' },
    422,
  );
  assert.equal(short.body.error.code, 'INVITATION_PASSWORD_INVALID');
  const invalid = await otherPost(
    outsider,
    '/staff/invitations/accept',
    { token: 'invalid-token', password: doctorPassword },
    404,
  );
  assert.equal(invalid.body.error.code, 'INVITATION_INVALID');
  assert.equal(await User.countDocuments({ username: 'fixture.doctor' }), 0);
  await otherPost(
    recipient,
    '/staff/invitations/accept',
    { token, password: doctorPassword },
    200,
  );
  const replay = await otherPost(
    outsider,
    '/staff/invitations/accept',
    { token, password: doctorPassword },
    409,
  );
  assert.equal(replay.body.error.code, 'INVITATION_USED');
  const accepted = await User.findOne({ username: 'fixture.doctor' }).lean();
  assert.equal(accepted.status, 'PENDING_SETUP');
  const doctorEnrollment = await otherPost(
    recipient,
    '/mfa/enrollment/start',
    {},
    200,
  );
  const retryEnrollment = await otherPost(
    recipient,
    '/mfa/enrollment/start',
    {},
    200,
  );
  assert.deepEqual(doctorEnrollment.body.data, retryEnrollment.body.data);
  const doctorTotp = new TOTP({
    secret: Secret.fromBase32(doctorEnrollment.body.data.secret),
  });
  const doctor = await otherPost(
    recipient,
    '/mfa/enrollment/confirm',
    { code: doctorTotp.generate({ timestamp }) },
    200,
  );
  assert.equal(doctor.body.data.authenticationState, 'DOCTOR_SETUP_COMPLETE');
  assert.equal(doctor.body.data.recoveryCodes.length, 10);
  assert.equal(
    await User.countDocuments({ _id: accepted._id, status: 'ACTIVE' }),
    1,
  );
  await recipient.get('/api/auth/me').expect(401);
  await otherPost(
    recipient,
    '/login',
    { identifier: 'FIXTURE.DOCTOR', password: doctorPassword },
    200,
  );
  // The next TOTP step is within the existing one-step clock tolerance.
  const doctorLogin = await otherPost(
    recipient,
    '/mfa/verify',
    { code: doctorTotp.generate({ timestamp: timestamp + 30_000 }) },
    200,
  );
  assert.equal(doctorLogin.body.data.user.role, 'DOCTOR');
  assert.equal(doctorLogin.body.data.user.emailVerified, false);
  await recipient.get('/api/auth/me').expect(200);
  await recipient.get('/api/auth/staff/invitations').expect(403);
  await recipient.get('/api/auth/patient/profiles').expect(403);
  await recipient.get('/api/auth/admin/guardian-relationships').expect(403);
  await recipient.get('/api/auth/admin/patients').expect(403);
  await recipient.get('/api/auth/admin/patients/statistics').expect(403);
  const ownDoctorProfile = await recipient
    .get('/api/auth/doctor/profile')
    .expect(200);
  assert.equal(ownDoctorProfile.body.data, null);
  assert.equal((await post('/staff/invitations', invitationForm)).status, 409);
  const revocable = await post('/staff/invitations', {
    ...invitationForm,
    username: 'revoked.doctor',
  });
  assert.equal(revocable.status, 200);
  assert.equal(
    (await post('/staff/invitations/revoke', { id: revocable.body.data.id }))
      .status,
    204,
  );
  const revokedToken = new URLSearchParams(
    new URL(revocable.body.data.link).hash.slice(1),
  ).get('invite');
  await otherPost(
    outsider,
    '/staff/invitations/accept',
    { token: revokedToken, password: doctorPassword },
    404,
  );
  const doctorId = doctorLogin.body.data.user.id;
  const lifecycle = { id: doctorId, confirmed: true, reason: 'ACCESS_REVIEW' };
  const accounts = await browser
    .get('/api/auth/staff/accounts?role=DOCTOR')
    .expect(200);
  assert.equal(accounts.body.data[0]._id, doctorId);
  assert.deepEqual(Object.keys(accounts.body.data[0]).sort(), [
    '_id',
    'firstName',
    'lastName',
    'role',
    'status',
    'username',
  ]);
  assert.equal(
    (await post('/staff/accounts/suspend', { ...lifecycle, id: admin.id }))
      .status,
    409,
  );
  assert.equal((await post('/staff/accounts/suspend', lifecycle)).status, 204);
  await recipient.get('/api/auth/me').expect(401);
  await otherPost(
    outsider,
    '/login',
    { identifier: invitationForm.username, password: doctorPassword },
    401,
  );
  assert.equal(
    (await post('/staff/accounts/reactivate', lifecycle)).status,
    204,
  );
  await recipient.get('/api/auth/me').expect(401);
  const audit = await browser.get('/api/auth/staff/audit').expect(200);
  assert(
    audit.body.data.some(
      ({ eventType }) => eventType === 'ACCOUNT_REACTIVATED',
    ),
  );
  timestamp += 30_000;
  const regeneration = await post('/mfa/recovery/regenerate', {
    password: input.password,
    code: totp.generate({ timestamp }),
    confirmed: true,
  });
  assert.equal(regeneration.status, 200);
  assert.equal(regeneration.body.data.recoveryCodes.length, 10);
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal((await passwordLogin()).status, 200);
  assert.equal(
    (await post('/mfa/recovery', { code: confirm.body.data.recoveryCodes[1] }))
      .status,
    401,
  );
  assert.equal(
    (
      await post('/mfa/recovery', {
        code: regeneration.body.data.recoveryCodes[0],
      })
    ).status,
    200,
  );
  timestamp += 30_000;
  const setup = await post('/mfa/replace/start', {
    password: input.password,
    code: totp.generate({ timestamp }),
    confirmed: true,
  });
  assert.equal(setup.status, 200);
  await browser.get('/api/auth/me').expect(200);
  const newAuthenticator = new TOTP({
    secret: Secret.fromBase32(setup.body.data.secret),
  });
  const replaced = await post('/mfa/replace/confirm', {
    code: newAuthenticator.generate({ timestamp }),
  });
  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.data.recoveryCodes.length, 10);
  await browser.get('/api/auth/me').expect(401);
  assert.equal((await passwordLogin()).status, 200);
  timestamp += 30_000;
  const fresh = newAuthenticator.generate({ timestamp });
  const prior = totp.generate({ timestamp });
  if (prior !== fresh)
    assert.equal((await post('/mfa/verify', { code: prior })).status, 401);
  assert.equal((await post('/mfa/verify', { code: fresh })).status, 200);
  const localAdminPassword = 'local test password';
  await User.create({
    username: 'local.admin',
    role: 'ADMIN',
    status: 'ACTIVE',
    adminLocalOnly: true,
    passwordHash: await hashPassword(localAdminPassword),
  });
  const localAdmin = request.agent(app);
  await otherPost(
    localAdmin,
    '/login',
    { identifier: 'LOCAL.ADMIN', password: localAdminPassword },
    200,
  );
  const users = await localAdmin
    .get('/api/auth/staff/accounts?role=PATIENT')
    .expect(200);
  assert.equal(users.body.data[0].role, 'PATIENT');
  const localInvitation = { ...invitationForm, username: 'Second.Doctor' };
  await otherPost(localAdmin, '/staff/invitations', localInvitation, 403);
  await otherPost(
    localAdmin,
    '/staff/invitations',
    { ...localInvitation, currentPassword: localAdminPassword },
    200,
  );
  await otherPost(
    localAdmin,
    '/staff/invitations',
    {
      ...localInvitation,
      username: 'SECOND.DOCTOR',
      currentPassword: localAdminPassword,
    },
    409,
  );
  const invitationRecord = await mongoose.connection.db
    .collection('staff_invitations')
    .findOne({ 'input.username': 'second.doctor' });
  assert.equal(invitationRecord.input.currentPassword, undefined);
  const expired = await post('/staff/invitations', {
    ...invitationForm,
    username: 'expired.doctor',
  });
  assert.equal(expired.status, 200);
  const expiredToken = new URLSearchParams(
    new URL(expired.body.data.link).hash.slice(1),
  ).get('invite');
  await mongoose.connection.db
    .collection('staff_invitations')
    .updateOne(
      { _id: expired.body.data.id },
      { $set: { expiresAt: new Date(timestamp - 1) } },
    );
  const expiry = await otherPost(
    outsider,
    '/staff/invitations/accept',
    { token: expiredToken, password: doctorPassword },
    410,
  );
  assert.equal(expiry.body.error.code, 'INVITATION_EXPIRED');
  console.log(
    'Invitation error paths passed: active session, weak password, invalid, used, revoked and expired links.',
  );
  console.log(
    'Local Administrator management passed: scoped account listing, password proof, case-insensitive reservation, and safe storage.',
  );
  console.log(
    'Authenticator rotation passed: pending state preserved access, new proof rotated MFA and sessions, and fresh login required.',
  );
  console.log(
    'Recovery replacement integration passed: old unused codes invalidated; new code accepted.',
  );
  console.log(
    'Staff lifecycle integration passed: minimal listing, protected Administrator, suspension, revocation, reactivation and administrative audit projection.',
  );
  console.log(
    'Doctor invitation integration passed: authorized creation, link secrecy, single use, MFA activation, role isolation and revocation.',
  );
  console.log(
    'Staff MFA HTTP integration passed: pre-auth isolation, activation, current/account secrecy, TOTP replay rejection, recovery consumption and challenge expiry.',
  );
  console.log(
    'Staff bootstrap integration passed: single concurrent initial admin, verified hash, pending MFA, and audit persistence.',
  );
} finally {
  await mongoose.disconnect();
}
