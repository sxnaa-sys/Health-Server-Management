import { defenseEnabled } from '../config/defense.js';
import { mountReporting } from '../reporting/routes.js';
import { mountNotificationManagement } from '../notifications/management/routes.js';
import { mountDoctorAppointments } from '../appointments/doctor/routes.js';
import { mountAppointmentManagement } from '../appointments/admin/routes.js';
import { mountBooking } from '../appointments/booking/routes.js';
import { mountAppointmentAvailability } from '../appointments/availability/routes.js';
import { mountServiceAccess } from '../service-access/routes.js';
import { mountScheduling } from '../scheduling/routes.js';
import { mountServiceManagement } from '../catalog/service-management.js';
import { mountDoctorManagement } from '../catalog/doctor-management.js';
import { mountReleasedRecords } from '../patients/released-records.js';
import { mountConsultations } from '../patients/consultations.js';
import { mountDoctorRecords } from '../patients/doctor-records.js';
import { mountPatientDirectory } from '../patients/directory.js';
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';
import { writeSecurityAudit } from './audit.js';
import { issueCsrfToken } from './http.js';
import { User } from './models.js';
import {
  hashPassword,
  needsPasswordUpgrade,
  PasswordCapacityError,
  verifyAndUpgrade,
  verifyPassword,
  supportedPasswordHash,
} from './password.js';
import { idle, staff } from './policy.js';
import { createRateLimiter } from './rate-limit.js';
import {
  hasRecentStaffMfa,
  authenticate,
  authorize,
  destroySession,
  establishSession,
  sessionCollection,
} from './session.js';
import {
  createStaffFlow,
  mfaCodeBody,
  recoveryCodeBody,
  regenerateCodesBody,
} from './staff/flow.js';
import {
  createInvitations,
  invitationInput,
  invitationAcceptance,
  invitationRegeneration,
  invitationRevocation,
  invitationConflict,
} from './staff/invitations.js';
import {
  accountListQuery,
  listStaff,
  lifecycleBody,
  changeDoctorStatus,
  listStaffAudit,
  countActiveDoctors,
} from './staff/accounts.js';
import { mountContactSecurity } from './recovery/contact.js';
import { mountGuardianRoutes } from './guardian/routes.js';
import { mountAccountSecurity } from './recovery/account-security.js';
import {
  localAdminPasswordEnabled,
  localAdminRequest,
} from './staff/local-admin.js';
import {
  adminUsername,
  identifier as contactIdentifier,
  loginBody,
} from './validation.js';

const empty = z.strictObject({});
const accountProjection =
  'role status username +adminLocalOnly firstName lastName activatedAt mobileNumber mobileVerifiedAt emailVerifiedAt +staffSetupProvenance +mobileVerificationProvider +securityVersion +mfaEnabled';
const failure = (res, status, code) =>
  sendError(res, status, code, 'Authentication could not continue.');
const success = (res, data) => res.json({ ok: true, data });
const queryAccount = (id) => User.findById(id).select(accountProjection).lean();

export function eligiblePatient(account, env) {
  if (
    account?.role !== 'PATIENT' ||
    account.status !== 'ACTIVE' ||
    !Number.isFinite(account.mobileVerifiedAt?.getTime()) ||
    !Number.isFinite(account.activatedAt?.getTime())
  )
    return false;
  if (account.mobileVerificationProvider === 'twilio')
    return env.MONGODB_DB_NAME === 'manito_health';
  return (
    account.mobileVerificationProvider === 'simulation' &&
    env.NODE_ENV === 'development' &&
    env.OTP_PROVIDER === 'simulation' &&
    env.REGISTRATION_ENABLED === 'true' &&
    (env.MONGODB_DB_NAME === 'manito_health_registration_dev' ||
      defenseEnabled(env))
  );
}

function safeAccount(account) {
  return {
    id: account._id.toString(),
    role: account.role,
    displayName:
      [account.firstName, account.lastName].filter(Boolean).join(' ') ||
      account.username ||
      '',
    ...(account.adminLocalOnly && { localPasswordOnly: true }),
    maskedMobile:
      account.mobileVerifiedAt && account.mobileNumber
        ? `••• ••• ${account.mobileNumber.slice(-4)}`
        : null,
    emailVerified: Boolean(account.emailVerifiedAt),
  };
}
function sessionView(user, auth, now) {
  return {
    authenticationState: 'AUTHENTICATED',
    user,
    session: {
      idleExpiresAt: auth.lastActivityAt + idle(user.role),
      absoluteExpiresAt: auth.absoluteExpiresAt,
      serverTime: now,
    },
  };
}

// Update only an existing row. An in-flight continuation cannot recreate a logged-out session.
export async function continueStoredSession(
  collection,
  id,
  auth,
  clock,
  role = 'PATIENT',
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await collection.findOne(
      { _id: id, revokedAt: { $exists: false } },
      { projection: { session: 1 } },
    );
    if (!row) return null;
    const data =
      typeof row.session === 'string'
        ? JSON.parse(row.session)
        : structuredClone(row.session);
    const current = data?.auth;
    const now = clock();
    if (
      !current ||
      current.userId !== auth.userId ||
      current.authenticatedAt !== auth.authenticatedAt ||
      now >= current.absoluteExpiresAt ||
      now - current.lastActivityAt >= idle(role)
    )
      return null;
    current.lastActivityAt = Math.max(current.lastActivityAt, now);
    const updated = await collection.updateOne(
      { _id: id, session: row.session, revokedAt: { $exists: false } },
      {
        $set: {
          session:
            typeof row.session === 'string' ? JSON.stringify(data) : data,
        },
      },
    );
    if (updated.matchedCount === 1) return current;
  }
  return null;
}

export async function createLoginRoutes({
  env,
  clock = Date.now,
  accounts = User,
  findAccount = queryAccount,
  audit = writeSecurityAudit,
  limits = createRateLimiter({
    secret: env.SESSION_SECRET,
    clock,
    accountLimit: env.AUTH_ACCOUNT_RATE_LIMIT,
    ipLimit: env.AUTH_IP_RATE_LIMIT,
  }),
  persistActivity = (id, auth, role) =>
    continueStoredSession(
      mongoose.connection.db.collection(sessionCollection),
      id,
      auth,
      clock,
      role,
    ),
}) {
  const dummy = await hashPassword(randomBytes(32).toString('base64url'));
  const router = Router();
  const staffLimits =
    env.STAFF_MFA_ENABLED === 'true'
      ? createRateLimiter({
          secret: env.SESSION_SECRET,
          clock,
          accountLimit: env.STAFF_MFA_ACCOUNT_ATTEMPTS ?? 8,
          ipLimit: env.AUTH_IP_RATE_LIMIT,
        })
      : null;
  const staffFlow = createStaffFlow({
    accounts,
    env,
    clock,
    audit,
    limits: staffLimits,
  });
  const localMode = localAdminPasswordEnabled(env);
  const eligibleSession = (account, req) =>
    eligiblePatient(account, env) ||
    (account?.adminLocalOnly
      ? localAdminRequest(req, account, env)
      : Boolean(
          staffFlow &&
          (account?.role === 'ADMIN' ||
            (account?.role === 'DOCTOR' &&
              account.staffSetupProvenance === 'simulation')),
        ));
  const auth = authenticate({
    clock,
    env,
    findAccount,
    production: env.NODE_ENV === 'production',
    async onExpired(req, userId) {
      const result = await mongoose.connection.db
        .collection(sessionCollection)
        .updateOne(
          { _id: req.sessionID, expiryAudited: { $ne: true } },
          { $set: { expiryAudited: true } },
        );
      if (result.modifiedCount === 1)
        await record('SESSION_EXPIRED', req, 'DENIED', userId);
    },
    onAccount(req, account) {
      if (eligibleSession(account, req))
        req.sessionAccount = safeAccount(account);
    },
  });
  const authenticated = [
    auth,
    authorize(
      ...(staffFlow
        ? ['PATIENT', 'ADMIN', 'DOCTOR']
        : localMode
          ? ['PATIENT', 'ADMIN']
          : ['PATIENT']),
    ),
    (req, res, next) =>
      req.sessionAccount
        ? next()
        : failure(res, 401, 'AUTHENTICATION_REQUIRED'),
  ];
  const record = (eventType, req, outcome, actorAccountId) =>
    audit({ eventType, requestId: req.requestId, outcome, actorAccountId });

  const managementProof = async (req, res, next) => {
    if (!req.principal.localAdminPassword) {
      const recent = hasRecentStaffMfa(req.session.auth, clock());
      delete res.locals.validated.body.currentPassword;
      return recent ? next() : failure(res, 403, 'MFA_REQUIRED');
    }
    const rate = await limits.forBinding(
      'accountSecurity',
      req.principal.userId,
    );
    if (!rate.allowed) {
      res.set('Retry-After', String(rate.retryAfter));
      return failure(res, 429, 'RATE_LIMIT_EXCEEDED');
    }
    const account = await accounts
      .findById(req.principal.userId)
      .select(
        'role status username +adminLocalOnly +passwordHash +securityVersion',
      )
      .lean();
    if (
      !localAdminRequest(req, account, env) ||
      account.status !== 'ACTIVE' ||
      account.securityVersion !== req.session.auth.securityVersion ||
      !res.locals.validated.body.currentPassword ||
      !(await verifyPassword(
        account.passwordHash,
        res.locals.validated.body.currentPassword,
      ))
    ) {
      await record('AUTHORIZATION_DENIED', req, 'DENIED', req.principal.userId);
      return failure(res, 403, 'REAUTHENTICATION_FAILED');
    }
    delete res.locals.validated.body.currentPassword;
    next();
  };
  const invitationMfaProof = (req, res, next) =>
    hasRecentStaffMfa(req.session.auth, clock())
      ? next()
      : failure(res, 403, 'MFA_REQUIRED');
  mountAppointmentAvailability(router, {
    authenticated,
    env,
    clock,
    limits,
    record,
  });
  mountBooking(router, { authenticated, env, clock, limits, record });
  mountAppointmentManagement(router, {
    authenticated,
    env,
    clock,
    limits,
    record,
    managementProof,
  });
  mountDoctorAppointments(router, {
    authenticated,
    env,
    clock,
    limits,
    record,
    managementProof,
  });
  mountServiceAccess(router, { authenticated, env, clock });
  mountScheduling(router, { authenticated, env, clock });
  mountServiceManagement(router, { authenticated, env });
  mountDoctorManagement(router, { authenticated, managementProof, env });
  mountPatientDirectory(router, { authenticated, managementProof, clock, env });
  mountDoctorRecords(router, { authenticated, managementProof, env });
  mountConsultations(router, { authenticated, env, clock });
  mountReleasedRecords(router, { authenticated, env, managementProof, clock });
  mountGuardianRoutes(router, {
    env,
    limits,
    authenticated,
    clock,
    managementProof,
  });

  mountContactSecurity(router, { env, limits, authenticated, clock });
  mountNotificationManagement(router, { env, limits, authenticated, clock });
  mountReporting(router, { env, clock, authenticated });
  mountAccountSecurity(router, {
    env,
    limits,
    authenticated,
    staffFlow,
    clock,
  });

  router.get('/csrf', validateRequest('query', empty), (req, res) =>
    success(res, { csrfToken: issueCsrfToken(req) }),
  );
  router.post(
    '/login',
    validateRequest('query', empty),
    validateRequest('body', loginBody),
    limits.middleware('login', undefined, (req) =>
      record('AUTH_RATE_LIMITED', req, 'DENIED'),
    ),
    async (req, res) => {
      const { identifier, password } = res.locals.validated.body;
      try {
        const former = req.session.auth;
        if (
          former &&
          clock() < former.absoluteExpiresAt &&
          clock() - former.lastActivityAt < idle('PATIENT')
        ) {
          const current = await findAccount(former.userId);
          if (
            eligibleSession(current, req) &&
            current.status === 'ACTIVE' &&
            clock() - former.lastActivityAt < idle(current.role) &&
            former.securityVersion === current.securityVersion
          )
            return failure(res, 409, 'ALREADY_SIGNED_IN');
        }
        const contact = contactIdentifier.safeParse(identifier);
        const username = adminUsername.safeParse(identifier);
        const key = identifier.includes('@')
          ? {
              emailNormalized: identifier,
              ...(staffFlow
                ? {
                    $or: [
                      {
                        emailVerifiedAt: { $type: 'date' },
                        ...(env.AUTH_EMAIL_MODE !== 'simulation' && {
                          emailVerificationProvider: { $ne: 'simulation' },
                        }),
                      },
                      { role: { $in: ['ADMIN', 'DOCTOR'] } },
                    ],
                  }
                : {
                    emailVerifiedAt: { $type: 'date' },
                    ...(env.AUTH_EMAIL_MODE !== 'simulation' && {
                      emailVerificationProvider: { $ne: 'simulation' },
                    }),
                  }),
            }
          : { mobileNumber: contact.data };
        const lookup = (query) =>
          accounts
            .findOne(query)
            .select(`${accountProjection} +passwordHash`)
            .lean();
        const account =
          (username.success &&
            (await lookup({
              role: { $in: ['ADMIN', 'DOCTOR'] },
              username: username.data,
            }))) ||
          (contact.success && (await lookup(key)));
        if (account) {
          const rate = await limits.forBinding(
            'login',
            `account:${account._id}`,
          );
          if (!rate.allowed) {
            await record('AUTH_RATE_LIMITED', req, 'DENIED');
            res.set('Retry-After', String(rate.retryAfter));
            return failure(res, 429, 'RATE_LIMIT_EXCEEDED');
          }
        }
        const validHash = supportedPasswordHash(account?.passwordHash);
        const validPassword = await verifyPassword(
          validHash ? account.passwordHash : dummy,
          password,
        );
        if (
          !validHash ||
          !validPassword ||
          !account ||
          (!eligiblePatient(account, env) &&
            !(
              staff(account.role) &&
              (account.status === 'ACTIVE' ||
                (staffFlow &&
                  eligibleSession(account, req) &&
                  account.status === 'PENDING_SETUP'))
            ))
        ) {
          await record('AUTH_FAILURE', req, 'FAILURE');
          return failure(res, 401, 'INVALID_CREDENTIALS');
        }
        if (staff(account.role) && !localAdminRequest(req, account, env)) {
          const challenge =
            !account.adminLocalOnly && (await staffFlow?.start(req, account));
          if (challenge) return success(res, challenge);
          await record(
            'AUTHORIZATION_DENIED',
            req,
            'DENIED',
            String(account._id),
          );
          return failure(res, 403, 'MFA_REQUIRED');
        }
        if (needsPasswordUpgrade(account.passwordHash)) {
          const { upgradedHash } = await verifyAndUpgrade(
            account.passwordHash,
            password,
          );
          if (upgradedHash)
            await accounts.updateOne(
              { _id: account._id, passwordHash: account.passwordHash },
              { $set: { passwordHash: upgradedHash } },
            );
        }
        // Recheck the version and eligibility before creating an opaque session.
        const current = await findAccount(String(account._id));
        if (
          !(
            eligiblePatient(current, env) ||
            localAdminRequest(req, current, env)
          ) ||
          current.securityVersion !== account.securityVersion
        )
          return failure(res, 401, 'INVALID_CREDENTIALS');
        await establishSession(
          req,
          { ...current, id: String(current._id) },
          env,
          { clock, audit },
        );
        try {
          await record('AUTH_SUCCESS', req, 'SUCCESS', String(current._id));
        } catch (error) {
          await destroySession(req, res, env);
          throw error;
        }
        return success(
          res,
          sessionView(safeAccount(current), req.session.auth, clock()),
        );
      } catch (error) {
        if (error instanceof PasswordCapacityError) res.set('Retry-After', '2');
        return failure(res, 503, 'SERVICE_UNAVAILABLE');
      }
    },
  );

  if (staffFlow) {
    const invitations = createInvitations({ env, clock });
    const adminOnly = [...authenticated, authorize('ADMIN')];
    router.get(
      '/staff/overview',
      ...adminOnly,
      validateRequest('query', empty),
      async (_req, res) =>
        success(res, { activeDoctors: await countActiveDoctors() }),
    );
    router.get(
      '/staff/accounts',
      ...adminOnly,
      validateRequest('query', accountListQuery),
      async (_req, res) =>
        success(res, await listStaff(res.locals.validated.query)),
    );
    router.get(
      '/staff/audit',
      ...adminOnly,
      validateRequest('query', empty),
      async (_req, res) => success(res, await listStaffAudit()),
    );
    for (const [action, status] of [
      ['suspend', 'SUSPENDED'],
      ['reactivate', 'ACTIVE'],
    ]) {
      router.post(
        '/staff/accounts/' + action,
        ...adminOnly,
        staffLimits.middleware('mfa'),
        validateRequest('query', empty),
        validateRequest('body', lifecycleBody),
        managementProof,
        async (req, res) =>
          (await changeDoctorStatus(
            req,
            res.locals.validated.body,
            status,
            clock,
          ))
            ? res.sendStatus(204)
            : failure(res, 409, 'ACCOUNT_TRANSITION_DENIED'),
      );
    }
    const invitationRate = limits.middleware('invitation');
    router.get(
      '/staff/invitations',
      validateRequest('query', empty),
      ...adminOnly,
      async (req, res) => success(res, await invitations.list(req)),
    );
    router.post(
      '/staff/invitations',
      validateRequest('query', empty),
      ...adminOnly,
      invitationRate,
      validateRequest('body', invitationInput),
      invitationMfaProof,
      async (req, res) => {
        try {
          return success(
            res,
            await invitations.issue(req, res.locals.validated.body),
          );
        } catch (error) {
          if (invitationConflict(error))
            return failure(res, 409, 'INVITATION_UNAVAILABLE');
          throw error;
        }
      },
    );
    router.post(
      '/staff/invitations/regenerate',
      validateRequest('query', empty),
      ...adminOnly,
      invitationRate,
      validateRequest('body', invitationRegeneration),
      invitationMfaProof,
      async (req, res) => {
        const result = await invitations.regenerate(
          req,
          res.locals.validated.body,
        );
        if (result.code) return failure(res, 409, result.code);
        return success(res, result);
      },
    );
    router.post(
      '/staff/invitations/revoke',
      validateRequest('query', empty),
      ...adminOnly,
      invitationRate,
      validateRequest('body', invitationRevocation),
      managementProof,
      async (req, res) =>
        (await invitations.revoke(req, res.locals.validated.body.id))
          ? res.sendStatus(204)
          : failure(res, 409, 'INVITATION_UNAVAILABLE'),
    );
    router.post(
      '/staff/invitations/accept',
      validateRequest('query', empty),
      invitationRate,
      validateRequest('body', invitationAcceptance),
      async (req, res) => {
        if (req.session.auth)
          return failure(res, 409, 'INVITATION_ACTIVE_SESSION');
        const account = await invitations.accept(
          req,
          res.locals.validated.body,
        );
        if (account.code) {
          const status = {
            INVITATION_INVALID: 404,
            INVITATION_USED: 409,
            INVITATION_EXPIRED: 410,
            INVITATION_PASSWORD_INVALID: 422,
          }[account.code];
          return failure(res, status, account.code);
        }
        try {
          const challenge = await staffFlow.start(req, account);
          if (challenge) return success(res, challenge);
        } catch {
          // The password is already established. Normal pending-account login can resume MFA.
        }
        return failure(res, 503, 'INVITATION_SETUP_UNAVAILABLE');
      },
    );

    const staffResponse = (res, data) => {
      if (data?.expired) return failure(res, 401, 'STAFF_SETUP_EXPIRED');
      if (data?.retryAfter) {
        res.set('Retry-After', String(data.retryAfter));
        return failure(res, 429, 'RATE_LIMIT_EXCEEDED');
      }
      return data
        ? success(res, data)
        : failure(res, 401, 'MFA_VERIFICATION_FAILED');
    };
    router.post(
      '/mfa/replace/start',
      ...authenticated,
      authorize('ADMIN', 'DOCTOR'),
      validateRequest('query', empty),
      validateRequest('body', regenerateCodesBody),
      staffLimits.middleware('mfa'),
      async (req, res) =>
        staffResponse(
          res,
          await staffFlow.startReplacement(req, res.locals.validated.body),
        ),
    );
    router.post(
      '/mfa/replace/confirm',
      ...authenticated,
      authorize('ADMIN', 'DOCTOR'),
      validateRequest('query', empty),
      validateRequest('body', mfaCodeBody),
      staffLimits.middleware('mfa'),
      async (req, res) => {
        const result = await staffFlow.confirmReplacement(
          req,
          res.locals.validated.body.code,
        );
        if (result?.recoveryCodes) await destroySession(req, res, env);
        return staffResponse(res, result);
      },
    );
    router.post(
      '/mfa/recovery/regenerate',
      ...authenticated,
      authorize('ADMIN', 'DOCTOR'),
      validateRequest('query', empty),
      validateRequest('body', regenerateCodesBody),
      staffLimits.middleware('mfa'),
      async (req, res) =>
        staffResponse(
          res,
          await staffFlow.regenerateRecovery(req, res.locals.validated.body),
        ),
    );
    router.get(
      '/mfa/status',
      validateRequest('query', empty),
      async (req, res) => staffResponse(res, await staffFlow.status(req)),
    );
    router.post(
      '/mfa/enrollment/start',
      validateRequest('query', empty),
      validateRequest('body', empty),
      staffLimits.middleware('mfa'),
      async (req, res) => staffResponse(res, await staffFlow.enroll(req)),
    );
    for (const [path, enrollment, recovery] of [
      ['/mfa/enrollment/confirm', true],
      ['/mfa/verify', false],
      ['/mfa/recovery', false, true],
    ]) {
      router.post(
        path,
        validateRequest('query', empty),
        validateRequest('body', recovery ? recoveryCodeBody : mfaCodeBody),
        staffLimits.middleware('mfa'),
        async (req, res) => {
          const verified = await staffFlow.verify(
            req,
            res.locals.validated.body.code,
            enrollment,
            recovery,
          );
          if (!verified?.account) return staffResponse(res, verified);
          if (enrollment && verified.account.role === 'DOCTOR') {
            await destroySession(req, res, env);
            return success(res, {
              authenticationState: 'DOCTOR_SETUP_COMPLETE',
              recoveryCodes: verified.recoveryCodes,
            });
          }
          return success(res, {
            ...sessionView(
              safeAccount(verified.account),
              req.session.auth,
              clock(),
            ),
            ...(verified.recoveryCodes && {
              recoveryCodes: verified.recoveryCodes,
            }),
          });
        },
      );
    }
  }

  router.get(
    '/me',
    validateRequest('query', empty),
    ...authenticated,
    (req, res) =>
      success(res, sessionView(req.sessionAccount, req.session.auth, clock())),
  );
  router.post(
    '/session/continue',
    validateRequest('query', empty),
    validateRequest('body', empty),
    ...authenticated,
    limits.middleware('sessionContinue'),
    async (req, res) => {
      const updated = await persistActivity(
        req.sessionID,
        req.session.auth,
        req.principal.role,
      );
      if (!updated) return failure(res, 401, 'SESSION_EXPIRED');
      await record('SESSION_CONTINUED', req, 'SUCCESS', req.principal.userId);
      return success(res, sessionView(req.sessionAccount, updated, clock()));
    },
  );
  router.post(
    '/logout',
    validateRequest('query', empty),
    validateRequest('body', empty),
    async (req, res) => {
      const auth = req.session.auth;
      await destroySession(req, res, env);
      if (auth) await record('SESSION_REVOKED', req, 'SUCCESS', auth.userId);
      return res.sendStatus(204);
    },
  );
  return router;
}
