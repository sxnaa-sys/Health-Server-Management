import mongoose from 'mongoose';
import { ROLES } from '@manito/shared';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { createAuditWriter } from '../audit.js';
import { AuditLog, User } from '../models.js';
import { hashPassword, verifyPassword } from '../password.js';
import { idle, staff } from '../policy.js';
import {
  cookieOptions,
  destroySession,
  sessionCollection,
} from '../session.js';
import {
  administratorPassword,
  loginPassword,
  newPassword,
} from '../validation.js';
import { mfaCodeBody } from '../staff/flow.js';

const empty = z.strictObject({});
const reauthentication = z.strictObject({
  currentPassword: loginPassword,
  code: mfaCodeBody.shape.code.optional(),
  confirmed: z.literal(true),
});
const changeBody = reauthentication.extend({ newPassword });
const changeAdminBody = reauthentication.extend({
  newPassword: administratorPassword,
});
const validateChange = validateRequest('body', changeBody);
const validateAdminChange = validateRequest('body', changeAdminBody);
const validatePasswordChange = (req, res, next) =>
  (req.principal.role === ROLES.ADMIN ? validateAdminChange : validateChange)(
    req,
    res,
    next,
  );

const revokeBody = z.strictObject({
  reference: z.uuid(),
  confirmed: z.literal(true),
});
const events = [
  'SESSION_REVOKED',
  'EMAIL_VERIFIED',
  'MOBILE_CHANGED',
  'MFA_REPLACED',
  'MFA_RECOVERY_USED',
  'MFA_RECOVERY_REGENERATED',
  'PASSWORD_RESET',
  'PASSWORD_CHANGED',
  'ALL_SESSIONS_REVOKED',
];

export function mountAccountSecurity(
  router,
  { env, limits, authenticated, staffFlow, clock },
) {
  const sessions = () => mongoose.connection.db.collection(sessionCollection);
  const scoped = (req) => ({
    revokedAt: { $exists: false },
    'session.auth.userId': req.principal.userId,
    'session.auth.securityVersion': req.session.auth.securityVersion,
    'session.auth.absoluteExpiresAt': { $gt: clock() },
    'session.auth.lastActivityAt': { $gt: clock() - idle(req.principal.role) },
  });
  router.get(
    '/security/sessions',
    ...authenticated,
    validateRequest('query', empty),
    async (req, res) => {
      const rows = await sessions()
        .find(
          {
            ...scoped(req),
            'session.auth.managementRef': { $type: 'string' },
          },
          { projection: { 'session.auth': 1 } },
        )
        .sort({ 'session.auth.authenticatedAt': -1 })
        .limit(30)
        .toArray();
      res.json({
        ok: true,
        data: rows.map(({ _id, session: { auth } }) => ({
          reference: auth.managementRef,
          current: _id === req.sessionID,
          createdAt: auth.authenticatedAt,
          lastActivityAt: auth.lastActivityAt,
          expiresAt: Math.min(
            auth.absoluteExpiresAt,
            auth.lastActivityAt + idle(req.principal.role),
          ),
        })),
      });
    },
  );
  router.post(
    '/security/sessions/revoke',
    ...authenticated,
    validateRequest('query', empty),
    validateRequest('body', revokeBody),
    limits.middleware('accountSecurity'),
    async (req, res) => {
      const { reference } = res.locals.validated.body;
      const removed = await mongoose.connection.transaction(async (session) => {
        const target = await sessions().findOneAndUpdate(
          {
            ...scoped(req),
            'session.auth.managementRef': reference,
          },
          { $set: { revokedAt: new Date(clock()) } },
          { session, projection: { _id: 1 } },
        );
        if (!target) return null;
        await createAuditWriter({
          append: (record) => AuditLog.create([record], { session }),
          clock,
        })({
          eventType: 'SESSION_REVOKED',
          outcome: 'SUCCESS',
          actorAccountId: req.principal.userId,
          requestId: req.requestId,
        });
        return target;
      });
      if (!removed)
        return sendError(
          res,
          404,
          'SESSION_NOT_FOUND',
          'The session is unavailable.',
        );
      if (removed._id === req.sessionID) {
        req.session = null;
        res.clearCookie(env.SESSION_COOKIE_NAME, cookieOptions(env));
      }
      return res.json({
        ok: true,
        data: { current: removed._id === req.sessionID },
      });
    },
  );
  router.get(
    '/security/activity',
    ...authenticated,
    validateRequest('query', empty),
    async (req, res) => {
      const accountId = req.principal.userId;
      const activity = await AuditLog.find({
        eventType: { $in: events },
        $or: [{ actorAccountId: accountId }, { targetReference: accountId }],
        outcome: 'SUCCESS',
      })
        .sort({ occurredAt: -1 })
        .limit(20)
        .select('eventType occurredAt -_id')
        .lean();
      res.json({ ok: true, data: activity });
    },
  );

  for (const [path, event] of [
    ['/security/password', 'PASSWORD_CHANGED'],
    ['/security/sign-out-all', 'ALL_SESSIONS_REVOKED'],
  ]) {
    router.post(
      path,
      ...authenticated,
      validateRequest('query', empty),
      event === 'PASSWORD_CHANGED'
        ? validatePasswordChange
        : validateRequest('body', reauthentication),
      limits.middleware('accountSecurity'),
      async (req, res) => {
        const accountId = req.principal.userId;
        const {
          currentPassword,
          code,
          newPassword: replacement,
        } = res.locals.validated.body;
        const denied = () =>
          sendError(
            res,
            403,
            'REAUTHENTICATION_FAILED',
            'Account security verification failed.',
          );
        const rate = await limits.forBinding('accountSecurity', accountId);
        if (!rate.allowed) {
          res.set('Retry-After', String(rate.retryAfter));
          return sendError(
            res,
            429,
            'RATE_LIMIT_EXCEEDED',
            'Too many requests.',
          );
        }
        const current = await User.findById(accountId)
          .select(
            'role status +passwordHash +securityVersion +mfaEnabled +staffMfaSecret +staffMfaCounter',
          )
          .lean();
        if (
          !current ||
          current.status !== 'ACTIVE' ||
          current.securityVersion !== req.session.auth.securityVersion ||
          !(await verifyPassword(current.passwordHash, currentPassword))
        )
          return denied();
        const mfa =
          staff(current.role) && !req.principal.localAdminPassword
            ? staffFlow?.actionProof(current, code)
            : {};
        if (!mfa) return denied();
        const patch = replacement
          ? {
              passwordHash: await hashPassword(replacement),
              passwordChangedAt: new Date(clock()),
            }
          : {};
        const changed = await mongoose.connection.transaction(
          async (session) => {
            const outcome = await User.updateOne(
              {
                _id: accountId,
                status: 'ACTIVE',
                securityVersion: current.securityVersion,
                ...mfa.filter,
              },
              {
                $inc: { securityVersion: 1 },
                ...(replacement || mfa.set
                  ? { $set: { ...patch, ...mfa.set } }
                  : {}),
                $unset: { staffChallengeNonce: 1, staffPendingMfa: 1 },
              },
              { session },
            );
            if (outcome.modifiedCount !== 1) return false;
            await createAuditWriter({
              append: (record) => AuditLog.create([record], { session }),
              clock,
            })({
              eventType: event,
              outcome: 'SUCCESS',
              actorAccountId: accountId,
              requestId: req.requestId,
            });
            return true;
          },
        );
        if (!changed) return denied();
        await destroySession(req, res, env);
        return res.sendStatus(204);
      },
    );
  }
}
