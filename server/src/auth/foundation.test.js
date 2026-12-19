import { randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { describe, expect, it, vi } from 'vitest';
import {
  hashPassword,
  needsPasswordUpgrade,
  verifyAndUpgrade,
  verifyPassword,
} from './password.js';
import {
  User,
  PatientProfile,
  GuardianRelationship,
  AuditLog,
} from './models.js';
import {
  canTransition,
  canAccessDependent,
  initialStatus,
  isAdult,
} from './policy.js';
import { createAuditWriter } from './audit.js';
import {
  administratorPassword,
  loginBody,
  mobile,
  newPassword,
} from './validation.js';
import { createSimulationProvider } from './providers/simulation.js';
import { createTwilioVerifyProvider } from './providers/twilio-verify.js';
import { parseEnv } from '../config/env.js';

const secret = () => randomBytes(32).toString('base64url');
const id = 'a'.repeat(24);
const phrase = '  Sari-saring salitang may espasyo 📝 8  ';

describe('authentication identity', () => {
  it('validates role and status independently of an untrusted request', async () => {
    const base = {
      firstName: 'Demo',
      lastName: 'Account',
      passwordHash: await hashPassword(phrase),
      mobileNumber: '0917 000-0000',
    };
    const model = new User({
      ...base,
      role: 'PATIENT',
      status: 'PENDING_VERIFICATION',
      email: ' A.B+tag@Example.invalid ',
    });
    await model.validate();
    expect(model).toMatchObject({
      email: 'A.B+tag@Example.invalid',
      emailNormalized: 'a.b+tag@example.invalid',
      mobileNumber: '+639170000000',
    });
    expect(model.toJSON()).not.toHaveProperty('passwordHash');
    expect(model.toObject()).not.toHaveProperty('securityVersion');
    expect(User.schema.path('passwordHash').options.select).toBe(false);
    for (const bad of [
      { role: 'GUARDIAN' },
      { mobileNumber: 'bad' },
      { status: 'PENDING' },
      { email: 'bad' },
    ]) {
      await expect(
        new User({
          ...base,
          role: 'PATIENT',
          status: 'PENDING_VERIFICATION',
          ...bad,
        }).validate(),
      ).rejects.toThrow();
    }
    const withoutEmail = new User({
      ...base,
      role: 'PATIENT',
      status: 'PENDING_VERIFICATION',
    });
    await withoutEmail.validate();
    expect(withoutEmail.emailNormalized).toBeUndefined();
    expect(
      User.schema
        .indexes()
        .filter(([, options]) => options.unique)
        .map(([fields]) => Object.keys(fields)[0])
        .sort(),
    ).toEqual(['emailNormalized', 'mobileNumber', 'username']);
  });

  it('separates profile identity and guards lifecycle, adulthood and relationship approval', async () => {
    const profile = new PatientProfile({
      firstName: 'Demo',
      lastName: 'Patient',
      dateOfBirth: '2020-02-29',
    });
    await expect(profile.validate()).resolves.toBeUndefined();
    expect(profile.accountId).toBeUndefined();
    expect(profile.dateOfBirth).toBe('2020-02-29');
    expect(() => new PatientProfile({ passwordHash: 'secret' })).toThrow();
    expect(new GuardianRelationship().status).toBe('PENDING_REVIEW');
    expect(isAdult('2008-11-28', new Date('2026-11-27T15:59:59Z'))).toBe(false);
    expect(isAdult('2008-11-28', new Date('2026-11-27T16:00:00Z'))).toBe(true);
    expect(initialStatus('DOCTOR')).toBe('PENDING_SETUP');
    expect(initialStatus('PATIENT')).toBe('PENDING_VERIFICATION');
    expect(initialStatus('GUARDIAN')).toBeUndefined();
    expect(
      canTransition(
        { role: 'PATIENT', status: 'PENDING_VERIFICATION' },
        'ACTIVE',
        { registrationComplete: true },
      ),
    ).toBe(false);
    expect(
      canTransition(
        { role: 'PATIENT', status: 'PENDING_VERIFICATION' },
        'ACTIVE',
        { registrationComplete: true, mobileVerified: true },
      ),
    ).toBe(true);
    expect(
      canTransition({ role: 'DOCTOR', status: 'PENDING_SETUP' }, 'ACTIVE', {
        secureSetup: true,
        mfaEnrolled: true,
      }),
    ).toBe(false);
    expect(
      canTransition({ role: 'ADMIN', status: 'ACTIVE' }, 'SUSPENDED'),
    ).toBe(false);
    expect(
      canTransition({ role: 'ADMIN', status: 'SUSPENDED' }, 'ACTIVE', {
        secureSetup: true,
        mfaEnrolled: true,
      }),
    ).toBe(false);
    const account = { id, role: 'PATIENT', status: 'ACTIVE' };
    const relation = {
      guardianAccountId: id,
      dependentPatientProfileId: 'dependent',
    };
    for (const status of ['PENDING_REVIEW', 'REJECTED', 'REVOKED'])
      expect(
        canAccessDependent(account, { ...relation, status }, 'dependent', true),
      ).toBe(false);
    expect(
      canAccessDependent(
        account,
        { ...relation, status: 'APPROVED' },
        'dependent',
        true,
      ),
    ).toBe(true);
  });

  it('normalizes known formats and rejects injection-shaped credentials or mass assignment', () => {
    for (const value of [
      '0917 000-0000',
      '+63 9170000000',
      '639170000000',
      '9170000000',
    ])
      expect(mobile.parse(value)).toBe('+639170000000');
    for (const value of [
      '+63639170000000',
      '09170000000 ext 1',
      '+09170000000',
    ])
      expect(mobile.safeParse(value).success).toBe(false);
    const body = { identifier: 'Demo@example.invalid', password: 'legacy' };
    expect(loginBody.parse(body).identifier).toBe('demo@example.invalid');
    for (const patch of [
      { role: 'ADMIN' },
      { status: 'ACTIVE' },
      { passwordHash: 'x' },
      { identifier: { $ne: null } },
    ])
      expect(loginBody.safeParse({ ...body, ...patch }).success).toBe(false);
  });
});

describe('password and verification providers', () => {
  it('enforces password composition and Unicode length without changing existing login rules', () => {
    expect(newPassword.safeParse('Example8').success).toBe(true);
    expect(newPassword.safeParse('Ñandú٨📝📝').success).toBe(true);
    expect(newPassword.safeParse('A8').success).toBe(false);
    expect(newPassword.safeParse('A').success).toBe(false);
    expect(newPassword.safeParse('Example88').success).toBe(true);
    expect(newPassword.safeParse('Examplex').success).toBe(false);
    expect(newPassword.safeParse('example8').success).toBe(false);
    expect(newPassword.safeParse('12345678').success).toBe(false);
    expect(newPassword.safeParse('A8' + '📝'.repeat(126)).success).toBe(true);
    expect(newPassword.safeParse('A8' + '📝'.repeat(127)).success).toBe(false);
    expect(administratorPassword.safeParse('example8').success).toBe(true);
    expect(administratorPassword.safeParse('a8').success).toBe(false);
    expect(administratorPassword.safeParse('example88').success).toBe(true);
    expect(administratorPassword.safeParse('examples').success).toBe(false);
    expect(administratorPassword.safeParse('12345678').success).toBe(false);
    expect(newPassword.parse(phrase)).toBe(phrase);
  });
  it('produces salted Argon2id hashes and recognizes bounded legacy settings', async () => {
    const [one, two] = await Promise.all([
      hashPassword(phrase),
      hashPassword(phrase),
    ]);
    expect(one).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(one).not.toBe(two);
    expect(one).not.toContain(phrase);
    expect(await verifyPassword(one, phrase)).toBe(true);
    expect(await verifyPassword(one, phrase.trim())).toBe(false);
    expect(await verifyPassword('broken hash', phrase)).toBe(false);
    expect(await verifyPassword(one.replace('19456', '1048576'), phrase)).toBe(
      false,
    );
    expect(needsPasswordUpgrade(one)).toBe(false);
    const legacy = await argon2.hash('legacy', {
      memoryCost: 4096,
      timeCost: 1,
      parallelism: 1,
    });
    expect(needsPasswordUpgrade(legacy)).toBe(true);
    const result = await verifyAndUpgrade(legacy, 'legacy');
    expect(result.verified).toBe(true);
    expect(await verifyPassword(result.upgradedHash, 'legacy')).toBe(true);
  });
  it('preserves OTP zeros and never returns the code in its storage projection', async () => {
    const deliver = vi.fn();
    const args = { secret: secret(), deliver, generate: () => 42 };
    expect(() =>
      createSimulationProvider({ ...args, environment: 'production' }),
    ).toThrow();
    const simulation = createSimulationProvider({
      ...args,
      environment: 'test',
    });
    const challengeId = randomUUID();
    const prepared = simulation.prepare({ challengeId });
    expect(prepared.codeDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(prepared).not.toHaveProperty('code');
    prepared.deliver();
    expect(deliver).toHaveBeenCalledWith({ challengeId, code: '000042' });
    expect(
      await simulation.check(
        { challengeId, codeDigest: prepared.codeDigest },
        { code: '000042' },
      ),
    ).toBe(true);
    expect(
      await simulation.check(
        { challengeId: randomUUID(), codeDigest: prepared.codeDigest },
        { code: '000042' },
      ),
    ).toBe(false);
  });
  it('uses Twilio Verify with mocked pending, approved, unavailable and throttled outcomes', async () => {
    const providerReference = 'VE' + 'a'.repeat(32);
    const response = (body, status = 200) =>
      new Response(JSON.stringify(body), { status });
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        response({ sid: providerReference, status: 'pending' }),
      )
      .mockResolvedValueOnce(response({ status: 'pending' }))
      .mockResolvedValueOnce(response({ status: 'approved' }))
      .mockResolvedValueOnce(response({ secret: 'do not expose' }, 429))
      .mockRejectedValueOnce(new Error('private provider reason'));
    const provider = createTwilioVerifyProvider({
      accountSid: 'AC' + 'a'.repeat(32),
      token: 'synthetic',
      serviceSid: 'VA' + 'b'.repeat(32),
      request,
    });
    expect(await provider.prepare({ destination: '09170000000' })).toEqual({
      providerReference,
    });
    expect(request.mock.calls[0][1].body.get('To')).toBe('+639170000000');
    expect(
      await provider.check({ providerReference }, { code: '000042' }),
    ).toBe(false);
    expect(
      await provider.check({ providerReference }, { code: '000042' }),
    ).toBe(true);
    expect(request.mock.calls[1][1].body.get('VerificationSid')).toBe(
      providerReference,
    );
    await expect(
      provider.check({ providerReference }, { code: '000042' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMIT_EXCEEDED' });
    await expect(
      provider.check({ providerReference }, { code: '000042' }),
    ).rejects.toMatchObject({
      code: 'VERIFICATION_UNAVAILABLE',
      message: 'Verification provider request failed',
    });
  });
});

describe('configuration and auditing', () => {
  it('rejects production simulation, weak configuration, or test use of the configured Atlas URI', () => {
    const production = {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://db.example.invalid/',
      SESSION_SECRET: secret(),
      CLIENT_URL: 'https://app.example.invalid',
    };
    for (const flag of [
      'STAFF_BOOTSTRAP_ALLOWED',
      'STAFF_MFA_ENABLED',
      'ADMIN_LOCAL_PASSWORD_LOGIN',
      'ADMIN_PASSWORD_RESET_ALLOWED',
      'GUARDIAN_REVIEW_ENABLED',
      'PASSWORD_RECOVERY_ENABLED',
    ]) {
      expect(() => parseEnv({ ...production, [flag]: 'true' })).toThrow(flag);
    }
    expect(parseEnv(production).NODE_ENV).toBe('production');
    expect(() =>
      parseEnv({
        ...production,
        OTP_PROVIDER: 'simulation',
        OTP_HMAC_SECRET: secret(),
      }),
    ).toThrow('OTP_PROVIDER');
    expect(() =>
      parseEnv({ ...production, SESSION_COOKIE_SECURE: 'false' }),
    ).toThrow('SESSION_COOKIE_SECURE');
    expect(() => parseEnv({ ...production, SESSION_SECRET: 'weak' })).toThrow(
      'SESSION_SECRET',
    );
    expect(() =>
      parseEnv({ ...production, CLIENT_URL: 'http://app.example.invalid' }),
    ).toThrow('CLIENT_URL');
    expect(() => parseEnv({ ...production, NODE_ENV: 'test' })).toThrow(
      'MONGODB_URI',
    );
  });
  it('allowlists audit metadata, uses UTC timestamps and propagates storage failure', async () => {
    const append = vi.fn();
    const write = createAuditWriter({ append, clock: () => 0 });
    const event = {
      eventType: 'SESSION_CREATED',
      outcome: 'SUCCESS',
      requestId: randomUUID(),
      actorAccountId: id,
      metadata: { role: 'PATIENT' },
    };
    await write(event);
    expect(append).toHaveBeenCalledWith({ ...event, occurredAt: new Date(0) });
    await expect(
      write({ ...event, metadata: { otp: '123456' } }),
    ).rejects.toThrow();
    await expect(write({ ...event, occurredAt: new Date() })).rejects.toThrow();
    append.mockRejectedValueOnce(new Error('store failure'));
    await expect(write(event)).rejects.toThrow('store failure');
    expect(
      AuditLog.schema
        .indexes()
        .every(([, options]) => options.expireAfterSeconds === undefined),
    ).toBe(true);
  });
});
