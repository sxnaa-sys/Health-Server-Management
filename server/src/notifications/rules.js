import { z } from 'zod';
import { objectId } from '../auth/validation.js';

export const eventRules = Object.freeze({
  APPOINTMENT_CONFIRMED: { from: ['PENDING_APPROVAL'], to: 'CONFIRMED' },
  APPOINTMENT_REJECTED: { from: ['PENDING_APPROVAL'], to: 'REJECTED' },
  APPOINTMENT_CANCELLED: {
    from: ['PENDING_APPROVAL', 'CONFIRMED'],
    to: 'CANCELLED',
  },
  APPOINTMENT_RESCHEDULED: { from: ['CONFIRMED'], to: 'CONFIRMED' },
});
export const eventTypes = Object.keys(eventRules);
export const reminderType = 'APPOINTMENT_REMINDER';
export const types = [...eventTypes, reminderType];
export const channel = 'SMS';
export const languages = ['en', 'fil'];
export const templates = Object.freeze(
  Object.fromEntries(types.map((type) => [type, type + '_V1'])),
);
export const sourceKinds = ['APPOINTMENT_EVENT', 'REMINDER_OCCURRENCE'];
export const relations = ['PATIENT', 'GUARDIAN'];
export const states = [
  'PENDING',
  'PROCESSING',
  'SIMULATED',
  'PROVIDER_ACCEPTED',
  'DELIVERED',
  'FAILED',
  'SUPPRESSED',
  'CANCELLED',
];
export const failureCodes = [
  'SIMULATION_FAILURE',
  'OUTCOME_UNKNOWN',
  'SIMULATION_TEMPORARY',
  'SIMULATION_PERMANENT',
  'SIMULATION_TIMEOUT',
];
export const suppressionReasons = [
  'PATIENT_UNAVAILABLE',
  'RECIPIENT_UNAVAILABLE',
  'AUTHORITY_UNAVAILABLE',
  'CONTACT_UNAVAILABLE',
  'CONTACT_CHANGED',
  'PERMISSION_REQUIRED',
  'PERMISSION_WITHDRAWN',
  'SOURCE_OBSOLETE',
  'REMINDER_EXPIRED',
];
export const endReasons = [
  ...suppressionReasons,
  ...failureCodes,
  'EXPLICIT_CANCELLATION',
];
export const notificationReferencePattern = /^MH-N-\d{6,16}$/;
export const appointmentReferencePattern = /^MH-A-\d{6,16}$/;
export const identity = objectId.transform((value) => value.toLowerCase());
export const providerReferencePattern = /^sim_[a-f0-9]{32}$/;
export const version = z.int().nonnegative();
export const uid = z.uuid().transform((value) => value.toLowerCase());
export const createInput = z
  .strictObject({
    appointmentId: z.string().regex(appointmentReferencePattern),
    patientId: identity,
    recipientId: identity,
    sourceEventId: identity,
    type: z.enum(types),
    channel: z.literal(channel),
    language: z.enum(languages),
    template: z.enum(Object.values(templates)),
  })
  .refine(({ type, template }) => templates[type] === template);
export const reminderIdentity = z.strictObject({
  kind: z.literal('REMINDER_OCCURRENCE'),
  id: uid,
  appointmentVersion: version,
});
export const command = z.strictObject({
  reference: z.string().regex(notificationReferencePattern),
  version,
});
export const finishInput = command
  .extend({
    claimId: uid,
    outcome: z.enum(['SIMULATED', 'FAILED']),
    providerReference: z.string().regex(providerReferencePattern).optional(),
    failureCode: z.enum(failureCodes).optional(),
  })
  .refine(({ outcome, providerReference, failureCode }) =>
    outcome === 'SIMULATED'
      ? !!providerReference && !failureCode
      : !!failureCode && !providerReference,
  );
export const invalidateInput = command.extend({
  claimId: uid.optional(),
  outcome: z.enum(['SUPPRESSED', 'CANCELLED']),
});
const transitions = {
  PENDING: ['PROCESSING', 'SUPPRESSED', 'CANCELLED'],
  FAILED: ['PROCESSING', 'SUPPRESSED', 'CANCELLED'],
  PROCESSING: ['SIMULATED', 'FAILED', 'SUPPRESSED', 'CANCELLED'],
};
export function canTransition(
  from,
  to,
  { interruptible = false, retryable = false } = {},
) {
  return (
    Object.hasOwn(transitions, from) &&
    transitions[from].includes(to) &&
    (from !== 'FAILED' || retryable) &&
    (from !== 'PROCESSING' ||
      !['SUPPRESSED', 'CANCELLED'].includes(to) ||
      interruptible)
  );
}

export class NotificationError extends Error {
  constructor(code, status = 409) {
    super('Notification operation unavailable.');
    this.code = code;
    this.status = status;
  }
}
export function fail(code, status) {
  throw new NotificationError(code, status);
}
export function checked(schema, data) {
  const validated = schema.safeParse(data);
  if (!validated.success) fail('INVALID_NOTIFICATION_INPUT', 400);
  return validated.data;
}
