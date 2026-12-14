import { z } from 'zod';
import {
  failureCodes,
  languages,
  notificationReferencePattern,
  providerReferencePattern,
  templates,
  uid,
} from './rules.js';

// An adapter may eventually implement deliver(request) and return a validated result.
export const deliveryRequest = z.strictObject({
  reference: z.string().regex(notificationReferencePattern),
  claimId: uid,
  attempt: z.int().positive(),
  mode: z.literal('simulation'),
  destination: z.strictObject({
    kind: z.literal('synthetic'),
    token: z.string().regex(/^fixture_[a-f0-9]{32}$/),
  }),
  message: z.strictObject({
    template: z.enum(Object.values(templates)),
    language: z.enum(languages),
  }),
});
export const deliveryResult = z.discriminatedUnion('outcome', [
  z.strictObject({
    mode: z.literal('simulation'),
    outcome: z.literal('SIMULATED'),
    providerReference: z.string().regex(providerReferencePattern),
  }),
  z.strictObject({
    mode: z.literal('simulation'),
    outcome: z.literal('FAILED'),
    failureCode: z.enum(
      failureCodes.filter((code) => code !== 'OUTCOME_UNKNOWN'),
    ),
  }),
  z.strictObject({
    mode: z.literal('simulation'),
    outcome: z.literal('UNKNOWN'),
    failureCode: z.literal(failureCodes[1]),
  }),
]);

export function notificationMode(env) {
  if (
    env.NOTIFICATION_LIVE_SMS_ENABLED !== undefined &&
    env.NOTIFICATION_LIVE_SMS_ENABLED !== 'false'
  )
    return 'unavailable';
  if (env.NOTIFICATION_SMS_MODE === 'simulation') return 'simulation';
  return env.NOTIFICATION_SMS_MODE === undefined ? 'disabled' : 'unavailable';
}
