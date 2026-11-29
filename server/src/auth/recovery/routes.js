import { timingSafeEqual } from 'node:crypto';
import { createEmailSimulation, emailTokenPattern } from './email.js';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { writeSecurityAudit, createAuditWriter } from '../audit.js';
import { AuditLog, User } from '../models.js';
import { createRateLimiter } from '../rate-limit.js';
import { hashPassword } from '../password.js';
import { destroySession } from '../session.js';
import {
  createVerificationRuntime,
  verifiedRecoveryDestination,
} from '../runtime.js';
import { identifier, newPassword } from '../validation.js';
import { eligiblePatient } from '../login.js';
import { validateRequest } from '../../validators/request.js';
import { sendError } from '../../middleware/errors.js';

const empty = z.strictObject({});
const requestBody = z.strictObject({ identifier });
const codeBody = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/) });
const tokenBody = z.strictObject({
  token: z.string().regex(emailTokenPattern),
});
const resetBody = z.strictObject({ password: newPassword });
const success = (res, data) => res.json({ ok: true, data });
const failure = (res, status, code) =>
  sendError(res, status, code, 'Password recovery could not continue.');
const selection =
  'role status activatedAt mobileVerifiedAt mobileNumber emailVerifiedAt +emailNormalized +emailVerificationProvider +mobileVerificationProvider +securityVersion +mfaEnabled';

export function createRecoveryRoutes({
  env,
  connection = mongoose.connection,
}) {
  const router = Router();
  const simulation = env.OTP_PROVIDER === 'simulation';
  const codes = new Map();
  const now = () => Date.now();
  const email = createEmailSimulation({ env, clock: now });
  const emailRoute = '/reset-password';
  const verifier = createVerificationRuntime(env, {
    deliver({ challengeId, code }) {
      for (const [id, entry] of codes)
        if (entry.expiresAt <= now()) codes.delete(id);
      if (codes.size >= 256) codes.delete(codes.keys().next().value);
      codes.set(challengeId, { code, expiresAt: now() + 300_000 });
    },
  });
  if (!verifier) throw new Error('Recovery requires a verification provider');
  const limits = createRateLimiter({
    secret: env.OTP_HMAC_SECRET,
    accountLimit: env.AUTH_ACCOUNT_RATE_LIMIT,
    ipLimit: env.AUTH_IP_RATE_LIMIT,
  });

  const load = (id) => User.findById(id).select(selection).lean();
  const valid = (account, contact) => {
    if (!eligiblePatient(account, env)) return false;
    const method = verifiedRecoveryDestination(account, contact);
    return (
      method?.channel === 'sms' ||
      Boolean(
        method?.channel === 'email' &&
        email &&
        account.emailVerificationProvider === 'simulation',
      )
    );
  };
  const binding = (account, destination) => ({
    purpose: 'PASSWORD_RECOVERY',
    subject: String(account._id),
    destination,
  });
  const audit = (req, eventType, outcome, targetReference) =>
    writeSecurityAudit({
      eventType,
      outcome,
      targetReference,
      requestId: req.requestId,
    });

  async function send(req, input) {
    const old = req.session.recovery;
    if (old?.nextAt > now() || req.session.recoveryProof?.expiresAt > now())
      return;
    delete req.session.recoveryProof;
    const context = { nextAt: now() + 60_000, expiresAt: now() + 300_000 };
    req.session.recovery = context;
    const emailRequest = input.includes('@');
    const account = await User.findOne(
      emailRequest ? { emailNormalized: input } : { mobileNumber: input },
    )
      .select(selection)
      .lean();
    if (!valid(account, input)) {
      await audit(req, 'PASSWORD_RECOVERY_REQUESTED', 'SUCCESS');
      return;
    }
    if (emailRequest) {
      const message = email.create(req.sessionID, emailRoute, 300_000);
      Object.assign(context, {
        userId: String(account._id),
        destination: input,
        version: account.securityVersion,
        emailDigest: email.digest(
          message.token,
          'password-reset',
          req.sessionID,
        ),
        expiresAt: message.expiresAt,
      });
      await audit(req, 'PASSWORD_RECOVERY_REQUESTED', 'SUCCESS');
      return;
    }
    const result = await verifier.start(binding(account, input), req.requestId);
    if (result.status === 'PENDING') {
      Object.assign(context, {
        userId: String(account._id),
        destination: input,
        version: account.securityVersion,
        challengeId: result.challengeId,
        expiresAt: result.expiresAt.getTime(),
        nextAt: result.resendAvailableAt.getTime(),
      });
    } else if (old?.destination === input && old.expiresAt > now()) {
      req.session.recovery = { ...old, nextAt: context.nextAt };
    }
    await audit(req, 'PASSWORD_RECOVERY_REQUESTED', 'SUCCESS');
  }

  router.get(
    '/recovery/status',
    validateRequest('query', empty),
    (req, res) => {
      const context = req.session.recovery;
      const verified = Boolean(req.session.recoveryProof?.expiresAt > now());
      return success(res, {
        active: !req.session.auth && Boolean(context),
        verified: !req.session.auth && verified,
        ...(!req.session.auth &&
          verified && { verifiedUntil: req.session.recoveryProof.expiresAt }),
        ...(context && {
          nextAt: context.nextAt,
          expiresAt: context.expiresAt,
        }),
      });
    },
  );
  router.post(
    '/recovery/request',
    validateRequest('query', empty),
    validateRequest('body', requestBody),
    limits.middleware('recoveryRequest'),
    async (req, res) => {
      if (req.session.auth) return failure(res, 409, 'ALREADY_SIGNED_IN');
      await send(req, res.locals.validated.body.identifier);
      return res.sendStatus(202);
    },
  );
  router.post(
    '/recovery/check',
    validateRequest('query', empty),
    validateRequest('body', codeBody),
    limits.middleware('recoveryCheck'),
    async (req, res) => {
      const context = req.session.recovery;
      if (req.session.auth || !context || context.expiresAt <= now())
        return failure(res, 401, 'VERIFICATION_EXPIRED');
      const account = context.userId && (await load(context.userId));
      if (
        !context.challengeId ||
        !valid(account, context.destination) ||
        account.securityVersion !== context.version
      )
        return failure(res, 401, 'VERIFICATION_FAILED');
      const result = await verifier.check(
        binding(account, context.destination),
        {
          challengeId: context.challengeId,
          code: res.locals.validated.body.code,
        },
        req.requestId,
      );
      if (result.status === 'RATE_LIMIT_EXCEEDED') {
        res.set('Retry-After', String(result.retryAfter));
        return failure(res, 429, result.status);
      }
      if (result.status !== 'VERIFIED')
        return failure(res, 401, 'VERIFICATION_FAILED');
      delete req.session.recovery;
      codes.delete(context.challengeId);
      req.session.recoveryProof = {
        userId: context.userId,
        destination: context.destination,
        version: context.version,
        expiresAt: now() + env.RECOVERY_PROOF_SECONDS * 1000,
      };
      return success(res, { verified: true });
    },
  );
  if (email) {
    router.get(
      '/recovery/email-outbox',
      validateRequest('query', empty),
      (req, res) => {
        const message =
          !req.session.auth &&
          req.session.recovery?.emailDigest &&
          email.read(req.sessionID, emailRoute);
        return message
          ? success(res, message)
          : failure(res, 404, 'VERIFICATION_FAILED');
      },
    );
    router.post(
      '/recovery/email-check',
      validateRequest('query', empty),
      validateRequest('body', tokenBody),
      limits.middleware('recoveryCheck'),
      async (req, res) => {
        const context = req.session.recovery;
        if (
          req.session.auth ||
          !context?.emailDigest ||
          context.expiresAt <= now()
        )
          return failure(res, 401, 'VERIFICATION_EXPIRED');
        const received = email.digest(
          res.locals.validated.body.token,
          'password-reset',
          req.sessionID,
        );
        if (
          !timingSafeEqual(
            Buffer.from(received),
            Buffer.from(context.emailDigest),
          )
        )
          return failure(res, 401, 'VERIFICATION_FAILED');
        const account = await load(context.userId);
        if (
          !valid(account, context.destination) ||
          account.securityVersion !== context.version
        )
          return failure(res, 401, 'VERIFICATION_EXPIRED');
        if (!email.consume(req.sessionID, emailRoute))
          return failure(res, 401, 'VERIFICATION_FAILED');
        delete req.session.recovery;
        req.session.recoveryProof = {
          userId: context.userId,
          destination: context.destination,
          version: context.version,
          expiresAt: now() + env.RECOVERY_PROOF_SECONDS * 1000,
        };
        return success(res, { verified: true });
      },
    );
  }
  if (simulation) {
    router.get(
      '/recovery/simulation',
      validateRequest('query', empty),
      (req, res) => {
        const context = !req.session.auth && req.session.recovery;
        const message =
          context?.emailDigest && email?.read(req.sessionID, emailRoute);
        if (message) return success(res, message);
        const entry = context && codes.get(context.challengeId);
        return entry && entry.expiresAt > now()
          ? success(res, { code: entry.code })
          : failure(res, 404, 'VERIFICATION_FAILED');
      },
    );
  }
  router.post(
    '/recovery/reset',
    validateRequest('query', empty),
    validateRequest('body', resetBody),
    limits.middleware('recoveryReset'),
    async (req, res) => {
      const proof = req.session.recoveryProof;
      if (req.session.auth || !proof || proof.expiresAt <= now())
        return failure(res, 401, 'VERIFICATION_EXPIRED');
      const account = await load(proof.userId);
      if (
        !valid(account, proof.destination) ||
        account.securityVersion !== proof.version
      )
        return failure(res, 401, 'VERIFICATION_EXPIRED');
      const hash = await hashPassword(res.locals.validated.body.password);
      const committed = await connection.transaction(async (session) => {
        if (proof.expiresAt <= now()) return false;
        const changed = await User.updateOne(
          {
            _id: proof.userId,
            status: 'ACTIVE',
            securityVersion: proof.version,
            ...(proof.destination.includes('@')
              ? {
                  emailNormalized: proof.destination,
                  emailVerifiedAt: { $type: 'date' },
                  emailVerificationProvider: 'simulation',
                }
              : {
                  mobileNumber: proof.destination,
                  mobileVerifiedAt: { $type: 'date' },
                }),
          },
          {
            $set: { passwordHash: hash, passwordChangedAt: new Date(now()) },
            $inc: { securityVersion: 1 },
            $unset: { staffChallengeNonce: 1, staffPendingMfa: 1 },
          },
          { session },
        );
        if (!changed.modifiedCount) return false;
        await createAuditWriter({
          append: (event) => AuditLog.create([event], { session }),
        })({
          eventType: 'PASSWORD_RESET',
          outcome: 'SUCCESS',
          targetReference: proof.userId,
          requestId: req.requestId,
        });
        return true;
      });
      if (!committed) return failure(res, 401, 'VERIFICATION_EXPIRED');
      await destroySession(req, res, env);
      return res.sendStatus(204);
    },
  );
  return router;
}
