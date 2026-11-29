import { timingSafeEqual } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { createAuditWriter } from '../audit.js';
import { AuditLog, User } from '../models.js';
import { verifyPassword } from '../password.js';
import { createVerificationRuntime } from '../runtime.js';
import { destroySession } from '../session.js';
import { email, loginPassword, mobile } from '../validation.js';
import { createEmailSimulation, emailTokenPattern } from './email.js';

const empty = z.strictObject({});
const contactRequest = z.strictObject({
  contact: z.union([email, mobile]),
  currentPassword: loginPassword,
});
const contactProof = z.strictObject({
  code: z.union([
    z.string().regex(/^\d{6}$/),
    z.string().regex(emailTokenPattern),
  ]),
});

export function mountContactSecurity(
  router,
  { env, limits, authenticated, clock },
) {
  if (env.PASSWORD_RECOVERY_ENABLED !== 'true') return;
  const emailSimulation = createEmailSimulation({ env, clock });
  const codes = new Map();
  const verifier = createVerificationRuntime(env, {
    deliver({ challengeId, code }) {
      for (const [id, entry] of codes)
        if (entry.expiresAt <= clock()) codes.delete(id);
      if (codes.size >= 256) codes.delete(codes.keys().next().value);
      codes.set(challengeId, { code, expiresAt: clock() + 300_000 });
    },
  });
  const invalid = (res) =>
    sendError(
      res,
      400,
      'CONTACT_VERIFICATION_FAILED',
      'Contact verification could not continue.',
    );
  const respond = (res, data) => res.json({ ok: true, data });
  const route = '/patient/settings';
  const onlyPatients = (req, res, next) =>
    req.principal.role === 'PATIENT' ? next() : invalid(res);

  router.post(
    '/security/contact/request',
    ...authenticated,
    onlyPatients,
    validateRequest('query', empty),
    validateRequest('body', contactRequest),
    limits.middleware('accountSecurity'),
    async (req, res) => {
      const { currentPassword, contact } = res.locals.validated.body;
      const userId = req.principal.userId;
      const rate = await limits.forBinding('accountSecurity', userId);
      if (!rate.allowed) {
        res.set('Retry-After', String(rate.retryAfter));
        return sendError(res, 429, 'RATE_LIMIT_EXCEEDED', 'Too many requests.');
      }
      const current = await User.findById(userId)
        .select('+passwordHash +securityVersion')
        .lean();
      if (
        !current ||
        current.securityVersion !== req.session.auth.securityVersion ||
        !(await verifyPassword(current.passwordHash, currentPassword))
      )
        return invalid(res);
      const asEmail = contact.includes('@');
      if (asEmail && !emailSimulation) return invalid(res);
      if (req.session.pendingContact?.nextAt > clock()) return invalid(res);
      const pending = {
        contact,
        version: current.securityVersion,
        nextAt: clock() + 60_000,
      };
      if (asEmail) {
        const delivery = emailSimulation.create(
          req.sessionID,
          route,
          env.EMAIL_VERIFICATION_SECONDS * 1000,
        );
        pending.digest = emailSimulation.digest(
          delivery.token,
          'email-verification',
          req.sessionID,
        );
        pending.expiresAt = delivery.expiresAt;
      } else {
        if (contact === current.mobileNumber) return invalid(res);
        const challenge = await verifier.start(
          {
            purpose: 'SENSITIVE_ACCOUNT_CHANGE',
            subject: userId,
            destination: contact,
          },
          req.requestId,
        );
        if (challenge.status !== 'PENDING') return invalid(res);
        pending.challengeId = challenge.challengeId;
        pending.expiresAt = challenge.expiresAt.getTime();
      }
      req.session.pendingContact = pending;
      return respond(res, {
        method: asEmail ? 'email' : 'sms',
        expiresAt: pending.expiresAt,
      });
    },
  );
  router.get(
    '/security/contact/simulation',
    ...authenticated,
    onlyPatients,
    validateRequest('query', empty),
    (req, res) => {
      const pending = req.session.pendingContact;
      if (!pending || pending.expiresAt <= clock()) return invalid(res);
      const delivery = pending.digest
        ? emailSimulation?.read(req.sessionID, route)
        : codes.get(pending.challengeId);
      return delivery ? respond(res, delivery) : invalid(res);
    },
  );
  router.post(
    '/security/contact/confirm',
    ...authenticated,
    onlyPatients,
    validateRequest('query', empty),
    validateRequest('body', contactProof),
    limits.middleware('accountSecurity'),
    async (req, res) => {
      const pending = req.session.pendingContact;
      const userId = req.principal.userId;
      const { code } = res.locals.validated.body;
      if (
        !pending ||
        pending.expiresAt <= clock() ||
        pending.version !== req.session.auth.securityVersion
      )
        return invalid(res);
      let update;
      if (pending.digest) {
        const digest = emailSimulation?.digest(
          code,
          'email-verification',
          req.sessionID,
        );
        if (
          !digest ||
          !timingSafeEqual(Buffer.from(digest), Buffer.from(pending.digest))
        )
          return invalid(res);
        update = {
          email: pending.contact,
          emailNormalized: pending.contact,
          emailVerifiedAt: new Date(clock()),
          emailVerificationProvider: 'simulation',
        };
      } else {
        const result = await verifier.check(
          {
            purpose: 'SENSITIVE_ACCOUNT_CHANGE',
            subject: userId,
            destination: pending.contact,
          },
          { challengeId: pending.challengeId, code },
          req.requestId,
        );
        if (result.status !== 'VERIFIED') return invalid(res);
        update = {
          mobileNumber: pending.contact,
          mobileVerifiedAt: new Date(clock()),
          mobileVerificationProvider: 'simulation',
        };
      }
      let changed;
      try {
        changed = await mongoose.connection.transaction(async (session) => {
          if (clock() >= pending.expiresAt) return false;
          const result = await User.updateOne(
            {
              _id: userId,
              role: 'PATIENT',
              status: 'ACTIVE',
              securityVersion: pending.version,
            },
            { $set: update, $inc: { securityVersion: 1 } },
            { session },
          );
          if (result.modifiedCount !== 1) return false;
          await createAuditWriter({
            append: (record) => AuditLog.create([record], { session }),
            clock,
          })({
            eventType: pending.digest ? 'EMAIL_VERIFIED' : 'MOBILE_CHANGED',
            outcome: 'SUCCESS',
            actorAccountId: userId,
            requestId: req.requestId,
          });
          return true;
        });
      } catch (error) {
        if (error?.code === 11000) return invalid(res);
        throw error;
      }
      if (!changed) return invalid(res);
      emailSimulation?.clear(req.sessionID, route);
      codes.delete(pending.challengeId);
      await destroySession(req, res, env);
      return res.sendStatus(204);
    },
  );
}
