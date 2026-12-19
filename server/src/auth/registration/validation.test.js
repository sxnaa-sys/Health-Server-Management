import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  addressLocalities,
  catalogSchema,
  validAddress,
} from './validation.js';
import { addressLabels } from '../../reference-data/address.js';

const catalog = catalogSchema.parse(
  JSON.parse(
    await readFile(
      new URL('../../reference-data/psgc-2026-10-12.json', import.meta.url),
      'utf8',
    ),
  ),
);

describe('pinned PSGC catalog', () => {
  it('matches PSA 3Q 2026 counts and keeps PSGC identifiers as strings', () => {
    expect(catalog.counts).toEqual({
      regions: 18,
      provinces: 82,
      cities: 149,
      municipalities: 1493,
      barangays: 42010,
      selectableLocalities: 1642,
    });
    expect(catalog.regions[0].code).toMatch(/^\d{10}$/);
    expect(catalog.regions.some(({ name }) => name.includes('NCR'))).toBe(true);
  });

  it('contains the editable Region V, Albay, Manito default path', () => {
    const locations = addressLocalities(catalog, '0500000000', '0500500000');
    expect(locations.find(({ code }) => code === '0500511000')?.name).toBe(
      'Manito',
    );
    expect(
      validAddress(
        {
          region: '0500000000',
          province: '0500500000',
          municipality: '0500511000',
          barangay: '0500511001',
        },
        catalog,
      ),
    ).toBe(true);
  });

  it('supports NCR cities and Manila submunicipality barangays', () => {
    expect(
      validAddress(
        {
          region: '1300000000',
          municipality: '1380600000',
          barangay: '1380601001',
        },
        catalog,
      ),
    ).toBe(true);
  });

  it('supports independent cities, the BARMM Special Geographic Area, and Isabela', () => {
    expect(
      validAddress(
        {
          region: '0900000000',
          municipality: '0931700000',
          barangay: '0931700001',
        },
        catalog,
      ),
    ).toBe(true);
    expect(
      validAddress(
        {
          region: '1900000000',
          municipality: '1999901000',
          barangay: '1999901001',
        },
        catalog,
      ),
    ).toBe(true);
    expect(
      addressLocalities(catalog, '0900000000').some(
        ({ code }) => code === '0990101000',
      ),
    ).toBe(true);
  });

  it('resolves display labels without changing the stored PSGC codes', async () => {
    await expect(
      addressLabels({
        region: '0500000000',
        province: '0500500000',
        municipality: '0500511000',
        barangay: '0500511001',
      }),
    ).resolves.toEqual({
      region: 'Region V (Bicol Region)',
      province: 'Albay',
      municipality: 'Manito',
      barangay: expect.any(String),
    });
    await expect(
      addressLabels({
        region: '1300000000',
        municipality: '1380600000',
        barangay: '1380601001',
      }),
    ).resolves.toMatchObject({
      region: 'National Capital Region (NCR)',
      municipality: 'City of Manila',
    });
  });

  it('rejects codes from mismatched region, province, or locality parents', () => {
    const valid = {
      region: '0500000000',
      province: '0500500000',
      municipality: '0500511000',
      barangay: '0500511001',
    };
    expect(validAddress({ ...valid, region: '0100000000' }, catalog)).toBe(
      false,
    );
    expect(validAddress({ ...valid, province: '0102800000' }, catalog)).toBe(
      false,
    );
    expect(validAddress({ ...valid, barangay: '1380601001' }, catalog)).toBe(
      false,
    );
  });
});
