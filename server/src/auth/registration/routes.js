import { defenseEnabled } from '../../config/defense.js';
import { createHmac } from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { issueCsrfToken } from '../http.js';
import { hashPassword, PasswordCapacityError } from '../password.js';
import { createRateLimiter } from '../rate-limit.js';
import { writeSecurityAudit } from '../audit.js';
import { verificationBody } from '../validation.js';
import { otp } from '../policy.js';
import { registrationBody, validRegistration } from './validation.js';
import { registrationStorage } from './storage.js';

const empty = z.strictObject({});
const pendingLifetime = 24 * 60 * 60 * 1000;
const loopback = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '::ffff:127.0.0.1',
  '[::1]',
]);
const success = (res, data, status = 200) =>
  res.status(status).json({ ok: true, data });
const fail = (res, status, code) =>
  sendError(res, status, code, 'Registration could not continue.');
const conflict = (res) => fail(res, 409, 'REGISTRATION_UNAVAILABLE');
const input = (row) => ({
  purpose: 'PATIENT_REGISTRATION',
  subject: row._id.toString(),
  destination: row.mobileNumber,
});
const masked = (value) => `${value.slice(0, 6)} ••• ${value.slice(-4)}`;

export function createRegistrationRoutes({
  env,
  catalog,
  verifier,
  codeFor,
  clock = Date.now,
  storage = registrationStorage(),
  audit = writeSecurityAudit,
}) {
  const router = Router();
  const simulation = env.OTP_PROVIDER === 'simulation';
  if (
    simulation &&
    (env.NODE_ENV !== 'development' ||
      (env.MONGODB_DB_NAME !== 'manito_health_registration_dev' &&
        !defenseEnabled(env)))
  )
    throw new Error('Simulation requires a separate local development context');
  const limits = createRateLimiter({
    secret: env.OTP_HMAC_SECRET,
    clock,
    accountLimit: env.AUTH_ACCOUNT_RATE_LIMIT,
    ipLimit: env.AUTH_IP_RATE_LIMIT,
  });
  const owner = (req) =>
    createHmac('sha256', env.SESSION_SECRET)
      .update(`registration:${req.sessionID}`)
      .digest('hex');
  const lookup = (req) => storage.find(owner(req), new Date(clock()));
  router.use((req, res, next) => {
    if (
      req.session?.auth ||
      (simulation && (!loopback.has(req.ip) || !loopback.has(req.hostname)))
    )
      return fail(res, 403, 'ACCESS_DENIED');
    next();
  });

  async function view(row) {
    if (!row) return { status: 'EMPTY' };
    const info = {
      maskedMobile: masked(row.mobileNumber),
      guardian: row.mode === 'guardian',
      simulated: simulation,
    };
    if (row.status === 'ACTIVE')
      return { ...info, status: 'ACTIVE', simulated: simulation };
    const challenge = await verifier.current(input(row));
    return {
      ...info,
      status: 'PENDING',
      serverTime: clock(),
      challengeId: challenge?.challengeId,
      challengeStatus: challenge?.status,
      expiresAt: challenge?.expiresAt,
      resendAvailableAt: challenge?.resendAvailableAt,
      attemptsRemaining: Math.max(
        0,
        otp.attempts - (challenge?.attemptCount ?? 0),
      ),
    };
  }
  function providerFailure(res, result) {
    if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
    if (['RATE_LIMIT_EXCEEDED', 'RESEND_COOLDOWN'].includes(result.status))
      return fail(res, 429, result.status);
    return fail(res, 503, 'VERIFICATION_UNAVAILABLE');
  }
  async function activation(row, receipt, req, res) {
    try {
      if (
        !(await storage.activate(
          row,
          receipt,
          env.OTP_PROVIDER,
          req.requestId,
          new Date(clock()),
        ))
      )
        return conflict(res);
      return success(res, await view({ ...row, status: 'ACTIVE' }));
    } catch (error) {
      if (error.code === 11000) return conflict(res);
      return fail(res, 503, 'SERVICE_UNAVAILABLE');
    }
  }
  const record = (eventType, row, req, outcome, reasonCode) =>
    audit({
      eventType,
      targetReference: row._id.toString(),
      requestId: req.requestId,
      outcome,
      reasonCode,
    });
  async function subjectRate(scope, row, res) {
    const result = await limits.forBinding(scope, row.mobileNumber);
    if (result.allowed) return true;
    providerFailure(res, {
      status: 'RATE_LIMIT_EXCEEDED',
      retryAfter: result.retryAfter,
    });
    return false;
  }

  router.get(
    '/registration',
    validateRequest('query', empty),
    async (req, res) => {
      const row = await lookup(req);
      const csrfToken = issueCsrfToken(req);
      const data = await view(row);
      return success(res, { csrfToken, catalog, ...data });
    },
  );

  router.post(
    '/register',
    validateRequest('query', empty),
    validateRequest('body', registrationBody),
    limits.middleware(
      'registration',
      (_req, res) => res.locals.validated.body.mobileNumber,
    ),
    async (req, res) => {
      const parsed = res.locals.validated.body;
      const now = new Date(clock());
      if (!validRegistration(parsed, catalog, now))
        return fail(res, 400, 'INVALID_REQUEST');
      const previous = await lookup(req);
      if (previous) {
        if (previous.submissionId !== parsed.submissionId) return conflict(res);
        return success(res, await view(previous));
      }
      if (parsed.mode !== 'self')
        return fail(res, 400, 'ADULT_ACCOUNT_REQUIRED');
      const emailNormalized = parsed.email?.toLowerCase();
      if (await storage.registered(parsed.mobileNumber, emailNormalized))
        return conflict(res);
      const { password, submissionId, ...data } = parsed;
      let passwordHash;
      try {
        passwordHash = await hashPassword(password);
      } catch (error) {
        if (error instanceof PasswordCapacityError)
          return fail(res, 503, 'SERVICE_UNAVAILABLE');
        throw error;
      }
      const row = await storage.reserve({
        _id: new mongoose.Types.ObjectId(),
        owner: owner(req),
        mode: parsed.mode,
        status: 'PENDING',
        submissionId,
        mobileNumber: parsed.mobileNumber,
        ...(emailNormalized && { emailNormalized }),
        passwordHash,
        data,
        createdAt: now,
        expiresAt: new Date(now.getTime() + pendingLifetime),
      });
      if (!row) {
        const duplicate = await lookup(req);
        return duplicate?.submissionId === submissionId
          ? success(res, await view(duplicate))
          : conflict(res);
      }
      await audit({
        eventType: 'REGISTRATION_STARTED',
        targetReference: row._id.toString(),
        outcome: 'SUCCESS',
        requestId: req.requestId,
      });
      const result = await verifier.start(input(row), req.requestId);
      if (result.status !== 'PENDING') {
        if (result.status === 'VERIFICATION_UNAVAILABLE')
          await record(
            'OTP_DELIVERY_FAILED',
            row,
            req,
            'FAILURE',
            'PROVIDER_UNAVAILABLE',
          );
        return providerFailure(res, result);
      }
      return success(res, await view(row), 201);
    },
  );

  router.post(
    '/verification/resend',
    validateRequest('query', empty),
    validateRequest('body', empty),
    limits.middleware('otpResend'),
    async (req, res) => {
      const row = await lookup(req);
      if (!row || row.status !== 'PENDING')
        return fail(res, 409, 'REGISTRATION_EXPIRED');
      if (!(await subjectRate('otpResend', row, res))) return;
      const existing = await verifier.current(input(row));
      if (existing?.status === 'CONSUMED')
        return activation(row, existing, req, res);
      await record('OTP_RESEND_REQUESTED', row, req, 'SUCCESS');
      const result = await verifier.start(input(row), req.requestId);
      if (result.status !== 'PENDING') {
        if (result.status === 'VERIFICATION_UNAVAILABLE')
          await record(
            'OTP_DELIVERY_FAILED',
            row,
            req,
            'FAILURE',
            'PROVIDER_UNAVAILABLE',
          );
        return providerFailure(res, result);
      }
      return success(res, await view(row));
    },
  );

  router.post(
    '/verification/check',
    validateRequest('query', empty),
    validateRequest('body', verificationBody),
    limits.middleware('otpCheck'),
    async (req, res) => {
      const row = await lookup(req);
      if (!row) return fail(res, 409, 'REGISTRATION_EXPIRED');
      if (row.status === 'ACTIVE') return success(res, await view(row));
      if (!(await subjectRate('otpCheck', row, res))) return;
      const values = res.locals.validated.body;
      let receipt = await verifier.current(input(row));
      if (receipt?.challengeId !== values.challengeId)
        return fail(res, 409, 'VERIFICATION_EXPIRED');
      if (receipt.status === 'CONSUMED')
        return activation(row, receipt, req, res);
      const result = await verifier.check(input(row), values, req.requestId);
      receipt = await verifier.current(input(row));
      if (
        result.status === 'VERIFIED' &&
        receipt?.status === 'CONSUMED' &&
        receipt.challengeId === values.challengeId
      )
        return activation(row, receipt, req, res);
      if (result.status === 'VERIFICATION_EXPIRED')
        return fail(res, 409, result.status);
      if (result.status === 'VERIFICATION_FAILED')
        return fail(
          res,
          400,
          receipt?.attemptCount >= otp.attempts
            ? 'ATTEMPT_LIMIT'
            : 'VERIFICATION_FAILED',
        );
      return providerFailure(res, result);
    },
  );

  router.post(
    '/registration/restart',
    validateRequest('query', empty),
    validateRequest('body', empty),
    limits.middleware('registration'),
    async (req, res) => {
      const row = await lookup(req);
      if (row?.status === 'PENDING' && !(await storage.restart(row)))
        return conflict(res);
      await new Promise((resolve, reject) =>
        req.session.regenerate((error) => (error ? reject(error) : resolve())),
      );
      return success(res, { status: 'EMPTY', csrfToken: issueCsrfToken(req) });
    },
  );

  if (simulation)
    router.post(
      '/registration/simulation',
      validateRequest('query', empty),
      validateRequest('body', z.strictObject({ challengeId: z.uuid() })),
      async (req, res) => {
        const row = await lookup(req);
        if (!row || row.status !== 'PENDING')
          return fail(res, 404, 'VERIFICATION_EXPIRED');
        const current = await verifier.current(input(row));
        const code =
          current?.status === 'PENDING' &&
          current.challengeId === res.locals.validated.body.challengeId &&
          current.expiresAt.getTime() > clock() &&
          current.attemptCount < otp.attempts &&
          codeFor(current.challengeId);
        if (!code) return fail(res, 404, 'VERIFICATION_EXPIRED');
        return success(res, { code });
      },
    );
  return router;
}
