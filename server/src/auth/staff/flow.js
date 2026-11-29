import mongoose from 'mongoose';
import { createAuditWriter } from '../audit.js';
import { AuditLog } from '../models.js';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { verifyPassword } from '../password.js';
import { loginPassword } from '../validation.js';
import { issueCsrfToken } from '../http.js';
import { establishSession } from '../session.js';
import {
  acceptedTotpCounter,
  createMfaEnrollment,
  decryptMfaSecret,
  generateRecoveryCodes,
  renderMfaSetup,
  recoveryDigest,
} from './mfa.js';

export const mfaCodeBody = z.strictObject({
  code: z.string().regex(/^[0-9]{6}$/),
});

export const recoveryCodeBody = z.strictObject({
  code: z.string().regex(/^[a-f0-9]{32}$/),
});

export const regenerateCodesBody = z.strictObject({
  password: loginPassword,
  code: mfaCodeBody.shape.code,
  confirmed: z.literal(true),
});

const regenerate = (req) =>
  new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });

export function createStaffFlow({ accounts, env, clock, audit, limits }) {
  if (env.STAFF_MFA_ENABLED !== 'true') return null;
  const version = env.STAFF_MFA_KEY_VERSION;
  const keyring = new Map([
    [version, Buffer.from(env.STAFF_MFA_ENCRYPTION_KEY, 'base64url')],
  ]);
  const recoveryKey = Buffer.from(env.STAFF_RECOVERY_KEY, 'base64url');
  const privateFields =
    'username +adminLocalOnly +staffSetupProvenance +staffChallengeNonce +staffMfaSecret +staffMfaCounter +mfaEnabled +securityVersion email role status';
  const current = (id) => accounts.findById(id).select(privateFields).lean();
  const contextLifetime = env.STAFF_MFA_CHALLENGE_SECONDS * 1000;
  const eligible = (account) =>
    ((account?.role === 'ADMIN' && !account.adminLocalOnly) ||
      (account?.role === 'DOCTOR' &&
        account.staffSetupProvenance === 'simulation')) &&
    ((account.status === 'PENDING_SETUP' && !account.mfaEnabled) ||
      (account.status === 'ACTIVE' &&
        account.mfaEnabled &&
        account.staffMfaSecret));
  const now = () => new Date(clock());
  const result = (authenticationState) => ({ authenticationState });
  const auditEvent = (req, account, eventType, outcome) =>
    audit({
      eventType,
      actorAccountId: String(account._id),
      requestId: req.requestId,
      outcome,
    });

  async function read(req) {
    const challenge = req.session?.staffChallenge;
    if (!challenge || clock() >= challenge.expiresAt || req.session.auth)
      return null;
    const account = await current(challenge.accountId);
    if (
      !eligible(account) ||
      account.securityVersion !== challenge.securityVersion ||
      account.staffChallengeNonce !== challenge.nonce ||
      (account.status === 'PENDING_SETUP') !== challenge.enrolling
    )
      return null;
    return { account, challenge };
  }
  const view = (enrolling) =>
    result(enrolling ? 'MFA_ENROLLMENT_REQUIRED' : 'MFA_VERIFICATION_REQUIRED');

  return {
    actionProof(account, code) {
      if (!account.mfaEnabled || !account.staffMfaSecret || !code) return null;
      const secret = decryptMfaSecret(account.staffMfaSecret, {
        accountId: String(account._id),
        keyring,
      });
      const counter = acceptedTotpCounter(
        secret,
        code,
        clock(),
        account.staffMfaCounter,
      );
      return counter === null
        ? null
        : {
            filter: {
              staffMfaCounter: account.staffMfaCounter,
              mfaEnabled: true,
            },
            set: { staffMfaCounter: counter },
          };
    },
    async start(req, account) {
      const fresh = await current(account._id);
      if (!eligible(fresh) || fresh.securityVersion !== account.securityVersion)
        return null;
      await regenerate(req);
      const nonce = randomBytes(32).toString('base64url');
      const updated = await accounts.updateOne(
        {
          _id: fresh._id,
          status: fresh.status,
          securityVersion: fresh.securityVersion,
        },
        { $set: { staffChallengeNonce: nonce } },
      );
      if (!updated.matchedCount) return null;
      req.session.staffChallenge = {
        accountId: String(fresh._id),
        nonce,
        securityVersion: fresh.securityVersion,
        expiresAt: clock() + contextLifetime,
        enrolling: fresh.status === 'PENDING_SETUP',
      };
      issueCsrfToken(req);
      return view(req.session.staffChallenge.enrolling);
    },
    async status(req) {
      const context = await read(req);
      return context ? view(context.challenge.enrolling) : null;
    },
    async enroll(req) {
      const context = await read(req);
      if (!context) return { expired: true };
      if (!context.challenge.enrolling) return null;
      const rate = await limits.forBinding(
        'mfa',
        `enroll:${context.challenge.accountId}`,
      );
      if (!rate.allowed) return { retryAfter: rate.retryAfter };
      const { account, challenge } = context;
      const label = account.username ?? account.email;
      const filter = {
        _id: account._id,
        role: account.role,
        status: 'PENDING_SETUP',
        securityVersion: challenge.securityVersion,
        mfaEnabled: false,
        staffChallengeNonce: challenge.nonce,
      };
      const activeEnrollment = () => ({
        ...filter,
        'staffPendingMfa.enrollmentId': challenge.nonce,
        'staffPendingMfa.expiresAt': { $gt: now() },
      });
      const existing = async () => {
        const stored = await accounts
          .findOne(activeEnrollment())
          .select('+staffPendingMfa')
          .lean();
        if (!stored) return null;
        return renderMfaSetup(
          decryptMfaSecret(stored.staffPendingMfa.encryptedSecret, {
            accountId: challenge.accountId,
            keyring,
          }),
          label,
        );
      };
      const previous = await existing();
      if (previous) return previous;
      const { encryptedSecret, setup } = await createMfaEnrollment(label, {
        accountId: challenge.accountId,
        keyring,
        version,
      });
      if (clock() >= challenge.expiresAt) return { expired: true };
      const matched = await accounts.updateOne(
        {
          ...filter,
          $or: [
            { 'staffPendingMfa.enrollmentId': { $ne: challenge.nonce } },
            { 'staffPendingMfa.expiresAt': { $lte: now() } },
          ],
        },
        {
          $set: {
            staffPendingMfa: {
              enrollmentId: challenge.nonce,
              encryptedSecret,
              expiresAt: new Date(
                Math.min(
                  challenge.expiresAt,
                  clock() + env.STAFF_MFA_ENROLLMENT_SECONDS * 1000,
                ),
              ),
            },
          },
        },
      );
      return matched.matchedCount ? setup : existing();
    },
    async startReplacement(req, { password, code }) {
      const id = req.principal.userId;
      const rate = await limits.forBinding('mfa', `replace:${id}`);
      if (!rate.allowed) return { retryAfter: rate.retryAfter };
      const account = await accounts
        .findById(id)
        .select(privateFields + ' +passwordHash')
        .lean();
      if (
        !eligible(account) ||
        account.status !== 'ACTIVE' ||
        account.securityVersion !== req.session.auth.securityVersion ||
        !(await verifyPassword(account.passwordHash, password))
      )
        return null;
      const proof = this.actionProof(account, code);
      if (!proof) return null;
      const { encryptedSecret, setup } = await createMfaEnrollment(
        account.username ?? account.email,
        { accountId: id, keyring, version },
      );
      const enrollmentId = randomBytes(32).toString('base64url');
      const expiresAt = new Date(
        clock() + env.STAFF_MFA_ENROLLMENT_SECONDS * 1000,
      );
      const result = await accounts.updateOne(
        {
          _id: id,
          status: 'ACTIVE',
          securityVersion: account.securityVersion,
          ...proof.filter,
        },
        {
          $set: {
            ...proof.set,
            staffPendingMfa: { enrollmentId, encryptedSecret, expiresAt },
          },
        },
      );
      if (result.modifiedCount !== 1) return null;
      req.session.mfaReplacement = {
        enrollmentId,
        expiresAt: expiresAt.getTime(),
      };
      return setup;
    },
    async confirmReplacement(req, code) {
      const id = req.principal.userId;
      const rate = await limits.forBinding('mfa', `confirm-replacement:${id}`);
      if (!rate.allowed) return { retryAfter: rate.retryAfter };
      const draft = req.session.mfaReplacement;
      if (!draft || draft.expiresAt <= clock()) return null;
      const filter = {
        _id: id,
        status: 'ACTIVE',
        mfaEnabled: true,
        securityVersion: req.session.auth.securityVersion,
        'staffPendingMfa.enrollmentId': draft.enrollmentId,
        'staffPendingMfa.expiresAt': { $gt: now() },
      };
      const account = await accounts
        .findOne(filter)
        .select('+staffPendingMfa')
        .lean();
      if (!account) return null;
      const { encryptedSecret } = account.staffPendingMfa;
      const secret = decryptMfaSecret(encryptedSecret, {
        accountId: id,
        keyring,
      });
      const counter = acceptedTotpCounter(secret, code, clock());
      if (counter === null) return null;
      const { codes, digests } = generateRecoveryCodes(recoveryKey, id);
      const changed = await mongoose.connection.transaction(async (session) => {
        if (draft.expiresAt <= clock()) return false;
        const result = await accounts.updateOne(
          filter,
          {
            $inc: { securityVersion: 1 },
            $set: {
              staffMfaSecret: encryptedSecret,
              staffMfaCounter: counter,
              staffRecoveryDigests: digests,
            },
            $unset: { staffPendingMfa: 1, staffChallengeNonce: 1 },
          },
          { session },
        );
        if (result.modifiedCount !== 1) return false;
        await createAuditWriter({
          append: (event) => AuditLog.create([event], { session }),
          clock,
        })({
          eventType: 'MFA_REPLACED',
          actorAccountId: id,
          outcome: 'SUCCESS',
          requestId: req.requestId,
        });
        return true;
      });
      return changed ? { recoveryCodes: codes } : null;
    },
    async regenerateRecovery(req, { password, code }) {
      const id = req.principal.userId;
      const rate = await limits.forBinding('mfa', `regenerate:${id}`);
      if (!rate.allowed) return { retryAfter: rate.retryAfter };
      const account = await accounts
        .findById(id)
        .select(privateFields + ' +passwordHash')
        .lean();
      if (
        !eligible(account) ||
        account.status !== 'ACTIVE' ||
        account.securityVersion !== req.session.auth.securityVersion ||
        !(await verifyPassword(account.passwordHash, password))
      )
        return null;
      const secret = decryptMfaSecret(account.staffMfaSecret, {
        accountId: id,
        keyring,
      });
      const counter = acceptedTotpCounter(
        secret,
        code,
        clock(),
        account.staffMfaCounter,
      );
      if (counter === null) return null;
      const { codes, digests } = generateRecoveryCodes(recoveryKey, id);
      const replaced = await accounts.updateOne(
        {
          _id: account._id,
          role: account.role,
          status: 'ACTIVE',
          mfaEnabled: true,
          securityVersion: account.securityVersion,
          staffMfaCounter: account.staffMfaCounter,
        },
        { $set: { staffMfaCounter: counter, staffRecoveryDigests: digests } },
      );
      if (replaced.modifiedCount !== 1) return null;
      await auditEvent(req, account, 'MFA_RECOVERY_REGENERATED', 'SUCCESS');
      return { recoveryCodes: codes };
    },
    async verify(req, code, enrollment, recovery = false) {
      const context = await read(req);
      if (!context) return { expired: true };
      if (context.challenge.enrolling !== enrollment) return null;
      const { account, challenge } = context;
      const rate = await limits.forBinding(
        'mfa',
        `verify:${challenge.accountId}`,
      );
      if (!rate.allowed) return { retryAfter: rate.retryAfter };
      const match = {
        _id: account._id,
        role: account.role,
        status: account.status,
        staffChallengeNonce: challenge.nonce,
        securityVersion: challenge.securityVersion,
      };
      let previous = account.staffMfaCounter ?? -1;
      let encryptedSecret = account.staffMfaSecret;
      if (enrollment) {
        match.mfaEnabled = false;
        match['staffPendingMfa.enrollmentId'] =
          challenge.enrollmentId ?? challenge.nonce;
        match['staffPendingMfa.expiresAt'] = { $gt: now() };
        const pending = await accounts
          .findOne(match)
          .select('+staffPendingMfa')
          .lean();
        if (!pending) return null;
        encryptedSecret = pending.staffPendingMfa.encryptedSecret;
        previous = -1;
      } else {
        match.mfaEnabled = true;
        match.staffMfaCounter = previous;
      }
      const verifiedAt = clock();
      if (verifiedAt >= challenge.expiresAt) return null;
      const set = {};
      const update = { $set: set, $unset: { staffChallengeNonce: 1 } };
      let recoveryCodes;
      if (recovery) {
        const digest = recoveryDigest(recoveryKey, challenge.accountId, code);
        match.staffRecoveryDigests = digest;
        update.$pull = { staffRecoveryDigests: digest };
      } else {
        const secret = decryptMfaSecret(encryptedSecret, {
          accountId: challenge.accountId,
          keyring,
        });
        const counter = acceptedTotpCounter(secret, code, verifiedAt, previous);
        if (counter === null) {
          await auditEvent(req, account, 'MFA_VERIFIED', 'FAILURE');
          return null;
        }
        set.staffMfaCounter = counter;
      }
      if (enrollment) {
        const { codes, digests } = generateRecoveryCodes(
          recoveryKey,
          challenge.accountId,
        );
        recoveryCodes = codes;
        Object.assign(set, {
          mfaEnabled: true,
          status: 'ACTIVE',
          activatedAt: new Date(verifiedAt),
          staffMfaSecret: encryptedSecret,
          staffRecoveryDigests: digests,
        });
        update.$unset.staffPendingMfa = 1;
      }
      const updated = await accounts
        .findOneAndUpdate(match, update, { returnDocument: 'after' })
        .select(
          'role status username firstName lastName mobileNumber mobileVerifiedAt emailVerifiedAt +mfaEnabled +securityVersion',
        )
        .lean();
      if (!updated) {
        await auditEvent(req, account, 'MFA_VERIFIED', 'FAILURE');
        return null;
      }
      await auditEvent(
        req,
        account,
        enrollment
          ? 'MFA_ENROLLED'
          : recovery
            ? 'MFA_RECOVERY_USED'
            : 'MFA_VERIFIED',
        'SUCCESS',
      );
      if (!enrollment || updated.role !== 'DOCTOR')
        await establishSession(
          req,
          { ...updated, id: challenge.accountId },
          env,
          { clock, mfaVerifiedAt: verifiedAt, audit },
        );
      return { account: updated, recoveryCodes };
    },
  };
}
