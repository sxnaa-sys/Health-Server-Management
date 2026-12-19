import {
  accountPasswordPolicy,
  passwordChecks,
  registrationLegalVersions,
  ROLES,
} from '@manito/shared';
import { z } from 'zod';
import {
  operationalCalendarDate,
  parseCalendarDate,
} from '../../utils/date-time.js';
import { normalizePhilippineMobile } from '../../utils/phone.js';

const email = z.email();
const name = z
  .string()
  .refine((value) => Boolean(value.trim()), 'required')
  .refine(
    (value) =>
      /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(value.replace(/^ +| +$/g, '')),
    'name',
  );
export const passwordPolicy = accountPasswordPolicy;
export const acknowledgments = registrationLegalVersions;

export function parseIdentifier(value) {
  const trimmed = value.trim();
  const phone = normalizePhilippineMobile(trimmed);
  if (phone) return { channel: 'sms', value: phone };
  if (email.safeParse(trimmed).success)
    return { channel: 'email', value: trimmed };
  return null;
}

export function ageOn(birthdate, today = operationalCalendarDate()) {
  if (
    !parseCalendarDate(birthdate) ||
    birthdate.startsWith('0000-') ||
    birthdate > today
  )
    return null;
  return (
    Number(today.slice(0, 4)) -
    Number(birthdate.slice(0, 4)) -
    Number(today.slice(5) < birthdate.slice(5))
  );
}

const required = z.string().trim().min(1, 'required');
const identifier = required.refine(
  (value) => Boolean(parseIdentifier(value)),
  'identifier',
);
function matchingPassword(role) {
  const password = z.string().superRefine((value, context) => {
    for (const [message, valid] of Object.entries(
      passwordChecks(value, role),
    )) {
      if (!valid) context.addIssue({ code: 'custom', message });
    }
  });
  return z
    .object({ password, confirmation: z.string().min(1, 'required') })
    .refine((values) => values.password === values.confirmation, {
      path: ['confirmation'],
      message: 'mismatch',
    });
}
const patientOrDoctorPassword = matchingPassword();
const administratorPassword = matchingPassword(ROLES.ADMIN);
export const passwordChangeSchema = (role) =>
  role === ROLES.ADMIN ? administratorPassword : patientOrDoctorPassword;
const contact = z.object({
  phone: required.refine(
    (value) => Boolean(normalizePhilippineMobile(value)),
    'phone',
  ),
  email: z
    .string()
    .trim()
    .refine((value) => !value || email.safeParse(value).success, 'email'),
});
const suffixes = ['Jr.', 'Sr.', 'II', 'III', 'IV', 'other'];
export { suffixes };
export const relationships = ['mother', 'father', 'legal', 'other'];

function person(prefix, adult) {
  return Object.fromEntries(
    Object.entries({
      first: name,
      middle: z
        .string()
        .refine(
          (value) => !value.trim() || name.safeParse(value).success,
          'name',
        ),
      last: name,
      suffix: z
        .string()
        .refine((value) => !value || suffixes.includes(value), 'required'),
      birth: required
        .refine((value) => ageOn(value) !== null, 'birth')
        .refine(
          (value) => {
            const age = ageOn(value);
            return age === null || (adult ? age >= 18 : age < 18);
          },
          adult ? 'adult' : 'minor',
        ),
    }).map(([key, value]) => [prefix + key, value]),
  );
}

export function addressOptions(catalog, region, province, municipality) {
  if (Array.isArray(catalog)) {
    const cities = catalog.find(({ id }) => id === province)?.cities ?? [];
    return {
      regions: [],
      provinces: catalog,
      cities,
      barangays: cities.find(({ id }) => id === municipality)?.barangays ?? [],
      provinceOptional: false,
    };
  }
  const selectedRegion = catalog?.regions?.find(
    (entry) => entry.code === region,
  );
  const provinces = selectedRegion?.provinces ?? [];
  const independent = [
    ...(selectedRegion?.localities ?? []),
    ...(selectedRegion?.specialAreas ?? []).flatMap((area) => area.localities),
  ];
  const cities = province
    ? (provinces.find((entry) => entry.code === province)?.localities ?? [])
    : independent;
  const locality = cities.find((entry) => entry.code === municipality);
  const barangays = locality
    ? [
        ...locality.barangays,
        ...locality.submunicipalities.flatMap((group) =>
          group.barangays.map((barangay) => ({
            ...barangay,
            submunicipality: group.name,
          })),
        ),
      ]
    : [];
  return {
    regions: catalog?.regions ?? [],
    provinces,
    cities,
    barangays,
    provinceOptional: independent.length > 0,
  };
}
export function addressLocalities(catalog, region, province) {
  return addressOptions(catalog, region, province, '').cities;
}
export function updateAddress(draft, prefix, level, value) {
  const next = { ...draft, [prefix + level]: value };
  if (level === 'region') {
    next[prefix + 'province'] = '';
    next[prefix + 'municipality'] = '';
    next[prefix + 'barangay'] = '';
  }
  if (level === 'province') next[prefix + 'municipality'] = '';
  if (level === 'province' || level === 'municipality' || level === 'region')
    next[prefix + 'barangay'] = '';
  return next;
}

function address(prefix, values, catalog) {
  if (Array.isArray(catalog)) {
    const { cities, barangays } = addressOptions(
      catalog,
      '',
      values[prefix + 'province'],
      values[prefix + 'municipality'],
    );
    return Object.fromEntries(
      Object.entries({
        province: catalog,
        municipality: cities,
        barangay: barangays,
      }).map(([key, choices]) => [
        prefix + key,
        required.refine(
          (value) => choices.some(({ id }) => id === value),
          'required',
        ),
      ]),
    );
  }
  const { regions, provinces, cities, barangays, provinceOptional } =
    addressOptions(
      catalog,
      values[prefix + 'region'],
      values[prefix + 'province'],
      values[prefix + 'municipality'],
    );
  const idOf = (place) => place.code ?? place.id;
  const rules = {
    region: required.refine(
      (value) => regions.some((entry) => idOf(entry) === value),
      'required',
    ),
    municipality: required.refine(
      (value) => cities.some((entry) => idOf(entry) === value),
      'required',
    ),
    barangay: required.refine(
      (value) => barangays.some((entry) => idOf(entry) === value),
      'required',
    ),
  };
  if (provinces.length || !provinceOptional)
    rules.province =
      provinceOptional && !values[prefix + 'province']
        ? z.string()
        : required.refine(
            (value) => provinces.some((entry) => idOf(entry) === value),
            'required',
          );
  return Object.fromEntries(
    Object.entries(rules).map(([key, schema]) => [prefix + key, schema]),
  );
}
const acknowledged = z.boolean().refine(Boolean, 'required');

export function fieldErrors(schema, values) {
  const result = schema.safeParse(values);
  const errors = {};
  if (!result.success)
    for (const issue of result.error.issues)
      errors[issue.path[0]] ??= issue.message;
  return errors;
}
export function registrationErrors(step, values, guardian, places) {
  const schemas = [
    () =>
      z.object({
        ...person('patient', !guardian),
        ...(guardian
          ? {
              ...person('guardian', true),
              relationship: required.refine(
                (value) => relationships.includes(value),
                'required',
              ),
            }
          : {}),
      }),
    () =>
      contact.extend({
        ...address('home', values, places),
        ...(guardian && !values.shared ? address('child', values, places) : {}),
      }),
    () => patientOrDoctorPassword,
    () =>
      z.object({
        privacy: acknowledged,
        terms: acknowledged,
        ...(guardian ? { authority: acknowledged } : {}),
      }),
  ];
  return fieldErrors(schemas[step](), values);
}
export const credentialSchemas = {
  login: z.object({
    identifier: z
      .string()
      .min(1, 'required')
      .refine(
        (value) =>
          /^[a-zA-Z0-9_.-]{4,32}$/.test(value) ||
          Boolean(parseIdentifier(value)),
        'identifier',
      ),
    password: z.string().min(1, 'required'),
  }),
  recovery: z.object({ identifier }),
  reset: patientOrDoctorPassword,
};
export function maskContact({ channel, value }) {
  if (channel === 'sms') return `${value.slice(0, 6)} ••• ${value.slice(-4)}`;
  const [local, domain] = value.split('@');
  return `${local[0]}•••@${domain}`;
}
