import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import { inspectView, inspectRoutes } from './route-review.browser.js';
import { createApp } from '../src/app.js';
import { createLoginRoutes } from '../src/auth/login.js';
import { createRecoveryRoutes } from '../src/auth/recovery/routes.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { User } from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import { parseEnv } from '../src/config/env.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  ...(browserEnabled && { CLIENT_URL: browserOrigin }),
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  MONGODB_URI: `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`,
  LOGIN_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  PASSWORD_RECOVERY_ENABLED: 'true',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  // This scenario exercises repeated sign-ins for one fixture in a single rate window.
  AUTH_ACCOUNT_RATE_LIMIT: '20',
  AUTH_EMAIL_MODE: 'simulation',
  AUTH_EMAIL_KEY: key(),
});
const mobile = '09170000051';
const email = 'security@example.test';
const old = 'original synthetic password';
const replacement = 'Recover8';
const final = 'Renewal8';

try {
  await mongoose.connect(env.MONGODB_URI, {
    dbName: `manito_security_${randomUUID().replaceAll('-', '')}`,
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 2000,
  });
  await installAuthIndexes(mongoose.connection.db);
  const account = await User.create({
    firstName: 'Synthetic',
    lastName: 'Fixture',
    role: 'PATIENT',
    status: 'ACTIVE',
    activatedAt: new Date(),
    mobileNumber: mobile,
    email,
    mobileVerifiedAt: new Date(),
    mobileVerificationProvider: 'simulation',
    passwordHash: await hashPassword(old),
  });
  const auth = {
    origin: env.CLIENT_URL,
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env }),
    recovery: createRecoveryRoutes({ env }),
  };
  const app = createApp({ auth });
  const user = request.agent(app);
  const other = request.agent(app);
  const recover = request.agent(app);
  const unknown = request.agent(app);
  const post = async (agent, path, body, expected) => {
    const csrf = (await agent.get('/api/auth/csrf').expect(200)).body.data
      .csrfToken;
    return agent
      .post('/api/auth' + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf)
      .send(body)
      .expect(expected);
  };
  const login = (agent, password, status = 200) =>
    post(agent, '/login', { identifier: mobile, password }, status);
  await login(user, old);
  await login(other, old);
  const sessions = (await user.get('/api/auth/security/sessions').expect(200))
    .body.data;
  assert.equal(sessions.length, 2);
  assert.equal(sessions.filter(({ current }) => current).length, 1);
  await post(
    user,
    '/security/sessions/revoke',
    {
      reference: sessions.find(({ current }) => !current).reference,
      confirmed: true,
    },
    200,
  );
  await other.get('/api/auth/me').expect(401);
  await login(other, old);
  await post(unknown, '/recovery/request', { identifier: email }, 202);
  await unknown.get('/api/auth/recovery/email-outbox').expect(404);
  const real = await post(
    recover,
    '/recovery/request',
    { identifier: mobile },
    202,
  );
  const missing = await post(
    unknown,
    '/recovery/request',
    { identifier: '09170000059' },
    202,
  );
  assert.equal(real.text, missing.text);
  const { code } = (
    await recover.get('/api/auth/recovery/simulation').expect(200)
  ).body.data;
  await unknown.get('/api/auth/recovery/simulation').expect(404);
  await post(unknown, '/recovery/check', { code }, 401);
  await post(
    recover,
    '/recovery/check',
    { code: code === '000000' ? '000001' : '000000' },
    401,
  );
  await post(recover, '/recovery/check', { code }, 200);
  await post(recover, '/recovery/check', { code }, 401);
  await recover.get('/api/auth/me').expect(401);
  await post(recover, '/recovery/reset', { password: 'recover8' }, 400);
  await post(recover, '/recovery/reset', { password: 'Reset8' }, 400);
  await post(recover, '/recovery/reset', { password: replacement }, 204);
  await post(recover, '/recovery/reset', { password: 'Rejected8' }, 401);
  await user.get('/api/auth/me').expect(401);
  await other.get('/api/auth/me').expect(401);
  await login(user, old, 401);
  await login(user, replacement);
  await post(
    user,
    '/security/contact/request',
    { contact: email, currentPassword: replacement },
    200,
  );
  const contactLink = (
    await user.get('/api/auth/security/contact/simulation').expect(200)
  ).body.data.href;
  const tokenOf = (url) =>
    new URLSearchParams(new URL(url).hash.slice(1)).get('token');
  await post(
    user,
    '/security/contact/confirm',
    { code: tokenOf(contactLink) },
    204,
  );
  assert.equal(
    (await User.findById(account.id).select('+emailVerificationProvider'))
      .emailVerificationProvider,
    'simulation',
  );
  const emailRecovery = request.agent(app);
  await post(emailRecovery, '/recovery/request', { identifier: email }, 202);
  const link = (
    await emailRecovery.get('/api/auth/recovery/email-outbox').expect(200)
  ).body.data.href;
  await post(unknown, '/recovery/email-check', { token: tokenOf(link) }, 401);
  await post(
    emailRecovery,
    '/recovery/email-check',
    { token: tokenOf(link) },
    200,
  );
  await post(
    emailRecovery,
    '/recovery/email-check',
    { token: tokenOf(link) },
    401,
  );
  await post(emailRecovery, '/recovery/reset', { password: final }, 204);
  await login(user, final);
  await post(
    user,
    '/security/password',
    { currentPassword: final, newPassword: 'recover8', confirmed: true },
    400,
  );
  await post(
    user,
    '/security/password',
    {
      currentPassword: final,
      newPassword: replacement,
      confirmed: true,
    },
    204,
  );
  await login(user, replacement);
  await post(
    user,
    '/security/sign-out-all',
    { currentPassword: replacement, confirmed: true },
    204,
  );
  await user.get('/api/auth/me').expect(401);
  await login(user, replacement);
  const changedMobile = '09170000052';
  await post(
    user,
    '/security/contact/request',
    { contact: changedMobile, currentPassword: replacement },
    200,
  );
  const mobileCode = (
    await user.get('/api/auth/security/contact/simulation').expect(200)
  ).body.data.code;
  assert.equal((await User.findById(account.id)).mobileNumber, '+639170000051');
  await post(user, '/security/contact/confirm', { code: mobileCode }, 204);
  await login(user, replacement, 401);
  await post(
    user,
    '/login',
    { identifier: changedMobile, password: replacement },
    200,
  );
  const activity = (await user.get('/api/auth/security/activity').expect(200))
    .body.data;
  assert(activity.some(({ eventType }) => eventType === 'MOBILE_CHANGED'));
  if (browserEnabled) {
    await withRecordBrowser(auth, async (browser) => {
      const page = await browser.newPage();
      page.setDefaultTimeout(10000);
      await page.goto(browserOrigin + '/forgot-password');
      await inspectRoutes(
        page,
        '',
        [
          ['recover-start', '/forgot-password'],
          ['recover-no-proof', '/reset-password'],
        ],
        { anonymous: true },
      );
      const identifier = page.locator('#auth-identifier');
      await identifier.fill(changedMobile);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      const input = page.getByRole('textbox', { name: 'Six-digit code' });
      await input.waitFor();
      await inspectView(page, 'recover-challenge');
      const delivery = await page.request.get(
        browserOrigin + '/api/auth/recovery/simulation',
      );
      assert.equal(delivery.status(), 200);
      const { code } = (await delivery.json()).data;
      await input.fill(code);
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.waitForURL('**/reset-password');
      await page.locator('#recovery-password').waitFor();
      await inspectView(page, 'recover-verified');
      await page.locator('#recovery-password').fill('Recovery9');
      await page.locator('#recovery-confirmation').fill('Recovery9');
      await page
        .getByRole('button', { name: 'Reset password', exact: true })
        .click();
      await page.waitForURL('**/login');
      await page.getByText(/Your password has been reset/).waitFor();
      await user.get('/api/auth/me').expect(401);
      await page.close();
    });
    console.log(
      'Chromium recovery passed with same-context simulation, reset and previous session revocation.',
    );
  }
  console.log(
    'Account security integration passed: mobile and email recovery, same-session proof, replay rejection, reset revocation, email provenance, password change and device sign-out.',
  );
} finally {
  await mongoose.disconnect();
}
