import { z } from 'zod';
import { normalizePhilippineMobile } from '@manito/shared';
import { roles, statuses, password } from './policy.js';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
export const accountRole = z.enum(roles);
export const accountStatus = z.enum(statuses);
export const birthDate = z.iso.date();
const codePoints = (value) => Array.from(value).length;
export const loginPassword = z
  .string()
  .min(1)
  .refine((value) => codePoints(value) <= 1024);
const passwordWithMinimum = (minimum) =>
  z.string().refine((value) => {
    const length = codePoints(value);
    return length >= minimum && length <= password.max && /\S/u.test(value);
  });
export const newPassword = passwordWithMinimum(password.min);
export const localAdminPassword = passwordWithMinimum(8);
export const mobile = z
  .string()
  .max(40)
  .transform(normalizePhilippineMobile)
  .pipe(z.string());
export const email = z
  .string()
  .trim()
  .max(254)
  .pipe(z.email())
  .transform((value) => value.toLowerCase());
export const identifier = z
  .string()
  .max(254)
  .transform((value, context) => {
    const parsed = (value.includes('@') ? email : mobile).safeParse(value);
    if (parsed.success) return parsed.data;
    context.addIssue({ code: 'custom', message: 'Invalid identifier' });
    return z.NEVER;
  });
export const staffUsername = z
  .string()
  .regex(/^[a-zA-Z0-9_.-]{4,32}$/)
  .toLowerCase();
export const adminUsername = staffUsername;
export const loginIdentifier = z.union([staffUsername, identifier]);
export const loginBody = z.strictObject({
  identifier: loginIdentifier,
  password: loginPassword,
});
export const verificationBody = z.strictObject({
  challengeId: z.uuid(),
  code: z.string().regex(/^[0-9]{6}$/),
});
