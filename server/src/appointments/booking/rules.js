import { createHash } from 'node:crypto';
import { z } from 'zod';
import { objectId } from '../../auth/validation.js';
import { duration } from '../../catalog/validation.js';
import { local, plain, states } from '../rules.js';

const id = objectId.transform((value) => value.toLowerCase());
export const reference = z.string().regex(/^MH-A-\d{6,16}$/);
export const bookingSubmission = z.strictObject({
  patientId: id,
  serviceRef: z.uuid(),
  preferredDoctorRef: z.uuid().optional(),
  requested: local,
  expectedDurationMinutes: duration,
  reason: plain(500).optional(),
  pendingApprovalAcknowledged: z.literal(true),
  key: z.uuid().transform((value) => value.toLowerCase()),
});
export const profileQuery = z.strictObject({ patientId: id });
export const listQuery = profileQuery.extend({
  group: z.enum(['active', 'history']).default('active'),
  status: z.enum(states).optional(),
  page: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .pipe(z.int().max(50))
    .default(1),
});
export const groups = {
  active: ['PENDING_APPROVAL', 'CONFIRMED', 'IN_PROGRESS'],
  history: ['REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
};
export const bookingDigest = (input) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        input.serviceRef,
        input.preferredDoctorRef ?? null,
        input.requested.date,
        input.requested.startMinute,
        input.expectedDurationMinutes,
        input.reason ?? null,
      ]),
    )
    .digest('hex');
