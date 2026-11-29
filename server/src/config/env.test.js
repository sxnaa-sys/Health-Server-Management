import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

describe('environment validation', () => {
  it('allows credential-free development and simulation', () => {
    expect(parseEnv({})).toMatchObject({
      NODE_ENV: 'development',
      PORT: 5000,
      MONGODB_URI: '',
      MONGODB_DB_NAME: 'manito_health',
      APP_TIMEZONE: 'Asia/Manila',
      SMS_MODE: 'simulation',
    });
  });

  it('requires MongoDB configuration for production', () => {
    expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow('MONGODB_URI');
    expect(
      parseEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://db.example.test/',
        SESSION_SECRET: randomBytes(32).toString('base64url'),
        CLIENT_URL: 'https://app.example.test',
      }).NODE_ENV,
    ).toBe('production');
  });

  it.each([
    'private-string',
    'mongodb+srv://db.example.test/?tls=false',
    'mongodb://db.example.test/?TLSAllowInvalidCertificates=true',
    'mongodb+srv://db.example.test/?tlsInsecure=true',
  ])('rejects invalid or insecure URI %s', (uri) => {
    expect(() => parseEnv({ MONGODB_URI: uri })).toThrow(
      /^Invalid environment settings: MONGODB_URI$/,
    );
  });

  it('rejects invalid ports, origins with paths and unimplemented live SMS', () => {
    expect(() =>
      parseEnv({
        PORT: '99999',
        CLIENT_URL: 'http://localhost:5173/path',
        SMS_MODE: 'twilio',
      }),
    ).toThrow(/^Invalid environment settings: PORT, CLIENT_URL, SMS_MODE$/);
  });
});
