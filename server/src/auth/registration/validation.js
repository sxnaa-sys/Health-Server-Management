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
const code = z.string().regex(/^\d{10}$/);
const address = z.strictObject({
  region: code,
  province: code.optional(),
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
  code: z.string().regex(/^\d{10}$/),
  name: z.string().trim().min(1).max(160),
});
const locality = place.extend({
  type: z.enum([
    'municipality',
    'component_city',
    'highly_urbanized_city',
    'independent_component_city',
  ]),
  barangays: z.array(place),
  submunicipalities: z.array(
    place.extend({ barangays: z.array(place).min(1) }),
  ),
});
const province = place.extend({ localities: z.array(locality).min(1) });
const region = place.extend({
  provinces: z.array(province),
  localities: z.array(locality),
  specialAreas: z.array(place.extend({ localities: z.array(locality).min(1) })),
});
export const catalogSchema = z.strictObject({
  version: z.string(),
  published: z.iso.date(),
  asOf: z.iso.date(),
  source: z.string(),
  sourceUrl: z.url(),
  transformedFrom: z.url(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  sourceCounts: z.record(z.string(), z.int().nonnegative()),
  counts: z.strictObject({
    regions: z.literal(18),
    provinces: z.literal(82),
    cities: z.literal(149),
    municipalities: z.literal(1493),
    barangays: z.literal(42010),
    selectableLocalities: z.literal(1642),
  }),
  regions: z.array(region).length(18),
});

export function addressLocalities(catalog, regionCode, provinceCode) {
  const selectedRegion = catalog.regions.find(
    ({ code }) => code === regionCode,
  );
  if (!selectedRegion) return [];
  if (provinceCode)
    return (
      selectedRegion.provinces.find(({ code }) => code === provinceCode)
        ?.localities ?? []
    );
  return [
    ...selectedRegion.localities,
    ...selectedRegion.specialAreas.flatMap((area) => area.localities),
  ];
}

export function validAddress(value, catalog) {
  const selectedRegion = catalog.regions.find(
    ({ code }) => code === value.region,
  );
  if (!selectedRegion) return false;
  if (
    value.province &&
    !selectedRegion.provinces.some(({ code }) => code === value.province)
  )
    return false;
  const locality = addressLocalities(
    catalog,
    value.region,
    value.province,
  ).find(({ code }) => code === value.municipality);
  return Boolean(
    locality &&
    [
      ...locality.barangays,
      ...locality.submunicipalities.flatMap((group) => group.barangays),
    ].some(({ code }) => code === value.barangay),
  );
}

export function validRegistration(data, catalog, now) {
  const today = manilaDate(now);
  const validBirth = (birth) => birth > '0000-12-31' && birth <= today;
  if (
    !validBirth(data.patient.dateOfBirth) ||
    !validAddress(data.address, catalog)
  )
    return false;
  if (data.mode === 'self') return isAdult(data.patient.dateOfBirth, now);
  return (
    validBirth(data.guardian.dateOfBirth) &&
    isAdult(data.guardian.dateOfBirth, now) &&
    !isAdult(data.patient.dateOfBirth, now) &&
    (!data.dependentAddress || validAddress(data.dependentAddress, catalog))
  );
}
