import { createRateLimiter } from './rate-limit.js';
import { createVerificationService } from './verification.js';
import { createSimulationProvider } from './providers/simulation.js';
import { createTwilioVerifyProvider } from './providers/twilio-verify.js';
import { identifier } from './validation.js';

export function createVerificationRuntime(env, { deliver, request } = {}) {
  if (!env.OTP_PROVIDER || env.OTP_PROVIDER === 'disabled') return undefined;
  const provider =
    env.OTP_PROVIDER === 'simulation'
      ? createSimulationProvider({
          environment: env.NODE_ENV,
          secret: env.OTP_HMAC_SECRET,
          deliver,
        })
      : createTwilioVerifyProvider({
          accountSid: env.TWILIO_ACCOUNT_SID,
          token: env.TWILIO_AUTH_TOKEN,
          serviceSid: env.TWILIO_VERIFY_SERVICE_SID,
          request,
        });
  const throttle = createRateLimiter({
    secret: env.OTP_HMAC_SECRET,
    accountLimit: env.AUTH_ACCOUNT_RATE_LIMIT,
    ipLimit: env.AUTH_IP_RATE_LIMIT,
  });
  return createVerificationService({
    provider,
    throttle,
    secret: env.OTP_HMAC_SECRET,
    providerWindowSeconds: env.TWILIO_VERIFY_TOKEN_WINDOW_SECONDS,
  });
}

// Internal lookup contract for a future generic recovery initiation response.
export function verifiedRecoveryDestination(account, input) {
  const value = identifier.safeParse(input);
  if (!value.success || account?.status !== 'ACTIVE') return undefined;
  if (
    value.data === account.mobileNumber &&
    Number.isFinite(account.mobileVerifiedAt?.getTime())
  )
    return { channel: 'sms', value: value.data };
  if (
    value.data === account.emailNormalized &&
    Number.isFinite(account.emailVerifiedAt?.getTime())
  )
    return { channel: 'email', value: value.data };
  return undefined;
}
