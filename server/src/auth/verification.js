import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { VerificationChallenge } from './models.js';
import { otp, purposes } from './policy.js';
import { mobile, objectId, verificationBody } from './validation.js';
import { createRateLimiter } from './rate-limit.js';
import { writeSecurityAudit } from './audit.js';
import { VerificationProviderError } from './providers/twilio-verify.js';

const context = z.strictObject({
  purpose: z.enum(purposes),
  subject: objectId,
  destination: mobile,
});
const notVerified = () => ({ status: 'VERIFICATION_FAILED' });
const expired = () => ({ status: 'VERIFICATION_EXPIRED' });

export function challengeRepository(
  collection = VerificationChallenge.collection,
) {
  return {
    async begin(key, row, now) {
      try {
        return await collection.findOneAndReplace(
          {
            _id: key,
            $or: [
              { purgeAt: { $lte: now } },
              {
                binding: row.binding,
                resendAvailableAt: { $lte: now },
                status: { $ne: 'CONSUMED' },
              },
            ],
          },
          { _id: key, ...row },
          { upsert: true, returnDocument: 'after' },
        );
      } catch (error) {
        if (error.code === 11000) return null;
        throw error;
      }
    },
    async ready(key, id, values, now) {
      return collection.findOneAndUpdate(
        {
          _id: key,
          challengeId: id,
          status: 'STARTING',
          expiresAt: { $gt: now },
        },
        { $set: { ...values, status: 'PENDING', updatedAt: now } },
        { returnDocument: 'after' },
      );
    },
    async fail(key, id, now) {
      await collection.updateOne(
        { _id: key, challengeId: id, status: { $in: ['STARTING', 'PENDING'] } },
        {
          $set: { status: 'FAILED', updatedAt: now },
          $unset: { codeDigest: '', providerReference: '' },
        },
      );
    },
    async current(key, binding) {
      return collection.findOne(
        { _id: key, binding },
        {
          projection: {
            _id: 0,
            challengeId: 1,
            status: 1,
            attemptCount: 1,
            expiresAt: 1,
            resendAvailableAt: 1,
            consumedAt: 1,
          },
        },
      );
    },
    async lookup(key, id, binding) {
      return collection.findOne({ _id: key, challengeId: id, binding });
    },
    async reserve(key, id, binding, now) {
      return collection.findOneAndUpdate(
        {
          _id: key,
          challengeId: id,
          binding,
          status: 'PENDING',
          expiresAt: { $gt: now },
          attemptCount: { $lt: otp.attempts },
        },
        { $inc: { attemptCount: 1 }, $set: { updatedAt: now } },
        { returnDocument: 'after' },
      );
    },
    async consume(key, id, binding, now) {
      return collection.findOneAndUpdate(
        {
          _id: key,
          challengeId: id,
          binding,
          status: 'PENDING',
          expiresAt: { $gt: now },
        },
        {
          $set: { status: 'CONSUMED', consumedAt: now, updatedAt: now },
          $unset: { codeDigest: '', providerReference: '' },
        },
        { returnDocument: 'after' },
      );
    },
  };
}

export function createVerificationService({
  provider,
  secret,
  repository = challengeRepository(),
  clock = Date.now,
  providerWindowSeconds = 600,
  throttle = createRateLimiter({ secret, clock }),
  audit = writeSecurityAudit,
}) {
  if (!secret || !['simulation', 'twilio'].includes(provider?.name))
    throw new Error('Verification provider is required');
  if (
    provider.name === 'twilio' &&
    (!Number.isInteger(providerWindowSeconds) ||
      providerWindowSeconds < 600 ||
      providerWindowSeconds > 86400)
  )
    throw new Error('Invalid provider token window');
  const keyFor = (...parts) =>
    createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
  function scope({ purpose, subject, destination }) {
    const binding = keyFor(
      'binding',
      purpose,
      subject.toLowerCase(),
      destination,
    );
    // Verify may reuse a code or provider SID for one recipient. Serialize all purposes for that destination.
    return {
      binding,
      key: provider.name === 'twilio' ? keyFor('twilio', destination) : binding,
    };
  }
  const currentTime = () => new Date(clock());
  function record(eventType, data, requestId, outcome, reasonCode) {
    return audit({
      eventType,
      targetReference: data.subject,
      requestId,
      outcome,
      reasonCode,
      metadata: { purpose: data.purpose },
    });
  }
  return {
    async current(input) {
      const { key, binding } = scope(context.parse(input));
      return repository.current(key, binding);
    },
    async start(input, requestId) {
      const data = context.parse(input);
      z.uuid().parse(requestId);
      const { key, binding } = scope(data);
      const limit = await throttle.forBinding('otpStart', key);
      if (!limit.allowed)
        return { status: 'RATE_LIMIT_EXCEEDED', retryAfter: limit.retryAfter };
      const now = currentTime();
      const challengeId = randomUUID();
      const expiry = new Date(now.getTime() + otp.ttl);
      const purgeAt =
        provider.name === 'twilio'
          ? new Date(now.getTime() + providerWindowSeconds * 1000)
          : expiry;
      const resendAvailableAt = new Date(now.getTime() + otp.cooldown);
      const reservation = await repository.begin(
        key,
        {
          challengeId,
          binding,
          purgeAt,
          purpose: data.purpose,
          provider: provider.name,
          status: 'STARTING',
          attemptCount: 0,
          expiresAt: expiry,
          resendAvailableAt,
          createdAt: now,
          updatedAt: now,
        },
        now,
      );
      if (!reservation) return { status: 'RESEND_COOLDOWN' };
      try {
        const prepared = await provider.prepare({
          challengeId,
          destination: data.destination,
        });
        const values =
          provider.name === 'simulation'
            ? { codeDigest: prepared.codeDigest }
            : { providerReference: prepared.providerReference };
        if (!(await repository.ready(key, challengeId, values, currentTime())))
          return expired();
        await record('OTP_CREATED', data, requestId, 'SUCCESS');
        await prepared.deliver?.();
        return {
          status: 'PENDING',
          challengeId,
          expiresAt: expiry,
          resendAvailableAt,
        };
      } catch (error) {
        await repository.fail(key, challengeId, currentTime());
        if (error instanceof VerificationProviderError)
          return { status: error.code };
        throw error;
      }
    },
    async check(input, attempt, requestId) {
      const data = context.parse(input);
      z.uuid().parse(requestId);
      const parsed = verificationBody.safeParse(attempt);
      if (!parsed.success) return notVerified();
      const { challengeId, code } = parsed.data;
      const { key, binding } = scope(data);
      // Limit the same subject and purpose across resends and destination changes.
      const limit = await throttle.forBinding(
        'otpCheck',
        JSON.stringify([data.purpose, data.subject.toLowerCase()]),
      );
      if (!limit.allowed)
        return { status: 'RATE_LIMIT_EXCEEDED', retryAfter: limit.retryAfter };
      const reserved = await repository.reserve(
        key,
        challengeId,
        binding,
        currentTime(),
      );
      if (!reserved) {
        const stored = await repository.lookup(key, challengeId, binding);
        if (stored?.expiresAt <= currentTime()) return expired();
        return notVerified();
      }
      if (reserved.provider !== provider.name) return notVerified();
      let approved;
      try {
        approved = await provider.check(reserved, {
          code,
          destination: data.destination,
        });
      } catch (error) {
        if (error instanceof VerificationProviderError)
          return { status: error.code };
        throw error;
      }
      if (!approved) {
        await record('OTP_FAILED', data, requestId, 'FAILURE', 'INVALID_CODE');
        return notVerified();
      }
      const consumed = await repository.consume(
        key,
        challengeId,
        binding,
        currentTime(),
      );
      if (!consumed) return notVerified();
      await record('OTP_VERIFIED', data, requestId, 'SUCCESS');
      return { status: 'VERIFIED' };
    },
  };
}
