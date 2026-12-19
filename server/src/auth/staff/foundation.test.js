import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Secret, TOTP } from 'otpauth';
import { AuditLog, User } from '../models.js';
import { verifyPassword } from '../password.js';
import { bootstrapInput, provisionFirstAdministrator } from './bootstrap.js';
import { localAdminRequest } from './local-admin.js';
import {
  acceptedTotpCounter,
  createMfaEnrollment,
  decryptMfaSecret,
  encryptMfaSecret,
  generateRecoveryCodes,
  recoveryDigest,
} from './mfa.js';

const input = {
  username: 'Fixture.Admin',
  password: 'fixture8',
  confirmation: 'fixture8',
};

describe('staff foundation', () => {
  it('normalizes identifiers, preserves the password and rejects role injection or mismatched confirmation', () => {
    for (const username of [
      'abc',
      'a'.repeat(33),
      'x y z',
      'user@host',
      ' admin',
      'admin ',
    ])
      expect(bootstrapInput.safeParse({ ...input, username }).success).toBe(
        false,
      );
    expect(bootstrapInput.parse(input)).toMatchObject({
      username: 'fixture.admin',
      password: input.password,
    });
    expect(bootstrapInput.safeParse({ ...input, role: 'DOCTOR' }).success).toBe(
      false,
    );
    expect(
      bootstrapInput.safeParse({ ...input, confirmation: 'short' }).success,
    ).toBe(false);
  });

  it('matches the six-digit SHA-1 RFC 6238 vector and allows only one adjacent step', () => {
    const secret = Secret.fromUTF8('12345678901234567890').base32;
    const totp = new TOTP({ secret: Secret.fromBase32(secret) });
    expect(acceptedTotpCounter(secret, '287082', 59_000)).toBe(1);
    expect(acceptedTotpCounter(secret, '287082', 60_000)).toBe(1);
    expect(acceptedTotpCounter(secret, '287082', 90_000)).toBeNull();
    expect(acceptedTotpCounter(secret, '287082', 59_000, 1)).toBeNull();
    expect(
      acceptedTotpCounter(
        secret,
        totp.generate({ timestamp: 7_200_000 }),
        7_200_000,
      ),
    ).toBe(240);
  });

  it('encrypts with fresh nonces and binds authenticated ciphertext to the account', async () => {
    const keys = {
      accountId: 'account-a',
      keyring: new Map([[1, randomBytes(32)]]),
      version: 1,
    };
    const { encryptedSecret, setup } = await createMfaEnrollment(
      'fixture@example.test',
      keys,
    );
    expect(setup.qrImage).toMatch(/^data:image\/png;base64,/);
    expect(decryptMfaSecret(encryptedSecret, keys)).toBe(setup.secret);
    expect(encryptMfaSecret(setup.secret, keys).nonce).not.toBe(
      encryptedSecret.nonce,
    );
    expect(() =>
      decryptMfaSecret(encryptedSecret, { ...keys, accountId: 'account-b' }),
    ).toThrow();
  });

  it('generates ten distinct random recovery codes with account-bound digests', () => {
    const key = randomBytes(32);
    const { codes, digests } = generateRecoveryCodes(key, 'a');
    expect(new Set(codes).size).toBe(10);
    expect(digests[0]).toBe(recoveryDigest(key, 'a', codes[0]));
    expect(digests[0]).not.toBe(recoveryDigest(key, 'b', codes[0]));
  });
});

it('rejects password-only Administrator access on remote, forwarded, non-Admin and production requests', () => {
  const config = {
    ADMIN_LOCAL_PASSWORD_LOGIN: 'true',
    NODE_ENV: 'development',
    MONGODB_DB_NAME: 'manito_health_registration_dev',
    MONGODB_URI: 'mongodb://127.0.0.1:27486/?replicaSet=local',
    CLIENT_URL: 'http://localhost:5174',
    LOGIN_ENABLED: 'true',
    REGISTRATION_ENABLED: 'true',
    OTP_PROVIDER: 'simulation',
  };
  const req = {
    hostname: 'localhost',
    socket: { remoteAddress: '127.0.0.1' },
    get: () => undefined,
  };
  const admin = {
    role: 'ADMIN',
    adminLocalOnly: true,
    username: 'fixture.admin',
  };
  expect(localAdminRequest(req, admin, config)).toBe(true);
  expect(
    localAdminRequest({ ...req, hostname: 'public.example' }, admin, config),
  ).toBe(false);
  expect(
    localAdminRequest(
      { ...req, get: (name) => name === 'forwarded' && 'host=example.test' },
      admin,
      config,
    ),
  ).toBe(false);
  expect(localAdminRequest(req, { ...admin, role: 'DOCTOR' }, config)).toBe(
    false,
  );
  expect(
    localAdminRequest(req, { ...admin, adminLocalOnly: false }, config),
  ).toBe(false);
  expect(
    localAdminRequest(req, admin, { ...config, NODE_ENV: 'production' }),
  ).toBe(false);
  expect(
    localAdminRequest(req, admin, {
      ...config,
      MONGODB_URI: 'mongodb+srv://example.test/',
    }),
  ).toBe(false);
});

it('requires at least eight characters with a letter and a digit for Administrator provisioning', () => {
  for (const [password, valid] of [
    ['example8', true],
    ['example', false],
    ['examples', false],
    ['12345678', false],
    ['a8', false],
    ['example88', true],
  ]) {
    expect(
      bootstrapInput.safeParse({ ...input, password, confirmation: password })
        .success,
    ).toBe(valid);
  }
});

it('hashes an eight-character defense Administrator password and keeps MFA enrollment pending', async () => {
  const short = { ...input, password: 'example8', confirmation: 'example8' };
  const session = {};
  const insertOne = vi.fn();
  const connection = {
    db: { collection: () => ({ insertOne }) },
    transaction: (write) => write(session),
  };
  const existing = vi
    .spyOn(User, 'exists')
    .mockReturnValue({ session: async () => null });
  const create = vi
    .spyOn(User, 'create')
    .mockResolvedValue([{ id: 'a'.repeat(24) }]);
  const audit = vi.spyOn(AuditLog, 'create').mockResolvedValue([]);
  try {
    await provisionFirstAdministrator(short, { connection });
    const [[account], options] = create.mock.calls[0];
    expect(account).toMatchObject({
      role: 'ADMIN',
      status: 'PENDING_SETUP',
      adminLocalOnly: false,
    });
    expect(await verifyPassword(account.passwordHash, short.password)).toBe(
      true,
    );
    expect(options).toEqual({ session });
    expect(insertOne).toHaveBeenCalledWith(
      { _id: 'first-administrator' },
      { session },
    );
    expect(audit).toHaveBeenCalledOnce();
  } finally {
    existing.mockRestore();
    create.mockRestore();
    audit.mockRestore();
  }
});

it('validates a newly generated setup key using an independent RFC 6238 calculation', async () => {
  const options = {
    accountId: 'fixture',
    keyring: new Map([[1, randomBytes(32)]]),
    version: 1,
  };
  const { setup } = await createMfaEnrollment('fixture.doctor', options);
  const bits = Array.from(setup.secret, (letter) =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
      .indexOf(letter)
      .toString(2)
      .padStart(5, '0'),
  ).join('');
  expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
  const secret = Buffer.from(
    bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)),
  );
  const timestamp = 1_111_111_110_000;
  const counter = Math.floor(timestamp / 30_000);
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(counterBytes).digest();
  const position = digest.at(-1) & 15;
  const code = String(
    (digest.readUInt32BE(position) & 0x7fffffff) % 1_000_000,
  ).padStart(6, '0');
  expect(acceptedTotpCounter(setup.secret, code, timestamp)).toBe(counter);
  expect(
    acceptedTotpCounter(setup.secret, code, timestamp, counter),
  ).toBeNull();
});
