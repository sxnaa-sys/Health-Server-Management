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
  password: 'example8',
  confirmation: 'example8',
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
    AUTH_ACCOUNT_RATE_LIMIT: '40',
    AUTH_IP_RATE_LIMIT: '200',
    // Exercise multiple MFA enrollment and login flows inside one test window.
    STAFF_MFA_ACCOUNT_ATTEMPTS: '20',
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
    apiRequestLimit: 500,
  });
  const browser = request.agent(app);
  const csrfByAgent = new WeakMap();
  const getCsrf = async (agent) => {
    if (!csrfByAgent.has(agent)) {
      const token = (await agent.get('/api/auth/csrf').expect(200)).body.data
        .csrfToken;
      csrfByAgent.set(agent, token);
    }
    return csrfByAgent.get(agent);
  };
  const post = async (path, payload, csrf) => {
    const token = csrf ?? (await getCsrf(browser));
    const response = await browser
      .post('/api/auth' + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', token)
      .send(payload);
    if (
      [
        '/login',
        '/logout',
        '/mfa/verify',
        '/mfa/recovery',
        '/mfa/enrollment/confirm',
        '/mfa/replace/confirm',
      ].includes(path)
    )
      csrfByAgent.delete(browser);
    return response;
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
  let token = new URLSearchParams(
    new URL(invite.body.data.link).hash.slice(1),
  ).get('invite');
  const listing = await browser.get('/api/auth/staff/invitations').expect(200);
  assert(!JSON.stringify(listing.body).includes(token));
  assert.equal(listing.body.data[0].status, 'INVITED');
  assert.equal(listing.body.data[0].createdAt !== undefined, true);
  assert.equal(listing.body.data[0].expiresAt !== undefined, true);
  assert.equal(listing.body.data[0].regenerationCount, 0);
  const invitationCollection =
    mongoose.connection.db.collection('staff_invitations');
  const originalInvitation = await invitationCollection.findOne({
    _id: invite.body.data.id,
  });
  await invitationCollection.updateOne(
    { _id: invite.body.data.id },
    { $set: { expiresAt: new Date(timestamp - 1) } },
  );
  const expiredList = await browser
    .get('/api/auth/staff/invitations')
    .expect(200);
  assert.equal(expiredList.body.data[0].status, 'EXPIRED');
  assert.equal(expiredList.body.data[0].canRegenerate, true);
  timestamp += 5 * 60_000;
  const staleMfa = await post('/staff/invitations/regenerate', {
    id: invite.body.data.id,
    version: 0,
  });
  assert.equal(staleMfa.status, 403);
  assert.equal(staleMfa.body.error.code, 'MFA_REQUIRED');
  await browser.get('/api/auth/mfa/status').expect(401);
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal((await passwordLogin()).status, 200);
  timestamp += 30_000;
  assert.equal(
    (await post('/mfa/verify', { code: totp.generate({ timestamp }) })).status,
    200,
  );
  const regenerated = await post('/staff/invitations/regenerate', {
    id: invite.body.data.id,
    version: 0,
  });
  assert.equal(regenerated.status, 200);
  assert.equal(regenerated.body.data.simulation, true);
  token = new URLSearchParams(
    new URL(regenerated.body.data.link).hash.slice(1),
  ).get('invite');
  assert.notEqual(
    token,
    new URLSearchParams(new URL(invite.body.data.link).hash.slice(1)).get(
      'invite',
    ),
  );
  const updatedInvitation = await invitationCollection.findOne({
    _id: invite.body.data.id,
  });
  assert.notEqual(updatedInvitation.digest, originalInvitation.digest);
  assert.equal(updatedInvitation.input.username, 'fixture.doctor');
  assert.equal(updatedInvitation.input.firstName, 'Synthetic');
  assert.equal(updatedInvitation.input.lastName, 'Doctor');
  assert.equal(
    updatedInvitation.createdAt.getTime(),
    originalInvitation.createdAt.getTime(),
  );
  assert.equal(updatedInvitation.regenerationCount, 1);
  const refreshedList = await browser
    .get('/api/auth/staff/invitations')
    .expect(200);
  assert(!JSON.stringify(refreshedList.body).includes(token));
  assert.equal(refreshedList.body.data[0].status, 'INVITED');
  assert.equal(refreshedList.body.data[0].canRegenerate, true);
  const staleVersion = await post('/staff/invitations/regenerate', {
    id: invite.body.data.id,
    version: 0,
  });
  assert.equal(staleVersion.status, 409);
  assert.equal(staleVersion.body.error.code, 'INVITATION_UNAVAILABLE');
  const oldToken = new URLSearchParams(
    new URL(invite.body.data.link).hash.slice(1),
  ).get('invite');
  const recipient = request.agent(app);
  const outsider = request.agent(app);
  const otherPost = async (agent, path, payload, expected, csrf) => {
    const token = csrf ?? (await getCsrf(agent));
    const response = await agent
      .post('/api/auth' + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', token)
      .send(payload)
      .expect(expected);
    if (
      [
        '/login',
        '/logout',
        '/mfa/verify',
        '/mfa/recovery',
        '/mfa/enrollment/confirm',
        '/mfa/replace/confirm',
        '/staff/invitations/accept',
      ].includes(path)
    )
      csrfByAgent.delete(agent);
    return response;
  };
  const outsiderCsrf = await getCsrf(outsider);
  const outsiderPost = (path, payload, expected) =>
    otherPost(outsider, path, payload, expected, outsiderCsrf);
  const unauthorizedRegeneration = await outsiderPost(
    '/staff/invitations/regenerate',
    { id: invite.body.data.id, version: 0 },
    401,
  );
  assert.equal(
    unauthorizedRegeneration.body.error.code,
    'AUTHENTICATION_REQUIRED',
  );
  await recipient.get('/api/auth/staff/invitations').expect(401);
  const doctorPassword = 'Doctor18';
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
  const invalid = await outsiderPost(
    '/staff/invitations/accept',
    { token: 'invalid-token', password: doctorPassword },
    404,
  );
  assert.equal(invalid.body.error.code, 'INVITATION_INVALID');
  const invalidated = await otherPost(
    recipient,
    '/staff/invitations/accept',
    { token: oldToken, password: doctorPassword },
    404,
  );
  assert.equal(invalidated.body.error.code, 'INVITATION_INVALID');
  assert.equal(await User.countDocuments({ username: 'fixture.doctor' }), 0);
  await otherPost(
    recipient,
    '/staff/invitations/accept',
    { token, password: doctorPassword },
    200,
  );
  const replay = await outsiderPost(
    '/staff/invitations/accept',
    { token, password: doctorPassword },
    409,
  );
  assert.equal(replay.body.error.code, 'INVITATION_USED');
  const accepted = await User.findOne({ username: 'fixture.doctor' }).lean();
  assert.equal(accepted.status, 'PENDING_SETUP');
  assert.equal(await User.countDocuments({ username: 'fixture.doctor' }), 1);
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
  await otherPost(
    recipient,
    '/security/password',
    {
      currentPassword: doctorPassword,
      newPassword: 'doctor28',
      confirmed: true,
    },
    400,
  );
  await recipient.get('/api/auth/staff/invitations').expect(403);
  await recipient.get('/api/auth/patient/profiles').expect(403);
  await recipient.get('/api/auth/admin/guardian-relationships').expect(403);
  await recipient.get('/api/auth/admin/patients').expect(403);
  await recipient.get('/api/auth/admin/patients/statistics').expect(403);
  const ownDoctorProfile = await recipient
    .get('/api/auth/doctor/profile')
    .expect(200);
  assert.equal(ownDoctorProfile.body.data, null);

  const concurrentInvite = await post('/staff/invitations', {
    ...invitationForm,
    username: 'race.doctor',
  });
  assert.equal(concurrentInvite.status, 200);
  const concurrentToken = new URLSearchParams(
    new URL(concurrentInvite.body.data.link).hash.slice(1),
  ).get('invite');
  const concurrentRecipient = request.agent(app);
  const concurrentCsrf = await getCsrf(concurrentRecipient);
  const acceptRequest = concurrentRecipient
    .post('/api/auth/staff/invitations/accept')
    .set('Origin', env.CLIENT_URL)
    .set('X-CSRF-Token', concurrentCsrf)
    .send({ token: concurrentToken, password: doctorPassword });
  const [regenerationRace, acceptanceRace] = await Promise.all([
    post('/staff/invitations/regenerate', {
      id: concurrentInvite.body.data.id,
      version: 0,
    }),
    acceptRequest,
  ]);
  assert([200, 409].includes(regenerationRace.status));
  assert([200, 404].includes(acceptanceRace.status));
  if (regenerationRace.status === 200) {
    assert.equal(acceptanceRace.status, 404);
    const replacementToken = new URLSearchParams(
      new URL(regenerationRace.body.data.link).hash.slice(1),
    ).get('invite');
    await otherPost(
      concurrentRecipient,
      '/staff/invitations/accept',
      { token: replacementToken, password: doctorPassword },
      200,
      concurrentCsrf,
    );
  } else {
    assert.equal(acceptanceRace.status, 200);
  }
  assert.equal(await User.countDocuments({ username: 'race.doctor' }), 1);
  const acceptedRegeneration = await post('/staff/invitations/regenerate', {
    id: concurrentInvite.body.data.id,
    version: 0,
  });
  assert.equal(acceptedRegeneration.status, 409);

  const boundedInvite = await post('/staff/invitations', {
    ...invitationForm,
    username: 'bounded.doctor',
  });
  assert.equal(boundedInvite.status, 200);
  for (const version of [0, 1, 2]) {
    const rotation = await post('/staff/invitations/regenerate', {
      id: boundedInvite.body.data.id,
      version,
    });
    assert.equal(rotation.status, 200);
  }
  const cappedRotation = await post('/staff/invitations/regenerate', {
    id: boundedInvite.body.data.id,
    version: 3,
  });
  assert.equal(cappedRotation.status, 409);
  assert.equal(cappedRotation.body.error.code, 'INVITATION_REGENERATION_LIMIT');

  const cappedId = boundedInvite.body.data.id;
  assert.equal(
    (await post('/staff/invitations/revoke', { id: cappedId })).status,
    204,
  );
  const revoked = await invitationCollection.findOne({ _id: cappedId });
  assert.equal(revoked.status, 'REVOKED');
  assert.equal(revoked.digest, undefined);
  assert.equal(
    (
      await post('/staff/invitations', {
        ...invitationForm,
        username: 'bounded.doctor',
      })
    ).status,
    200,
  );

  const simultaneousInvite = await post('/staff/invitations', {
    ...invitationForm,
    username: 'simultaneous.doctor',
  });
  assert.equal(simultaneousInvite.status, 200);
  const simultaneousResults = await Promise.all([
    post('/staff/invitations/regenerate', {
      id: simultaneousInvite.body.data.id,
      version: 0,
    }),
    post('/staff/invitations/regenerate', {
      id: simultaneousInvite.body.data.id,
      version: 0,
    }),
  ]);
  assert.deepEqual(
    simultaneousResults.map(({ status }) => status).sort(),
    [200, 409],
  );
  const simultaneousRow = await invitationCollection.findOne({
    _id: simultaneousInvite.body.data.id,
  });
  assert.equal(simultaneousRow.regenerationCount, 1);

  const duplicateInvite = await post('/staff/invitations', {
    ...invitationForm,
    username: 'occupied.doctor',
  });
  assert.equal(duplicateInvite.status, 200);
  await User.create({
    username: 'occupied.doctor',
    role: 'DOCTOR',
    status: 'PENDING_SETUP',
    firstName: 'Synthetic',
    lastName: 'Existing',
    passwordHash: await hashPassword('Existing18'),
  });
  const duplicateAccountRotation = await post('/staff/invitations/regenerate', {
    id: duplicateInvite.body.data.id,
    version: 0,
  });
  assert.equal(duplicateAccountRotation.status, 409);
  assert.equal(await User.countDocuments({ username: 'occupied.doctor' }), 1);

  const invitationAudits = await AuditLog.find({
    eventType: {
      $in: [
        'DOCTOR_INVITATIONS_VIEWED',
        'DOCTOR_INVITATION_LINK_REGENERATED',
        'DOCTOR_INVITATION_REVOKED',
        'DOCTOR_INVITATION_ACCEPTED',
      ],
    },
  }).lean();
  const auditText = JSON.stringify(invitationAudits);
  for (const secret of [token, oldToken, concurrentToken])
    assert.equal(auditText.includes(secret), false);
  assert.equal(auditText.includes(`${env.CLIENT_URL}/staff/setup`), false);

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
  await outsiderPost(
    '/staff/invitations/accept',
    { token: revokedToken, password: doctorPassword },
    404,
  );
  const doctorId = doctorLogin.body.data.user.id;
  const lifecycle = { id: doctorId, confirmed: true, reason: 'ACCESS_REVIEW' };
  timestamp += 16 * 60_000;
  assert.equal((await post('/logout', {})).status, 204);
  assert.equal((await passwordLogin()).status, 200);
  assert.equal(
    (await post('/mfa/verify', { code: totp.generate({ timestamp }) })).status,
    200,
  );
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
  await outsiderPost(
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
  const localCsrf = await getCsrf(localAdmin);
  await otherPost(
    localAdmin,
    '/staff/invitations',
    localInvitation,
    403,
    localCsrf,
  );
  const passwordOnlyInvitation = await otherPost(
    localAdmin,
    '/staff/invitations',
    { ...localInvitation, currentPassword: localAdminPassword },
    400,
    localCsrf,
  );
  assert.equal(passwordOnlyInvitation.body.error.code, 'INVALID_REQUEST');
  const secondPasswordOnlyInvitation = await otherPost(
    localAdmin,
    '/staff/invitations',
    {
      ...localInvitation,
      username: 'SECOND.DOCTOR',
    },
    403,
    localCsrf,
  );
  assert.equal(secondPasswordOnlyInvitation.body.error.code, 'MFA_REQUIRED');
  assert.equal(
    await mongoose.connection.db
      .collection('staff_invitations')
      .countDocuments({ 'input.username': 'second.doctor' }),
    0,
  );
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
  const expiry = await outsiderPost(
    '/staff/invitations/accept',
    { token: expiredToken, password: doctorPassword },
    410,
  );
  assert.equal(expiry.body.error.code, 'INVITATION_EXPIRED');
  const newAdminPassword = 'changed8';
  const changePassword = {
    currentPassword: input.password,
    newPassword: newAdminPassword,
    confirmed: true,
  };
  const changeCsrf = await getCsrf(browser);
  assert.equal(
    (await post('/security/password', changePassword, changeCsrf)).status,
    403,
  );
  timestamp += 30_000;
  assert.equal(
    (
      await post(
        '/security/password',
        {
          ...changePassword,
          code: newAuthenticator.generate({ timestamp }),
        },
        changeCsrf,
      )
    ).status,
    204,
  );
  await browser.get('/api/auth/me').expect(401);
  const updatedAdmin = await User.findById(admin.id).select('+passwordHash');
  assert(await verifyPassword(updatedAdmin.passwordHash, newAdminPassword));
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
