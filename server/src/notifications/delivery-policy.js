import { z } from 'zod';
import { notificationMode } from './provider-contract.js';
import { fail } from './rules.js';

const setting = (defaultValue, limit) =>
  z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(limit))
    .prefault(String(defaultValue));
const schema = z.object({
  NOTIFICATION_MAX_ATTEMPTS: setting(3, 3),
  NOTIFICATION_RETRY_DELAY_FIRST_SECONDS: setting(60, 86_400),
  NOTIFICATION_RETRY_DELAY_SECOND_SECONDS: setting(300, 86_400),
  NOTIFICATION_PROCESSING_LEASE_SECONDS: setting(60, 3600),
  NOTIFICATION_PROCESSING_BATCH_SIZE: setting(25, 25),
  NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH: setting(480, 480),
});
export const deliverySettings = Object.keys(schema.shape);
export function deliveryPolicy(env) {
  const parsed = schema.safeParse(env);
  if (notificationMode(env) !== 'simulation' || !parsed.success)
    fail('NOTIFICATION_SIMULATION_CONFIGURATION', 503);
  const settings = parsed.data;
  return {
    maxAttempts: settings.NOTIFICATION_MAX_ATTEMPTS,
    retrySeconds: [
      settings.NOTIFICATION_RETRY_DELAY_FIRST_SECONDS,
      settings.NOTIFICATION_RETRY_DELAY_SECOND_SECONDS,
    ],
    leaseSeconds: settings.NOTIFICATION_PROCESSING_LEASE_SECONDS,
    batchSize: settings.NOTIFICATION_PROCESSING_BATCH_SIZE,
    messageLimit: settings.NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH,
  };
}
export const retryableCodes = ['SIMULATION_TEMPORARY', 'SIMULATION_TIMEOUT'];
export function retryAt(policy, number, result, executedAt) {
  if (
    result.outcome === 'FAILED' &&
    retryableCodes.includes(result.failureCode) &&
    number >= 1 &&
    number < policy.maxAttempts
  )
    return new Date(+executedAt + policy.retrySeconds[number - 1] * 1000);
}
