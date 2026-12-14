import { birthDate } from '../validation.js';
import { isAdult } from '../policy.js';

export const guardianScopes = [
  'ADMINISTRATIVE_PROFILE',
  'REQUEST_APPOINTMENT',
  'VIEW_APPOINTMENTS',
  'REMINDER_PREFERENCES',
  'RELEASED_SUMMARIES',
];

const grants = {
  ADMIN: [
    'guardian:review',
    'patient:admin',
    'catalog:manage',
    'schedule:manage',
    'catalog:license',
    'catalog:audit',
    'appointment:manage',
  ],
  DOCTOR: ['doctor:own-profile', 'patient:clinical', 'appointment:assigned'],
  PATIENT: ['patient:profile', 'guardian:request', 'appointment:request'],
};

export const permits = (principal, permission) =>
  principal?.accountStatus === 'ACTIVE' &&
  Boolean(grants[principal.role]?.includes(permission));

export const ownsProfile = (principal, profile) =>
  permits(principal, 'patient:profile') &&
  profile?.status !== 'ARCHIVED' &&
  String(profile?.accountId) === principal.userId;

export function guardianAllows(
  principal,
  relationship,
  profile,
  scope,
  pilot,
  at,
) {
  return (
    permits(principal, 'patient:profile') &&
    pilot &&
    profile?.status !== 'ARCHIVED' &&
    relationship?.reviewMode === 'simulation' &&
    relationship.status === 'APPROVED' &&
    !relationship.identityReviewRequired &&
    !relationship.revokedAt &&
    (!relationship.expiresAt ||
      +new Date(relationship.expiresAt) > +new Date(at)) &&
    relationship.approvedScopes?.includes(scope) &&
    String(relationship.guardianAccountId) === principal.userId &&
    String(relationship.dependentPatientProfileId) === String(profile?._id) &&
    birthDate.safeParse(profile?.dateOfBirth).success &&
    !isAdult(profile.dateOfBirth, at)
  );
}

// Callers must obtain assignment and care grants from authoritative storage.
// This phase has no appointment or clinical endpoint that can issue these grants.
export function doctorAssigned(principal, doctor, appointment) {
  return (
    permits(principal, 'doctor:own-profile') &&
    Boolean(doctor?._id && appointment?.doctorId) &&
    String(doctor.accountId) === principal.userId &&
    String(appointment.doctorId) === String(doctor._id)
  );
}
