import { randomBytes } from 'node:crypto';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import {
  authCors,
  authRequestId,
  issueCsrfToken,
  requireCsrf,
} from './http.js';
import {
  authenticate,
  authorize,
  cookieOptions,
  destroySession,
  establishSession,
  sessionMiddleware,
} from './session.js';
import { createRateLimiter } from './rate-limit.js';

const origin = 'http://localhost:5173';
const id = 'a'.repeat(24);
const secret = randomBytes(32).toString('base64url');
const env = parseEnv({ NODE_ENV: 'test', SESSION_SECRET: secret });
const readCookie = (response) =>
  response.headers['set-cookie'][0].split(';')[0];
function fixture(role = 'PATIENT', sessionClaims = {}) {
  let now = 1_800_000_000_000;
  const clock = () => now;
  const account = {
    id,
    role,
    status: 'ACTIVE',
    securityVersion: 0,
    mfaEnabled: role !== 'PATIENT',
  };
  const lookup = vi.fn(async () => account);
  const store = new session.MemoryStore();
  const app = express();
  app.use(
    authRequestId,
    authCors(origin),
    sessionMiddleware(env, store),
    requireCsrf(origin),
  );
  app.get('/csrf', (req, res) => res.json({ token: issueCsrfToken(req) }));
  // These test routes take server-controlled fixture identities only.
  app.post('/establish', async (req, res) => {
    await establishSession(req, account, env, {
      clock,
      audit: async () => {},
      mfaVerifiedAt: account.mfaEnabled ? now : undefined,
    });
    Object.assign(req.session.auth, sessionClaims);
    res.sendStatus(204);
  });
  app.get(
    '/private',
    authenticate({ clock, findAccount: lookup }),
    authorize('PATIENT', 'DOCTOR'),
    (req, res) => res.json(req.principal),
  );
  app.post(
    '/activity',
    authenticate({ clock, findAccount: lookup, qualifyingActivity: true }),
    (_req, res) => res.sendStatus(204),
  );
  app.get(
    '/admin',
    authenticate({ clock, findAccount: lookup }),
    authorize('ADMIN'),
    (_req, res) => res.sendStatus(204),
  );
  app.post('/logout', async (req, res) => {
    await destroySession(req, res, env);
    res.sendStatus(204);
  });
  return {
    app,
    account,
    lookup,
    advance(ms) {
      now += ms;
    },
  };
}
async function establish(app) {
  const initial = await request(app).get('/csrf').expect(200);
  const response = await request(app)
    .post('/establish')
    .set('Cookie', readCookie(initial))
    .set('X-CSRF-Token', initial.body.token)
    .expect(204);
  return { initial, response, cookie: readCookie(response) };
}

describe('session and request middleware', () => {
  it('regenerates IDs, keeps the cookie opaque and destroys the new session on logout', async () => {
    const { app } = fixture();
    const { initial, response, cookie } = await establish(app);
    expect(cookie).not.toBe(readCookie(initial));
    const header = response.headers['set-cookie'][0];
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).not.toMatch(/Expires|Max-Age|Domain|PATIENT/);
    await request(app)
      .get('/private')
      .set('Cookie', readCookie(initial))
      .expect(401);
    const result = await request(app)
      .get('/private')
      .set('Cookie', cookie)
      .expect(200);
    expect(result.body).toEqual({
      userId: id,
      role: 'PATIENT',
      accountStatus: 'ACTIVE',
      mfaVerified: false,
    });
    await request(app)
      .get('/admin')
      .set('Cookie', cookie)
      .set('X-Role', 'ADMIN')
      .expect(403);
    const csrf = await request(app)
      .get('/csrf')
      .set('Cookie', cookie)
      .expect(200);
    expect(csrf.body.token).not.toBe(initial.body.token);
    await request(app)
      .post('/logout')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf.body.token)
      .expect(204);
    await request(app).get('/private').set('Cookie', cookie).expect(401);
    expect(cookieOptions({ ...env, NODE_ENV: 'production' })).toMatchObject({
      secure: true,
      httpOnly: true,
      path: '/',
      sameSite: 'lax',
    });
    expect(() =>
      sessionMiddleware(
        { ...env, NODE_ENV: 'production' },
        new session.MemoryStore(),
      ),
    ).toThrow();
  });

  it.each([
    ['PATIENT', 1800000],
    ['DOCTOR', 900000],
  ])(
    'rejects %s on its idle deadline and ignores polling',
    async (role, timeout) => {
      const f = fixture(role);
      const { cookie } = await establish(f.app);
      f.advance(timeout - 1);
      await request(f.app).get('/private').set('Cookie', cookie).expect(200);
      f.advance(1);
      const res = await request(f.app)
        .get('/private')
        .set('Cookie', cookie)
        .expect(401);
      expect(res.body.error.code).toBe('SESSION_EXPIRED');
    },
  );

  it('rejects at absolute expiry despite intentional activity and invalidates revoked accounts', async () => {
    const f = fixture();
    const { cookie } = await establish(f.app);
    const csrf = await request(f.app).get('/csrf').set('Cookie', cookie);
    for (let hour = 0; hour < 24; hour++) {
      f.advance(1799999);
      await request(f.app)
        .post('/activity')
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf.body.token)
        .expect(204);
    }
    f.advance(24);
    await request(f.app).get('/private').set('Cookie', cookie).expect(401);
    const next = fixture();
    const fresh = await establish(next.app);
    next.account.securityVersion += 1;
    await request(next.app)
      .get('/private')
      .set('Cookie', fresh.cookie)
      .expect(401);
  });

  it('fails closed for suspended, unverified MFA and unavailable accounts', async () => {
    const f = fixture('DOCTOR', { mfaVerifiedAt: undefined });
    const { cookie } = await establish(f.app);
    await request(f.app).get('/private').set('Cookie', cookie).expect(403);
    f.account.status = 'SUSPENDED';
    await request(f.app).get('/private').set('Cookie', cookie).expect(401);
    f.lookup.mockRejectedValueOnce(new Error('private database details'));
    const result = await request(f.app)
      .get('/private')
      .set('Cookie', cookie)
      .expect(503);
    expect(result.text).not.toContain('private database details');
  });

  it('checks origin, preflight, missing, tampered and cross-session CSRF', async () => {
    const { app } = fixture();
    const a = await request(app).get('/csrf').set('Origin', origin);
    const b = await request(app).get('/csrf');
    expect(a.headers['access-control-allow-origin']).toBe(origin);
    expect(a.headers['access-control-allow-credentials']).toBe('true');
    await request(app)
      .get('/csrf')
      .set('Origin', 'https://unapproved.example')
      .expect(403);
    await request(app)
      .options('/establish')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type, X-CSRF-Token')
      .expect(204);
    await request(app)
      .options('/establish')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'X-Role')
      .expect(403);
    for (const token of [undefined, 'tampered', b.body.token]) {
      const pending = request(app)
        .post('/establish')
        .set('Cookie', readCookie(a));
      if (token) pending.set('X-CSRF-Token', token);
      const response = await pending.expect(403);
      expect(response.body.error.requestId).toBe(
        response.headers['x-request-id'],
      );
    }
  });

  it('applies configured origin policy with no public auth operations or anonymous session cookie', async () => {
    const sessions = sessionMiddleware(env, new session.MemoryStore());
    const app = createApp({ auth: { origin, sessions } });
    const response = await request(app).get('/api/auth/me').expect(404);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    await request(app).post('/api/auth/login').expect(403);
    await request(app).get('/api/health').expect(200);
  });

  it('emits generic rate limit responses with Retry-After and keyed identifiers', async () => {
    const increment = vi
      .fn()
      .mockResolvedValueOnce({ blockedUntil: new Date(0) })
      .mockResolvedValueOnce({ blockedUntil: new Date(3000) });
    const limiter = createRateLimiter({ secret, clock: () => 0, increment });
    const app = express();
    app.post(
      '/login',
      limiter.middleware('login', () => 'preview@example.invalid'),
      (_req, res) => res.sendStatus(200),
    );
    const response = await request(app).post('/login').expect(429);
    expect(response.headers['retry-after']).toBe('3');
    expect(response.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(response.text).not.toContain('preview@example.invalid');
    expect(increment.mock.calls.map(([value]) => value)).toEqual([
      expect.stringMatching(/^[0-9a-f]{64}$/),
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ]);
    expect(increment.mock.calls[0][0]).not.toBe(increment.mock.calls[1][0]);
  });
});
