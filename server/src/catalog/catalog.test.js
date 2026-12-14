import { describe, expect, it } from 'vitest';
import { HealthcareService } from './models.js';
import { internalProfile } from './service.js';
import {
  biography,
  canVerify,
  code,
  duration,
  formatCatalogId,
  professional,
  serviceInput,
} from './validation.js';

const specialty = 'a'.repeat(24);
const profile = {
  displayName: 'Synthetic Ana O’Neill-García',
  professionalTitle: 'Synthetic title',
  primarySpecialtyId: specialty,
  licenseNumber: 'SYNTHETIC / TEST-01',
};

describe('professional catalog contracts', () => {
  it('formats independent Doctor and service sequences without truncating larger numbers', () => {
    expect(formatCatalogId('MH-D', 1)).toBe('MH-D-000001');
    expect(formatCatalogId('MH-S', 1)).toBe('MH-S-000001');
    expect(formatCatalogId('MH-S', 1_000_000)).toBe('MH-S-1000000');
    for (const sequence of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      expect(() => formatCatalogId('MH-D', sequence)).toThrow(
        'Catalog identifier unavailable.',
      );
  });

  it('normalizes configurable codes and bounds plain professional fields', () => {
    expect(code.parse(' fixture-care ')).toBe('FIXTURE-CARE');
    expect(professional.parse(profile).licenseNumber).toBe(
      profile.licenseNumber,
    );
    expect(
      professional.safeParse({
        ...profile,
        additionalSpecialtyIds: [specialty.toUpperCase()],
      }).success,
    ).toBe(false);
    expect(
      professional.safeParse({ ...profile, primarySpecialtyId: 'invalid' })
        .success,
    ).toBe(false);
    expect(
      professional.safeParse({ ...profile, published: true }).success,
    ).toBe(false);
    expect(
      biography.safeParse({ biography: 'Synthetic', accountId: specialty })
        .success,
    ).toBe(false);
    expect(biography.safeParse({ biography: 'x'.repeat(2001) }).success).toBe(
      false,
    );
  });

  it('requires review before verification and deliberate resubmission after rejection', () => {
    expect(canVerify('UNVERIFIED', 'VERIFIED')).toBe(false);
    expect(canVerify('UNVERIFIED', 'PENDING_REVIEW')).toBe(true);
    expect(canVerify('PENDING_REVIEW', 'VERIFIED')).toBe(true);
    expect(canVerify('PENDING_REVIEW', 'REJECTED')).toBe(true);
    expect(canVerify('REJECTED', 'PENDING_REVIEW')).toBe(true);
    expect(canVerify('VERIFIED', 'REJECTED')).toBe(false);
  });

  it('validates service duration at the input and persistence boundaries', async () => {
    for (const value of [0, '15', 20.5, 1441, Infinity])
      expect(duration.safeParse(value).success).toBe(false);
    const input = {
      categoryId: specialty,
      name: 'Synthetic service',
      durationMinutes: 1440,
      description: 'Synthetic description',
    };
    expect(serviceInput.parse(input).durationMinutes).toBe(1440);
    expect(serviceInput.safeParse({ ...input, price: 0 }).success).toBe(false);
    await expect(
      new HealthcareService({ ...input, durationMinutes: 0 }).validate(),
    ).rejects.toMatchObject({ errors: { durationMinutes: expect.any(Error) } });
  });

  it('restricts license and review fields to the administrative projection', () => {
    const row = {
      ...profile,
      _id: specialty,
      accountId: specialty,
      verificationNotes: 'Private synthetic note',
      passwordHash: 'never included',
    };
    const owner = internalProfile(row, false);
    const admin = internalProfile(row, true);
    expect(owner).not.toHaveProperty('licenseNumber');
    expect(owner).not.toHaveProperty('verificationNotes');
    expect(owner).not.toHaveProperty('accountId');
    expect(admin.licenseNumber).toBe(profile.licenseNumber);
    expect(admin).not.toHaveProperty('passwordHash');
  });
});
