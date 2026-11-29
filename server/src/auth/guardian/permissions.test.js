import { describe, expect, it } from 'vitest';
import {
  doctorAssigned,
  guardianAllows,
  ownsProfile,
  permits,
} from './permissions.js';

const patient = { userId: 'a', role: 'PATIENT', accountStatus: 'ACTIVE' };
const profile = { _id: 'p', dateOfBirth: '2008-11-28' };
const relationship = {
  status: 'APPROVED',
  reviewMode: 'simulation',
  guardianAccountId: 'a',
  dependentPatientProfileId: 'p',
  approvedScopes: ['ADMINISTRATIVE_PROFILE'],
};
const allows = (overrides, at = '2026-11-27T15:59:59Z', pilot = true) =>
  guardianAllows(
    patient,
    { ...relationship, ...overrides },
    profile,
    'ADMINISTRATIVE_PROFILE',
    pilot,
    new Date(at),
  );

describe('guardian permissions', () => {
  it('denies unapproved grants, scopes, unrelated accounts and non-pilot access', () => {
    expect(allows()).toBe(true);
    expect(allows({ approvedScopes: ['RELEASED_SUMMARIES'] })).toBe(false);
    expect(allows({ guardianAccountId: 'other' })).toBe(false);
    expect(allows({ dependentPatientProfileId: 'other' })).toBe(false);
    expect(allows({ status: 'PENDING_REVIEW' })).toBe(false);
    expect(allows({ status: 'REJECTED' })).toBe(false);
    expect(allows({ status: 'REVOKED' })).toBe(false);
    expect(allows({}, undefined, false)).toBe(false);
    expect(allows({ reviewMode: undefined })).toBe(false);
  });

  it('restricts access at the Manila calendar boundary for adulthood', () => {
    expect(allows({}, '2026-11-27T15:59:59Z')).toBe(true);
    expect(allows({}, '2026-11-27T16:00:00Z')).toBe(false);
  });

  it('distinguishes owning an account from owning a profile', () => {
    expect(ownsProfile(patient, profile)).toBe(false);
    expect(ownsProfile(patient, { ...profile, accountId: 'a' })).toBe(true);
    expect(ownsProfile({ ...patient, role: 'ADMIN' }, { accountId: 'a' })).toBe(
      false,
    );
    expect(permits({ ...patient, role: 'ADMIN' }, 'clinical:read')).toBe(false);
    expect(
      permits({ ...patient, accountStatus: 'SUSPENDED' }, 'guardian:request'),
    ).toBe(false);
  });

  it('requires a matching Doctor identity and stored assignment', () => {
    const principal = {
      userId: 'doctor-account',
      role: 'DOCTOR',
      accountStatus: 'ACTIVE',
    };
    const doctor = { _id: 'doctor-profile', accountId: 'doctor-account' };
    expect(
      doctorAssigned(principal, doctor, { doctorId: 'doctor-profile' }),
    ).toBe(true);
    expect(
      doctorAssigned(principal, doctor, { doctorId: 'another-doctor' }),
    ).toBe(false);
    expect(doctorAssigned(principal, doctor, null)).toBe(false);
    expect(
      doctorAssigned({ ...principal, userId: 'another-account' }, doctor, {
        doctorId: 'doctor-profile',
      }),
    ).toBe(false);
  });
});
