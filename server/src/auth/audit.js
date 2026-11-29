import { z } from 'zod';
import { AuditLog, auditReasons } from './models.js';
import { auditEvents, purposes } from './policy.js';
import { accountRole, objectId } from './validation.js';

const fields = z.strictObject({
  eventType: z.enum(auditEvents),
  actorAccountId: objectId.optional(),
  targetReference: objectId.optional(),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']),
  reasonCode: z.enum(auditReasons).optional(),
  requestId: z.uuid(),
  metadata: z
    .strictObject({
      role: accountRole.optional(),
      purpose: z.enum(purposes).optional(),
    })
    .optional(),
});

// Callers propagate rejection. Security-sensitive actions must not report success if their required audit write failed.
export function createAuditWriter({
  append = (event) => AuditLog.create(event),
  clock = Date.now,
} = {}) {
  return async (event) => {
    await append({ ...fields.parse(event), occurredAt: new Date(clock()) });
  };
}
export const writeSecurityAudit = createAuditWriter();
