import mongoose from 'mongoose';
import { z } from 'zod';
import { birthDate, email, mobile, objectId } from '../auth/validation.js';
import { manilaDate } from '../auth/policy.js';

export const patientIdPattern = /^MH-(?:[0-9]{6}|[1-9][0-9]{6,})$/;
export const onlineRegistrationSources = ['ONLINE_SELF', 'GUARDIAN_ASSISTED'];
export const registrationSources = [
  ...onlineRegistrationSources,
  'WALK_IN',
  'HISTORICAL_PAPER',
];
export const schemaOptions = {
  strict: 'throw',
  timestamps: true,
  autoIndex: false,
  autoCreate: false,
};
// Shared coordination metadata stays out of ordinary Mongoose projections.
export const appointmentFence = { type: Number, select: false };
export const reference = (ref, required = true) => ({
  type: mongoose.Schema.Types.ObjectId,
  ref,
  required,
});
export const textField = (maxlength, required = false) => ({
  type: String,
  trim: true,
  maxlength,
  required,
});
export const name = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’ʼ-]*$/u);
export const validBirth = (value, now = new Date()) =>
  birthDate.safeParse(value).success &&
  value > '0000-12-31' &&
  value <= manilaDate(now);
export const reason = z.enum([
  'IDENTITY_REVIEW',
  'DUPLICATE_REVIEW',
  'ADMINISTRATIVE_CORRECTION',
  'CARE_ASSIGNMENT',
  'CLINICAL_CORRECTION',
  'ENTERED_IN_ERROR',
  'OTHER',
]);
export const administrativeInput = z.strictObject({
  firstName: name,
  middleName: name.optional(),
  lastName: name,
  suffix: z.string().trim().min(1).max(24).optional(),
  dateOfBirth: birthDate.refine((value) => validBirth(value)),
  sex: z.enum(['FEMALE', 'MALE', 'UNKNOWN']).optional(),
  mobileNumber: mobile.optional(),
  email: email.optional(),
  address: z.strictObject({
    region: z.string().regex(/^\d{10}$/),
    province: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    municipality: z.string().regex(/^\d{10}$/),
    barangay: z.string().regex(/^\d{10}$/),
    details: z.string().trim().max(180).optional(),
  }),
});
export const safeId = (value) => objectId.parse(String(value ?? ''));
export const normalizeName = (value) =>
  value
    ?.normalize('NFKC')
    .toLocaleLowerCase('en')
    .replace(/[.’ʼ']/gu, '')
    .replace(/[-\s]+/gu, ' ')
    .trim();
export const matchFields = (row) => ({
  matchFirst: normalizeName(row.firstName),
  matchMiddle: normalizeName(row.middleName) ?? '',
  matchLast: normalizeName(row.lastName),
  matchFull: normalizeName(
    [row.firstName, row.middleName, row.lastName, row.suffix]
      .filter(Boolean)
      .join(' '),
  ),
  matchShort: normalizeName([row.firstName, row.lastName].join(' ')),
});
export const activeProfile = { status: { $ne: 'ARCHIVED' } };
