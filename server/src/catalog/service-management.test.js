import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  candidateQuery,
  categoryQuery,
  serviceQuery,
} from './service-directory.js';
import { classification, code, serviceInput } from './validation.js';

describe('healthcare service contracts', () => {
  const id = 'a'.repeat(24);
  const input = {
    name: 'Synthetic service',
    categoryId: id,
    description: 'Synthetic description',
    durationMinutes: 30,
  };

  it('defaults to inactive, preserves preparation line breaks and forbids writable status and metadata in content', () => {
    const form = serviceInput.omit({ status: true });
    const preparation = 'Synthetic first line\nSynthetic second line';
    expect(form.parse({ ...input, preparation }).preparation).toBe(preparation);
    expect(serviceInput.parse(input).status).toBe('INACTIVE');
    for (const field of [
      'status',
      'serviceId',
      'published',
      'price',
      'assignedBy',
    ])
      expect(form.safeParse({ ...input, [field]: 'unexpected' }).success).toBe(
        false,
      );
    for (const durationMinutes of [0, 1441, 15.5, '30'])
      expect(form.safeParse({ ...input, durationMinutes }).success).toBe(false);
  });

  it('normalizes category codes and validates bounded fixed query shapes', () => {
    expect(
      classification
        .extend({ code })
        .parse({ name: 'Synthetic category', code: '  fixture-care  ' }).code,
    ).toBe('FIXTURE-CARE');
    expect(
      classification.extend({ code }).parse({
        name: 'Suggested category',
        code: 'SUGGESTED_CATEGORY',
      }).status,
    ).toBe('INACTIVE');
    expect(
      serviceQuery.parse({
        page: '999',
        status: 'ACTIVE',
        eligibility: 'ineligible',
        category: id,
      }),
    ).toMatchObject({ page: 999, scope: 'current' });
    expect(
      categoryQuery.parse({ scope: 'archived', search: '  Fixture  ' }),
    ).toMatchObject({ scope: 'archived', search: 'Fixture' });
    for (const invalid of [
      { page: '1000' },
      { page: '0' },
      { category: 'invalid' },
      { sort: 'private' },
      { eligibility: 'bookable' },
    ])
      expect(serviceQuery.safeParse(invalid).success).toBe(false);
    expect(candidateQuery.safeParse({ search: { nested: true } }).success).toBe(
      false,
    );
  });

  it('provides English and Filipino messages for all service features and decision codes', () => {
    const messages = (locale) =>
      JSON.parse(
        readFileSync(
          new URL(
            '../../../client/src/locales/' + locale + '.json',
            import.meta.url,
          ),
          'utf8',
        ),
      ).serviceManagement;
    const en = messages('en');
    const fil = messages('fil');
    expect(Object.keys(en).sort()).toEqual(Object.keys(fil).sort());
    expect(
      Object.values(fil).every(
        (message) => typeof message === 'string' && message.trim(),
      ),
    ).toBe(true);
    for (const reason of [
      'ACCOUNT_INACTIVE',
      'PROFILE_INCOMPLETE',
      'DOCTOR_NOT_ACTIVE',
      'LICENSE_UNVERIFIED',
      'SPECIALTY_UNAVAILABLE',
      'SERVICE_UNAVAILABLE',
      'ALREADY_ASSIGNED',
      'ASSIGNMENT_INACTIVE',
    ])
      expect(fil[reason]).toBeTruthy();
  });
});
