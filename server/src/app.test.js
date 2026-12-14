import request from 'supertest';
import { Router } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.js';
import { isDatabaseReady } from './config/database.js';

describe('Phase 1 HTTP API', () => {
  it('returns liveness independently of readiness with safe headers', async () => {
    const isReady = vi.fn();
    const res = await request(createApp({ isReady }))
      .get('/api/health')
      .expect(200);
    expect(res.body).toEqual({ ok: true, data: { status: 'operational' } });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(isReady).not.toHaveBeenCalled();
  });

  it('reports unavailable without a database connection', async () => {
    const res = await request(createApp()).get('/api/ready').expect(503);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'The database is unavailable.',
      },
    });
  });

  it('reports readiness after a successful database ping', async () => {
    const command = vi.fn().mockResolvedValue({ ok: 1 });
    const isReady = () => isDatabaseReady({ readyState: 1, db: { command } });
    const res = await request(createApp({ isReady }))
      .get('/api/ready')
      .expect(200);
    expect(res.body).toEqual({ ok: true, data: { status: 'ready' } });
    expect(command).toHaveBeenCalledWith({ ping: 1 }, { timeoutMS: 2000 });
  });

  it('reports unavailability when a connected driver handle fails its ping', async () => {
    const command = vi
      .fn()
      .mockRejectedValue(new Error('private internal detail'));
    const isReady = () => isDatabaseReady({ readyState: 1, db: { command } });
    const res = await request(createApp({ isReady }))
      .get('/api/ready')
      .expect(503);
    expect(res.text).not.toContain('private internal detail');
  });

  it('sanitizes unexpected errors and logs only allowlisted metadata', async () => {
    const logger = { error: vi.fn() };
    const isReady = vi
      .fn()
      .mockRejectedValue(new Error('private internal detail'));
    const res = await request(createApp({ isReady, logger }))
      .get('/api/ready')
      .expect(500);
    expect(res.body).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
      },
    });
    expect(logger.error).toHaveBeenCalledWith(
      { status: 500 },
      'Unhandled request error',
    );
  });

  it('uses a JSON error for unknown API routes even in production', async () => {
    const res = await request(createApp({ production: true }))
      .get('/api/missing')
      .set('Accept', 'text/html')
      .set('Origin', 'https://example.test')
      .expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('requires secure transport for production authenticated routes', async () => {
    const login = Router().get('/me', (_req, res) => res.sendStatus(204));
    const auth = {
      origin: 'https://example.test',
      sessions: (_req, _res, next) => next(),
      login,
    };
    const options = { production: true, auth };
    const insecure = await request(createApp(options))
      .get('/api/auth/me')
      .expect(403);
    expect(insecure.body.error.code).toBe('SECURE_TRANSPORT_REQUIRED');
    await request(createApp(options))
      .get('/api/auth/me')
      .set('X-Forwarded-Proto', 'https')
      .expect(403);
    await request(createApp({ ...options, trustProxy: '127.0.0.1' }))
      .get('/api/auth/me')
      .set('X-Forwarded-Proto', 'https')
      .expect(204);
    await request(createApp({ auth })).get('/api/auth/me').expect(204);
  });

  it('rejects unsupported query parameters and malformed or oversized JSON', async () => {
    const api = request(createApp());
    const query = await api.get('/api/health?unexpected=value').expect(400);
    expect(query.body.error.code).toBe('INVALID_REQUEST');
    const invalid = await api
      .post('/api/health')
      .type('json')
      .send('{"private":')
      .expect(400);
    expect(invalid.body.error.code).toBe('INVALID_JSON');
    expect(invalid.text).not.toContain('private');
    const large = await api
      .post('/api/health')
      .send({ input: 'a'.repeat(17_000) })
      .expect(413);
    expect(large.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns a consistent rate limit response', async () => {
    const api = request(createApp());
    for (let index = 0; index < 120; index += 1) {
      await api.get('/api/health').expect(200);
    }
    const res = await api.get('/api/health').expect(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});
