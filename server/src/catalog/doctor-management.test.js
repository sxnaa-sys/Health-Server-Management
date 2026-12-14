import { describe, expect, it } from 'vitest';
import { doctorQuery, specialtyQuery } from './doctor-directory.js';
import { matchesCatalogIndex } from './indexes.js';

describe('Doctor management contracts', () => {
  it('validates bounded pagination, supported sorts, status and literal search', () => {
    expect(doctorQuery.parse({ search: '  Ana.*  ' })).toMatchObject({
      page: 1,
      search: 'Ana.*',
      sort: 'name',
      scope: 'current',
    });
    for (const filter of [
      { page: '1000' },
      { page: '0' },
      { page: '1.5' },
      { page: ['1'] },
      { sort: 'licenseNumber' },
      { operationalStatus: 'BOOKABLE' },
      { specialty: 'invalid' },
      { accountStatus: 'INVITED' },
      { search: { unexpected: true } },
    ])
      expect(doctorQuery.safeParse(filter).success).toBe(false);
    expect(
      specialtyQuery.parse({ scope: 'archived', page: '2' }),
    ).toMatchObject({
      scope: 'archived',
      page: 2,
    });
  });

  it('checks keys, uniqueness, partial expression and collation even when names match', () => {
    const planned = {
      name: 'pair',
      key: { doctorId: 1, serviceId: 1 },
      unique: true,
      partialFilterExpression: { status: 'ACTIVE' },
    };
    expect(
      matchesCatalogIndex({ ...planned, name: 'previous_pair' }, planned),
    ).toBe(true);
    for (const actual of [
      { ...planned, key: { serviceId: 1, doctorId: 1 } },
      { ...planned, unique: false },
      { ...planned, partialFilterExpression: { status: 'INACTIVE' } },
      { ...planned, partialFilterExpression: undefined },
      { ...planned, collation: { locale: 'en', strength: 2 } },
      { ...planned, sparse: true },
      { ...planned, hidden: true },
    ])
      expect(matchesCatalogIndex(actual, planned)).toBe(false);
  });
});
