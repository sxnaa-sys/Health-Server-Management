import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { otp } from '../policy.js';

export function createSimulationProvider({
  environment,
  secret,
  deliver,
  generate = randomInt,
}) {
  if (
    !['development', 'test'].includes(environment) ||
    !secret ||
    typeof deliver !== 'function'
  )
    throw new Error('OTP simulation requires isolated local delivery');
  const digest = (challengeId, code) =>
    createHmac('sha256', secret)
      .update(JSON.stringify(['otp', challengeId, code]))
      .digest();
  return Object.freeze({
    name: 'simulation',
    prepare({ challengeId }) {
      const code = String(generate(0, 10 ** otp.length)).padStart(
        otp.length,
        '0',
      );
      return {
        codeDigest: digest(challengeId, code).toString('hex'),
        deliver: () => deliver({ challengeId, code }),
      };
    },
    async check({ challengeId, codeDigest }, { code }) {
      if (typeof codeDigest !== 'string' || !/^[a-f0-9]{64}$/.test(codeDigest))
        return false;
      return timingSafeEqual(
        digest(challengeId, code),
        Buffer.from(codeDigest, 'hex'),
      );
    },
  });
}
