import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import QRCode from 'qrcode';

const period = 30;
const digitCode = /^[0-9]{6}$/;

function encryptionKey(keyring, version) {
  const key = keyring.get(version);
  if (!Buffer.isBuffer(key) || key.length !== 32)
    throw new Error('MFA encryption key is unavailable');
  return key;
}

const associatedData = (accountId, version) =>
  Buffer.from(JSON.stringify(['manito-staff-mfa', accountId, version]));

export function encryptMfaSecret(secret, { accountId, keyring, version }) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv(
    'aes-256-gcm',
    encryptionKey(keyring, version),
    nonce,
  );
  cipher.setAAD(associatedData(accountId, version));
  const ciphertext = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ]);
  return {
    version,
    nonce: nonce.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
  };
}

export function decryptMfaSecret(envelope, { accountId, keyring }) {
  const { version, nonce, ciphertext, tag } = envelope;
  const decipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey(keyring, version),
    Buffer.from(nonce, 'base64url'),
    { authTagLength: 16 },
  );
  decipher.setAAD(associatedData(accountId, version));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

const authenticator = (secret, label) =>
  new TOTP({
    issuer: 'Manito Health',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period,
    secret: Secret.fromBase32(secret),
  });

export async function renderMfaSetup(secret, label) {
  const uri = authenticator(secret, label).toString();
  return { secret, qrImage: await QRCode.toDataURL(uri, { margin: 4 }) };
}

export async function createMfaEnrollment(label, encryption) {
  const secret = new Secret({ size: 20 }).base32;
  return {
    encryptedSecret: encryptMfaSecret(secret, encryption),
    setup: await renderMfaSetup(secret, label),
  };
}

// The accepted counter must be written by a compare-and-set against the last
// accepted counter before granting access.
export function acceptedTotpCounter(
  secret,
  token,
  timestamp,
  lastCounter = -1,
) {
  if (typeof token !== 'string' || !digitCode.test(token)) return null;
  const delta = authenticator(secret).validate({ token, window: 1, timestamp });
  if (delta === null) return null;
  const counter = Math.floor(timestamp / (period * 1000)) + delta;
  return counter > lastCounter ? counter : null;
}

export function recoveryDigest(secret, accountId, code) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['manito-staff-recovery', accountId, code]))
    .digest('base64url');
}

export function generateRecoveryCodes(secret, accountId) {
  const codes = Array.from({ length: 10 }, () =>
    randomBytes(16).toString('hex'),
  );
  return {
    codes,
    digests: codes.map((code) => recoveryDigest(secret, accountId, code)),
  };
}
