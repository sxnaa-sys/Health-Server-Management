import argon2 from 'argon2';
import { password } from './policy.js';
import {
  localAdminPassword,
  loginPassword,
  newPassword,
} from './validation.js';

const options = {
  type: argon2.argon2id,
  memoryCost: password.memoryCost,
  timeCost: password.timeCost,
  parallelism: password.parallelism,
};
let active = 0;
export class PasswordCapacityError extends Error {}

async function bounded(operation) {
  if (active >= password.concurrency)
    throw new PasswordCapacityError('Password worker capacity reached');
  active += 1;
  try {
    return await operation();
  } finally {
    active -= 1;
  }
}

function hashParameters(hash) {
  if (typeof hash !== 'string' || hash.length > 255) return undefined;
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]{11,}\$[A-Za-z0-9+/]{22,}$/.exec(
      hash,
    );
  if (!match) return undefined;
  const [memory, time, threads] = match.slice(1).map(Number);
  if (
    memory < 8 * threads ||
    memory > 65536 ||
    time < 1 ||
    time > 6 ||
    threads < 1 ||
    threads > 4
  )
    return undefined;
  return { memory, time, threads };
}

export const supportedPasswordHash = (hash) => Boolean(hashParameters(hash));

export async function hashPassword(value, { localAdmin = false } = {}) {
  const policy = localAdmin ? localAdminPassword : newPassword;
  return bounded(() => argon2.hash(policy.parse(value), options));
}
export function needsPasswordUpgrade(hash) {
  const p = hashParameters(hash);
  return Boolean(
    p &&
    (p.memory < options.memoryCost ||
      p.time < options.timeCost ||
      p.threads < options.parallelism),
  );
}
export async function verifyPassword(hash, value) {
  if (!hashParameters(hash) || !loginPassword.safeParse(value).success)
    return false;
  return bounded(() => argon2.verify(hash, value).catch(() => false));
}

export async function verifyAndUpgrade(hash, value) {
  if (!(await verifyPassword(hash, value))) return { verified: false };
  if (!needsPasswordUpgrade(hash)) return { verified: true };
  // Apply hashing policy, leaving existing login input intact even if it predates the establishment policy.
  const upgradedHash = await bounded(() => argon2.hash(value, options));
  return { verified: true, upgradedHash };
}
