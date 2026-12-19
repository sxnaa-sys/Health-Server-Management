import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AuditLog } from '../auth/models.js';
import { guardianAllows, permits } from '../auth/guardian/permissions.js';
import { administrativeInput } from './fields.js';
import { releasedSummaryFilter } from './clinical.js';

const patient = {
  role: 'PATIENT',
  accountStatus: 'ACTIVE',
  userId: 'guardian',
};
const profile = {
  _id: 'dependent',
  dateOfBirth: '2018-05-01',
  status: 'ACTIVE',
};
const approval = {
  guardianAccountId: patient.userId,
  dependentPatientProfileId: profile._id,
  status: 'APPROVED',
  reviewMode: 'simulation',
  approvedScopes: ['RELEASED_SUMMARIES'],
  expiresAt: new Date('2026-12-03'),
};

describe('patient record security contracts', () => {
  it('separates administrative and clinical permissions', () => {
    const operator = { accountStatus: 'ACTIVE', role: 'ADMIN' };
    expect(permits(operator, 'patient:admin')).toBe(true);
    expect(permits(operator, 'patient:clinical')).toBe(false);
    expect(permits({ ...operator, role: 'DOCTOR' }, 'patient:admin')).toBe(
      false,
    );
  });

  it('requires an active dependent, approved scope, and a current relationship', () => {
    const at = new Date('2026-12-02');
    const allowed = (subject, relationship, when = at) =>
      guardianAllows(
        patient,
        relationship,
        subject,
        'RELEASED_SUMMARIES',
        true,
        when,
      );
    expect(allowed(profile, approval)).toBe(true);
    expect(allowed({ ...profile, status: 'ARCHIVED' }, approval)).toBe(false);
    expect(allowed(profile, approval, approval.expiresAt)).toBe(false);
    expect(allowed(profile, { ...approval, revokedAt: at })).toBe(false);
    expect(allowed(profile, { ...approval, approvedScopes: [] })).toBe(false);
    expect(releasedSummaryFilter(profile._id, true)).toEqual({
      patientProfileId: profile._id,
      status: 'RELEASED',
      audience: 'PATIENT_AND_GUARDIAN',
    });
  });

  it('rejects protected administrative fields and unstructured audit metadata', async () => {
    const input = {
      firstName: 'Synthetic',
      lastName: 'Profile',
      dateOfBirth: '1990-01-01',
      address: {
        region: '0500000000',
        province: '0500500000',
        municipality: '0500511000',
        barangay: '0500511001',
      },
    };
    expect(administrativeInput.safeParse(input).success).toBe(true);
    expect(
      administrativeInput.safeParse({ ...input, accountId: 'untrusted' })
        .success,
    ).toBe(false);
    const event = {
      eventType: 'PATIENT_ACCESS_DENIED',
      resourceType: 'PATIENT_PROFILE',
      requestId: randomUUID(),
      occurredAt: new Date(),
      outcome: 'DENIED',
      reasonCode: 'ROLE',
      metadata: { role: 'PATIENT' },
    };
    await expect(new AuditLog(event).validate()).resolves.toBeUndefined();
    await expect(
      new AuditLog({ ...event, reasonCode: 'A free-text reason' }).validate(),
    ).rejects.toThrow();
    await expect(
      new AuditLog({
        ...event,
        metadata: { notes: 'Synthetic text' },
      }).validate(),
    ).rejects.toThrow();
  });
});
