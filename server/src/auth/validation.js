import { z } from 'zod';
import {
  normalizePhilippineMobile,
  passwordChecks,
  ROLES,
} from '@manito/shared';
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
// The hash helper also accepts internal authentication secrets.
export const passwordHashInput = z
  .string()
  .refine(
    (value) => codePoints(value) <= password.hashInputMax && /\S/u.test(value),
  );
const passwordForRole = (role) =>
  z
    .string()
    .refine((value) =>
      Object.values(passwordChecks(value, role)).every(Boolean),
    );
export const newPassword = passwordForRole();
export const administratorPassword = passwordForRole(ROLES.ADMIN);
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
