import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { sendError } from '../middleware/errors.js';

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const allowedMethods = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);
const allowedHeaders = new Set(['content-type', 'x-csrf-token']);
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function authRequestId(req, res, next) {
  req.requestId = randomUUID();
  res.locals.requestId = req.requestId;
  res.set('X-Request-Id', res.locals.requestId);
  next();
}

export function authCors(origin) {
  return (req, res, next) => {
    const incoming = req.get('origin');
    if (!incoming) return next();
    res.vary('Origin');
    if (incoming !== origin)
      return sendError(
        res,
        403,
        'ORIGIN_DENIED',
        'The request origin is not allowed.',
      );
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Credentials', 'true');
    if (req.method !== 'OPTIONS' || !req.get('access-control-request-method'))
      return next();
    res
      .vary('Access-Control-Request-Method')
      .vary('Access-Control-Request-Headers');
    const method = req.get('access-control-request-method').toUpperCase();
    const headers = (req.get('access-control-request-headers') || '')
      .toLowerCase()
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (
      !allowedMethods.has(method) ||
      headers.some((name) => !allowedHeaders.has(name))
    )
      return sendError(
        res,
        403,
        'ORIGIN_DENIED',
        'The requested access is not allowed.',
      );
    res.set('Access-Control-Allow-Methods', [...allowedMethods].join(', '));
    res.set('Access-Control-Allow-Headers', [...allowedHeaders].join(', '));
    return res.sendStatus(204);
  };
}

export function issueCsrfToken(req) {
  if (!req.session) throw new Error('Session is unavailable');
  req.session.csrf ??= randomBytes(32).toString('base64url');
  return req.session.csrf;
}

export function requireCsrf(origin) {
  return (req, res, next) => {
    if (safeMethods.has(req.method)) return next();
    const source = req.get('origin');
    const expected = req.session?.csrf;
    const token = req.get('x-csrf-token');
    if (
      (source && source !== origin) ||
      !tokenPattern.test(token ?? '') ||
      !tokenPattern.test(expected ?? '') ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    )
      return sendError(
        res,
        403,
        'INVALID_CSRF_TOKEN',
        'The request could not be verified.',
      );
    next();
  };
}
