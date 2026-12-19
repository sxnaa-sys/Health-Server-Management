import { z } from 'zod';
import { objectId } from '../auth/validation.js';

export const operationalStates = ['ACTIVE', 'INACTIVE', 'UNAVAILABLE'];
export const catalogStates = ['ACTIVE', 'INACTIVE'];
export const verificationStates = [
  'UNVERIFIED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED',
];
export const text = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u);
export const duration = z.int().min(1).max(1440);
export const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9_-]{1,39}$/);
export const professional = z
  .strictObject({
    displayName: text(120),
    professionalTitle: text(120),
    primarySpecialtyId: objectId,
    additionalSpecialtyIds: z.array(objectId).max(20).default([]),
    licenseNumber: text(100),
    biography: text(2000).nullable().default(null),
  })
  .refine(({ primarySpecialtyId, additionalSpecialtyIds }) => {
    const ids = [primarySpecialtyId, ...additionalSpecialtyIds].map((id) =>
      id.toLowerCase(),
    );
    return new Set(ids).size === ids.length;
  });
export const biography = z.strictObject({ biography: text(2000).nullable() });
export const classification = z.strictObject({
  name: text(120),
  description: text(1000).nullable().default(null),
  status: z.enum(catalogStates).default('INACTIVE'),
});
export const classificationUpdate = z
  .strictObject({
    name: text(120).optional(),
    description: text(1000).nullable().optional(),
    status: z.enum(catalogStates).optional(),
  })
  .refine((input) => Object.keys(input).length > 0);
const serviceText = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .refine((value) => !/\p{Cc}/u.test(value.replace(/[\r\n\t]/g, '')));
export const serviceInput = z.strictObject({
  name: text(120),
  categoryId: objectId,
  description: serviceText,
  preparation: serviceText.nullable().default(null),
  durationMinutes: duration,
  status: z.enum(catalogStates).default('INACTIVE'),
});
export const verification = z.strictObject({
  status: z.enum(['PENDING_REVIEW', 'VERIFIED', 'REJECTED']),
  notes: text(1000).nullable().default(null),
});
export const canVerify = (from, to) =>
  to === 'PENDING_REVIEW'
    ? ['UNVERIFIED', 'REJECTED'].includes(from)
    : from === 'PENDING_REVIEW' && ['VERIFIED', 'REJECTED'].includes(to);

export function formatCatalogId(prefix, sequence) {
  if (
    !['MH-D', 'MH-S', 'MH-A', 'MH-N'].includes(prefix) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 1
  )
    throw new Error('Catalog identifier unavailable.');
  return prefix + '-' + String(sequence).padStart(6, '0');
}
