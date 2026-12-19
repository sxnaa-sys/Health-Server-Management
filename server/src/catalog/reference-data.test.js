import { describe, expect, it, vi } from 'vitest';
import {
  initializeReferenceData,
  proposedServiceCategories,
  proposedSpecialties,
  referenceInitializationPlan,
} from './reference-data.js';

function memoryModel() {
  const rows = new Map();
  const Model = {
    collection: {
      indexes: vi.fn(async () => [
        { name: 'code_1', key: { code: 1 }, unique: true },
      ]),
    },
    find: vi.fn(() => ({
      select: () => ({
        lean: async () =>
          [...rows.values()].map(({ _id, code, name, status }) => ({
            _id,
            code,
            name,
            status,
          })),
      }),
    })),
    updateOne: vi.fn(async ({ code }, { $setOnInsert }) => {
      if (rows.has(code)) return { upsertedId: null };
      const _id = `id-${rows.size + 1}`;
      rows.set(code, { ...$setOnInsert, _id });
      return { upsertedId: _id };
    }),
    all: () => [...rows.values()],
  };
  return Model;
}

describe('reference data preparation', () => {
  it('defines only the proposed RHU terms and keeps unconfirmed entries inactive', () => {
    expect(proposedSpecialties.map(({ name }) => name)).toEqual([
      'General Practice',
      'Family Medicine',
      'Internal Medicine',
      'Pediatrics',
      'Obstetrics and Gynecology',
      'Community Medicine',
      'Preventive Medicine',
    ]);
    expect(
      proposedSpecialties.every(({ status }) => status === 'INACTIVE'),
    ).toBe(true);
    expect(proposedServiceCategories).toHaveLength(7);
    expect(
      proposedServiceCategories.every(({ status }) => status === 'INACTIVE'),
    ).toBe(true);
  });

  it('reuses General Medicine instead of proposing a duplicate General Practice record', () => {
    const plan = referenceInitializationPlan('SPECIALTY', proposedSpecialties, [
      { code: 'GENERAL_MEDICINE', name: 'General Medicine', status: 'ACTIVE' },
    ]);
    expect(plan[0]).toMatchObject({
      action: 'reuse-equivalent-existing-name',
      existingCode: 'GENERAL_MEDICINE',
      existingStatus: 'ACTIVE',
    });
  });

  it('adds missing codes once, preserves existing entries, and audits inserts', async () => {
    const Specialty = memoryModel();
    const ServiceCategory = memoryModel();
    Specialty.db = { transaction: (work) => work({}) };
    const AuditLog = { create: vi.fn(async () => []) };
    const User = {
      findOne: () => ({
        select: () => ({
          lean: async () => ({ _id: 'admin-id', role: 'ADMIN' }),
        }),
      }),
    };
    const args = {
      Specialty,
      ServiceCategory,
      AuditLog,
      User,
      actorId: 'admin-id',
      requestId: '3cb40de2-6b87-4368-9ecb-ef960f5854f4',
    };
    const first = await initializeReferenceData(args);
    const second = await initializeReferenceData(args);
    expect(first.created).toHaveLength(14);
    expect(second.created).toEqual([]);
    expect(Specialty.all()).toHaveLength(7);
    expect(ServiceCategory.all()).toHaveLength(7);
    expect(Specialty.all().every(({ status }) => status === 'INACTIVE')).toBe(
      true,
    );
    expect(
      ServiceCategory.all().every(({ status }) => status === 'INACTIVE'),
    ).toBe(true);
    expect(AuditLog.create).toHaveBeenCalledTimes(1);
    expect(AuditLog.create.mock.calls[0][0]).toHaveLength(14);
  });
});
