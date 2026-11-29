import { z } from 'zod';
import { registrationLegalVersions } from '@manito/shared';
import { mobile, email, newPassword, birthDate } from '../validation.js';
import { isAdult, manilaDate } from '../policy.js';

const name = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u);
const person = z.strictObject({
  firstName: name,
  middleName: name.optional(),
  lastName: name,
  suffix: z.enum(['Jr.', 'Sr.', 'II', 'III', 'IV', 'other']).optional(),
  dateOfBirth: birthDate,
});
const code = z.string().regex(/^[A-Za-z0-9-]{1,36}$/);
const address = z.strictObject({
  province: code,
  municipality: code,
  barangay: code,
  details: z
    .string()
    .trim()
    .max(180)
    .regex(/^[^\p{Cc}\p{Cf}]*$/u)
    .optional(),
});
const common = {
  submissionId: z.uuid(),
  patient: person,
  address,
  mobileNumber: mobile,
  email: z
    .string()
    .trim()
    .pipe(z.email())
    .refine((value) => email.safeParse(value).success)
    .optional(),
  password: newPassword,
  privacy: z.literal(true),
  terms: z.literal(true),
  privacyVersion: z.literal(registrationLegalVersions.privacy),
  termsVersion: z.literal(registrationLegalVersions.terms),
};
export const registrationBody = z.discriminatedUnion('mode', [
  z.strictObject({ ...common, mode: z.literal('self') }),
  z.strictObject({
    ...common,
    mode: z.literal('guardian'),
    guardian: person,
    relationship: z.enum(['mother', 'father', 'legal', 'other']),
    authority: z.literal(true),
    dependentAddress: address.optional(),
  }),
]);

const place = z.strictObject({
  id: code,
  label: z.string().trim().min(1).max(160),
});
export const catalogSchema = z
  .array(
    place.extend({
      cities: z
        .array(place.extend({ barangays: z.array(place).min(1) }))
        .min(1),
    }),
  )
  .min(1)
  .refine((items) => {
    const ids = new Set();
    return items.every(check);
    function check(entry) {
      if (ids.has(entry.id)) return false;
      ids.add(entry.id);
      return (entry.cities ?? entry.barangays ?? []).every(check);
    }
  });

export function validRegistration(data, catalog, now) {
  const today = manilaDate(now);
  const validBirth = (birth) => birth > '0000-12-31' && birth <= today;
  const validAddress = (value) =>
    catalog
      .find(({ id }) => id === value.province)
      ?.cities.find(({ id }) => id === value.municipality)
      ?.barangays.some(({ id }) => id === value.barangay);
  if (!validBirth(data.patient.dateOfBirth) || !validAddress(data.address))
    return false;
  if (data.mode === 'self') return isAdult(data.patient.dateOfBirth, now);
  return (
    validBirth(data.guardian.dateOfBirth) &&
    isAdult(data.guardian.dateOfBirth, now) &&
    !isAdult(data.patient.dateOfBirth, now) &&
    (!data.dependentAddress || validAddress(data.dependentAddress))
  );
}
