import { randomUUID } from 'node:crypto';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import { z } from 'zod';
import { sendError } from '../middleware/errors.js';
import { absolute, idle, roles, staff } from './policy.js';
import { User } from './models.js';
import { objectId } from './validation.js';
import { issueCsrfToken } from './http.js';
import { localAdminRequest } from './staff/local-admin.js';
import { writeSecurityAudit } from './audit.js';

export const sessionCollection = 'auth_sessions';
const timestamp = z.number().int().nonnegative();
const metadata = z.strictObject({
  userId: objectId,
  securityVersion: z.number().int().nonnegative(),
  authenticatedAt: timestamp,
  lastActivityAt: timestamp,
  absoluteExpiresAt: timestamp,
  mfaVerifiedAt: timestamp.optional(),
  localAdminPassword: z.literal(true).optional(),
  managementRef: z.uuid().optional(),
});
export function cookieOptions(env) {
  return {
    httpOnly: true,
    secure:
      env.NODE_ENV === 'production' || env.SESSION_COOKIE_SECURE === 'true',
    sameSite: 'lax',
    path: '/',
  };
}
export function createMongoSessionStore(connection, env) {
  if (!connection.getClient())
    throw new Error('Session database is unavailable');
  const store = MongoStore.create({
    client: connection.getClient(),
    dbName: connection.name,
    collectionName: sessionCollection,
    autoRemove: 'disabled',
    serialize: (value) => JSON.parse(JSON.stringify(value)),
    unserialize: (value) =>
      typeof value === 'string' ? JSON.parse(value) : value,
    ttl: Math.max(
      env.STAFF_ABSOLUTE_SESSION_TIMEOUT_SECONDS,
      env.PATIENT_ABSOLUTE_SESSION_TIMEOUT_SECONDS,
      env.REGISTRATION_ENABLED === 'true' ? 86400 : 0,
    ),
    touchAfter: 300,
  });
  const get = store.get.bind(store);
  store.get = (sid, callback) => {
    void connection.db
      .collection(sessionCollection)
      .findOne(
        { _id: sid, revokedAt: { $type: 'date' } },
        { projection: { _id: 1 } },
      )
      .then(
        (revoked) => (revoked ? callback(null, null) : get(sid, callback)),
        callback,
      );
  };
  store.destroy = (sid, callback) => {
    void connection.db
      .collection(sessionCollection)
      .updateOne({ _id: sid }, { $set: { revokedAt: new Date() } })
      .then(
        () => callback?.(),
        (error) => callback?.(error),
      );
  };
  return store;
}
export function sessionMiddleware(env, store) {
  if (
    !env.SESSION_SECRET ||
    !store ||
    (env.NODE_ENV === 'production' && !(store instanceof MongoStore))
  )
    throw new Error(
      'A persistent session store and signing secret are required',
    );
  return session({
    store,
    secret: env.SESSION_SECRET,
    name: env.SESSION_COOKIE_NAME,
    cookie: cookieOptions(env),
    resave: false,
    saveUninitialized: false,
    rolling: false,
  });
}
const invoke = (state, method) =>
  new Promise((resolve, reject) => {
    state[method]((error) => (error ? reject(error) : resolve()));
  });

export async function establishSession(
  req,
  account,
  env,
  { clock = Date.now, mfaVerifiedAt, audit = writeSecurityAudit } = {},
) {
  const now = clock();
  const localAdminPassword = localAdminRequest(req, account, env);
  if (
    !roles.includes(account.role) ||
    account.status !== 'ACTIVE' ||
    (env.NODE_ENV === 'production' &&
      account.mobileVerificationProvider === 'simulation') ||
    (account.adminLocalOnly && !localAdminPassword) ||
    (staff(account.role) &&
      !localAdminPassword &&
      (!account.mfaEnabled ||
        !Number.isSafeInteger(mfaVerifiedAt) ||
        mfaVerifiedAt < 0 ||
        mfaVerifiedAt > now ||
        now - mfaVerifiedAt >= 300_000))
  )
    throw new Error('Account is not eligible for session issuance');
  const auth = metadata.parse({
    userId: account.id,
    securityVersion: account.securityVersion,
    authenticatedAt: now,
    managementRef: randomUUID(),
    lastActivityAt: now,
    absoluteExpiresAt: now + absolute(account.role, env),
    ...(localAdminPassword
      ? { localAdminPassword: true }
      : staff(account.role) && { mfaVerifiedAt }),
  });
  await invoke(req.session, 'regenerate');
  req.session.auth = auth;
  issueCsrfToken(req);
  await invoke(req.session, 'save');
  if (req.requestId) {
    try {
      await audit({
        eventType: 'SESSION_CREATED',
        actorAccountId: account.id,
        outcome: 'SUCCESS',
        requestId: req.requestId,
        metadata: { role: account.role },
      });
    } catch (error) {
      await invoke(req.session, 'destroy');
      throw error;
    }
  }
}
export async function destroySession(req, res, env) {
  if (req.session) await invoke(req.session, 'destroy');
  res.clearCookie(env.SESSION_COOKIE_NAME, cookieOptions(env));
}
export async function revokeAccountSessions(
  userId,
  expectedVersion,
  accounts = User,
) {
  const id = objectId.parse(userId);
  if (
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    expectedVersion >= Number.MAX_SAFE_INTEGER
  )
    throw new Error('Invalid account version');
  const result = await accounts.updateOne(
    { _id: id, securityVersion: expectedVersion },
    { $inc: { securityVersion: 1 } },
  );
  return result.modifiedCount === 1;
}
async function currentAccount(id) {
  const result = await User.findById(id)
    .select(
      'role status username +adminLocalOnly +securityVersion +mfaEnabled +mobileVerificationProvider',
    )
    .lean();
  return result;
}

export function hasRecentStaffMfa(auth, now) {
  const age = now - auth?.mfaVerifiedAt;
  return Number.isSafeInteger(auth?.mfaVerifiedAt) && age >= 0 && age < 300_000;
}

export function reportingSessionValid(
  session,
  principal,
  now,
  requiresRecentMfa,
) {
  const checked = metadata.safeParse(session?.auth);
  if (!checked.success) return false;
  const auth = checked.data;
  return (
    auth.userId === principal.userId &&
    auth.securityVersion === principal.securityVersion &&
    !auth.localAdminPassword &&
    auth.authenticatedAt <= auth.lastActivityAt &&
    auth.lastActivityAt <= now &&
    now < auth.absoluteExpiresAt &&
    now - auth.lastActivityAt < idle('ADMIN') &&
    Number.isSafeInteger(auth.mfaVerifiedAt) &&
    auth.mfaVerifiedAt <= auth.authenticatedAt &&
    (!requiresRecentMfa || hasRecentStaffMfa(auth, now))
  );
}

export function authenticate({
  clock = Date.now,
  findAccount = currentAccount,
  qualifyingActivity = false,
  onAccount,
  onExpired,
  env,
  production = process.env.NODE_ENV === 'production',
} = {}) {
  return async (req, res, next) => {
    const parsed = metadata.safeParse(req.session?.auth);
    const unauthorized = () =>
      sendError(
        res,
        401,
        'AUTHENTICATION_REQUIRED',
        'Authentication is required.',
      );
    if (!parsed.success) return unauthorized();
    const {
      userId,
      authenticatedAt,
      lastActivityAt,
      absoluteExpiresAt,
      securityVersion,
      mfaVerifiedAt,
      localAdminPassword,
    } = parsed.data;
    try {
      const now = clock();
      const expired = async () => {
        await onExpired?.(req, userId);
        return sendError(
          res,
          401,
          'SESSION_EXPIRED',
          'The session has expired.',
        );
      };
      if (
        now < authenticatedAt ||
        lastActivityAt < authenticatedAt ||
        now < lastActivityAt ||
        now >= absoluteExpiresAt
      )
        return await expired();
      const account = await findAccount(userId);
      if (
        !account ||
        !roles.includes(account.role) ||
        account.status !== 'ACTIVE' ||
        (production && account.mobileVerificationProvider === 'simulation') ||
        account.securityVersion !== securityVersion
      )
        return unauthorized();
      if (
        (localAdminPassword || account.adminLocalOnly) &&
        !(
          localAdminPassword &&
          !production &&
          localAdminRequest(req, account, env)
        )
      )
        return unauthorized();
      if (now - lastActivityAt >= idle(account.role)) return await expired();
      if (
        staff(account.role) &&
        !localAdminPassword &&
        (!account.mfaEnabled ||
          mfaVerifiedAt === undefined ||
          mfaVerifiedAt > authenticatedAt)
      )
        return sendError(
          res,
          403,
          'MFA_REQUIRED',
          'Staff verification is required.',
        );
      req.principal = Object.freeze(
        Object.defineProperty(
          {
            userId,
            role: account.role,
            accountStatus: account.status,
            mfaVerified: staff(account.role) && !localAdminPassword,
            ...(localAdminPassword && { localAdminPassword: true }),
          },
          'securityVersion',
          { value: securityVersion },
        ),
      );
      if (qualifyingActivity && now > lastActivityAt) {
        // Routes opt in only for intentional application interactions.
        req.session.auth.lastActivityAt = now;
      }
      onAccount?.(req, account);
      next();
    } catch {
      return sendError(
        res,
        503,
        'SERVICE_UNAVAILABLE',
        'Authentication is temporarily unavailable.',
      );
    }
  };
}
export function authorize(...allowed) {
  if (!allowed.length || allowed.some((role) => !roles.includes(role)))
    throw new Error('Invalid allowed roles');
  return (req, res, next) => {
    const principal = req.principal;
    if (!principal)
      return sendError(
        res,
        401,
        'AUTHENTICATION_REQUIRED',
        'Authentication is required.',
      );
    if (
      principal.accountStatus !== 'ACTIVE' ||
      !allowed.includes(principal.role) ||
      (staff(principal.role) &&
        !principal.mfaVerified &&
        !(principal.role === 'ADMIN' && principal.localAdminPassword))
    )
      return sendError(res, 403, 'ACCESS_DENIED', 'Access is denied.');
    next();
  };
}
