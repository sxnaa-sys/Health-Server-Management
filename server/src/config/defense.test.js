import { notificationRuntimeDatabaseAllowed } from '../notifications/indexes.js';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parse } from 'dotenv';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  defenseDatabaseName,
  defenseHost,
  defenseReplicaSet,
  verifyDefenseDatabase,
} from './defense.js';
import { inspectDefenseIndexes } from './defense-indexes.js';
import { parseEnv } from './env.js';
import { localAdminPasswordEnabled } from '../auth/staff/local-admin.js';

const example = parse(
  readFileSync(new URL('../../defense.env.example', import.meta.url)),
);
const uri =
  'mongodb+srv://fixture:fixture@' +
  defenseHost +
  '/?retryWrites=true&w=majority';
const env = {
  ...example,
  MONGODB_URI: uri,
  ...Object.fromEntries(
    [
      'SESSION_SECRET',
      'OTP_HMAC_SECRET',
      'STAFF_MFA_ENCRYPTION_KEY',
      'STAFF_RECOVERY_KEY',
      'STAFF_INVITATION_KEY',
    ].map((key) => [key, randomBytes(32).toString('base64url')]),
  ),
};
const database = (roles, overrides = {}) => ({
  databaseName: defenseDatabaseName,
  client: { options: { srvHost: defenseHost, tls: true } },
  command: vi.fn(async (input) =>
    input.hello
      ? { setName: defenseReplicaSet, isWritablePrimary: true }
      : { authInfo: { authenticatedUserRoles: roles } },
  ),
  ...overrides,
});

describe('Atlas defense isolation', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'development'));
  afterEach(() => vi.unstubAllEnvs());

  it('accepts only the explicit simulated defense configuration', () => {
    const parsed = parseEnv(env);
    expect(parsed.MONGODB_DB_NAME).toBe(defenseDatabaseName);
    expect(localAdminPasswordEnabled(parsed)).toBe(false);
    for (const override of [
      { DEFENSE_MODE: 'false' },
      { NODE_ENV: 'production' },
      { NODE_ENV: 'test' },
      { MONGODB_URI: 'mongodb://127.0.0.1:27017/' },
      { MONGODB_URI: uri.replace(defenseHost, 'wrong.mongodb.net') },
      { MONGODB_URI: uri + '&tls=false' },
      { MONGODB_URI: uri + '&w=0' },
      { MONGODB_URI: uri + '&tlsAllowInvalidCertificates=true' },
      { MONGODB_DB_NAME: 'manito_health_registration_dev' },
      { OTP_PROVIDER: 'twilio' },
      { NOTIFICATION_LIVE_SMS_ENABLED: 'true' },
      { ADMIN_LOCAL_PASSWORD_LOGIN: 'true' },
    ]) {
      expect(() => parseEnv({ ...env, ...override })).toThrow(
        'Invalid environment settings',
      );
    }
    vi.stubEnv('NODE_ENV', 'test');
    expect(() => parseEnv(env)).toThrow('Invalid environment settings');
  });

  it('requires the pinned replica set and a database-scoped credential', async () => {
    const parsed = parseEnv(env);
    const scoped = database([{ role: 'readWrite', db: defenseDatabaseName }]);
    await expect(verifyDefenseDatabase(parsed, scoped)).resolves.toBe(true);
    await expect(
      verifyDefenseDatabase(
        parsed,
        database([{ role: 'atlasAdmin', db: 'admin' }]),
      ),
    ).resolves.toBe(false);
    await expect(
      verifyDefenseDatabase(
        parsed,
        database([], { databaseName: 'manito_health_registration_dev' }),
      ),
    ).resolves.toBe(false);
    await expect(
      verifyDefenseDatabase(
        parsed,
        database([], {
          command: async () => ({
            setName: 'another-atlas-shard-0',
            isWritablePrimary: true,
          }),
        }),
      ),
    ).resolves.toBe(false);
  });

  it('admits notification and reporting routes only on the pinned defense namespace', () => {
    const parsed = parseEnv(env);
    expect(notificationRuntimeDatabaseAllowed(parsed, database([]))).toBe(true);
    expect(
      notificationRuntimeDatabaseAllowed(
        parsed,
        database([], { databaseName: 'manito_health_registration_dev' }),
      ),
    ).toBe(false);
  });

  it('inventories every approved definition without creating collections', async () => {
    const catalog = {
      listCollections: () => ({ toArray: async () => [] }),
      collection: vi.fn(),
    };
    const inventory = await inspectDefenseIndexes(catalog);
    expect(inventory).toHaveLength(95);
    expect(inventory.every(({ status }) => status === 'missing')).toBe(true);
    expect(catalog.collection).not.toHaveBeenCalled();
  });
});
