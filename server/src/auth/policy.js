import { APP_TIMEZONE, ROLES } from '@manito/shared';

export const scheduleExceptionReasons = Object.freeze([
  'LEAVE',
  'UNAVAILABLE',
  'SCHEDULE_CHANGE',
  'OTHER',
]);
export const roles = Object.freeze(Object.values(ROLES));
export const statuses = Object.freeze([
  'PENDING_VERIFICATION',
  'PENDING_SETUP',
  'ACTIVE',
  'SUSPENDED',
]);
export const staff = (role) => role === ROLES.ADMIN || role === ROLES.DOCTOR;
export const password = Object.freeze({
  hashInputMax: 128,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  concurrency: 2,
});
export const otp = Object.freeze({
  length: 6,
  ttl: 300_000,
  cooldown: 60_000,
  attempts: 5,
});
export const idle = (role) => (staff(role) ? 900_000 : 1800_000);
export const absolute = (role, env) =>
  (staff(role)
    ? env.STAFF_ABSOLUTE_SESSION_TIMEOUT_SECONDS
    : env.PATIENT_ABSOLUTE_SESSION_TIMEOUT_SECONDS) * 1000;
export const purposes = Object.freeze([
  'PATIENT_REGISTRATION',
  'MOBILE_VERIFICATION',
  'PASSWORD_RECOVERY',
  'SENSITIVE_ACCOUNT_CHANGE',
]);
export const rateScopes = Object.freeze([
  'login',
  'sessionContinue',
  'registration',
  'otpStart',
  'otpResend',
  'otpCheck',
  'recovery',
  'recoveryRequest',
  'recoveryCheck',
  'recoveryReset',
  'accountSecurity',
  'guardian',
  'appointmentAvailability',
  'appointmentBooking',
  'appointmentManagement',
  'notificationManagement',
  'notificationInbox',
  'notificationPreferences',
  'invitation',
  'mfa',
]);
export const auditEvents = Object.freeze([
  'NOTIFICATION_CREATED',
  'REPORTING_ACCESSED',
  'NOTIFICATION_PERMISSION_CHANGED',
  'NOTIFICATION_LANGUAGE_CHANGED',
  'NOTIFICATION_PREVIEWED',
  'NOTIFICATION_RECOVERY_REQUESTED',
  'NOTIFICATION_RECOVERY_FINISHED',

  'NOTIFICATION_REMINDER_PLANNED',
  'NOTIFICATION_REMINDER_PROCESSED',
  'NOTIFICATION_REMINDER_DEFERRED',
  'NOTIFICATION_EVENT_CAPTURED',
  'NOTIFICATION_EVENT_PROCESSED',
  'NOTIFICATION_SIMULATION_RECORDED',
  'NOTIFICATION_CLAIM_RECOVERED',
  'NOTIFICATION_TRANSITIONED',
  'NOTIFICATION_ATTEMPT_RECORDED',
  'APPOINTMENT_REQUESTED',
  'APPOINTMENT_CONFIRMED',
  'APPOINTMENT_REJECTED',
  'APPOINTMENT_CANCELLED',
  'APPOINTMENT_RESCHEDULED',
  'APPOINTMENT_STARTED',
  'APPOINTMENT_COMPLETED',
  'APPOINTMENT_NO_SHOW',
  'APPOINTMENT_REVIEW_REQUIRED',
  'APPOINTMENT_ADMIN_READ',
  'APPOINTMENT_REVIEW_RESOLVED',
  'SCHEDULE_CREATED',
  'SCHEDULE_SUPERSEDED',
  'SCHEDULE_EXCEPTION_CREATED',
  'SCHEDULE_EXCEPTION_CANCELLED',
  'SCHEDULE_REVIEWED',
  'SCHEDULE_ACCESS_DENIED',
  'AVAILABILITY_SUBMITTED',
  'AVAILABILITY_APPROVED',
  'AVAILABILITY_REJECTED',
  'AVAILABILITY_WITHDRAWN',
  'AVAILABILITY_ACCESS_DENIED',
  'CATALOG_CREATED',
  'CATALOG_ACTIVATED',
  'CATALOG_REVOKED',
  'CATALOG_REASSIGNED',
  'CATALOG_UPDATED',
  'CATALOG_SPECIALTIES_CHANGED',
  'CATALOG_OPERATIONAL_STATUS_CHANGED',
  'CATALOG_LICENSE_RESET',
  'CATALOG_LICENSE_REVEALED',
  'CATALOG_LICENSE_PENDING_REVIEW',
  'CATALOG_LICENSE_VERIFIED',
  'CATALOG_LICENSE_REJECTED',
  'CATALOG_PUBLICATION_CHANGED',
  'CATALOG_DEACTIVATED',
  'CATALOG_ARCHIVED',
  'CATALOG_RESTORED',
  'CATALOG_ACCESS_DENIED',
  'PATIENT_PROFILE_CREATED',
  'PATIENT_PROFILE_ACCESSED',
  'PATIENT_DIRECTORY_ACCESSED',
  'PATIENT_PROFILE_UPDATED',
  'PATIENT_IDENTIFIER_ASSIGNED',
  'PATIENT_DUPLICATE_DETECTED',
  'PATIENT_DUPLICATE_REVIEWED',
  'PATIENT_LINK_REQUESTED',
  'PATIENT_LINK_APPROVED',
  'PATIENT_LINK_REJECTED',
  'PATIENT_LINK_CANCELLED',
  'PATIENT_PROFILE_ARCHIVED',
  'PATIENT_PROFILE_RESTORED',
  'PATIENT_CARE_GRANTED',
  'PATIENT_CARE_REVOKED',
  'PATIENT_CLINICAL_CREATED',
  'PATIENT_CLINICAL_ACCESSED',
  'PATIENT_CONSULTATION_ABANDONED',
  'PATIENT_SUMMARY_DRAFT_SAVED',
  'PATIENT_SUMMARY_REVISED',
  'PATIENT_RELEASED_RECORD_ACCESSED',
  'PATIENT_GUARDIAN_RECORD_ACCESSED',
  'PATIENT_CORRECTION_SUBMITTED',
  'PATIENT_CORRECTION_REVIEWED',
  'PATIENT_CORRECTION_RESOLVED',
  'PATIENT_CORRECTION_REJECTED',
  'PATIENT_CORRECTION_WITHDRAWN',
  'PATIENT_ALLERGY_CREATED',
  'PATIENT_ALLERGY_AMENDED',
  'PATIENT_CONDITION_CREATED',
  'PATIENT_CONDITION_AMENDED',
  'PATIENT_MEDICATION_CREATED',
  'PATIENT_MEDICATION_AMENDED',
  'PATIENT_VITALS_CREATED',
  'PATIENT_VITALS_AMENDED',
  'PATIENT_CLINICAL_UPDATED',
  'PATIENT_CLINICAL_FINALIZED',
  'PATIENT_CLINICAL_AMENDED',
  'PATIENT_HISTORY_ENCODED',
  'PATIENT_SUMMARY_RELEASED',
  'PATIENT_SUMMARY_WITHDRAWN',
  'PATIENT_ACCESS_DENIED',

  'REGISTRATION_STARTED',
  'OTP_RESEND_REQUESTED',
  'OTP_DELIVERY_FAILED',
  'GUARDIAN_REQUESTED',
  'AUTH_SUCCESS',
  'AUTH_FAILURE',
  'AUTH_RATE_LIMITED',
  'SESSION_CONTINUED',
  'SESSION_CREATED',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'ALL_SESSIONS_REVOKED',
  'ACCOUNT_ACTIVATED',
  'ADMIN_PROVISIONED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_REACTIVATED',
  'OTP_CREATED',
  'OTP_VERIFIED',
  'OTP_FAILED',
  'PASSWORD_CHANGED',
  'PASSWORD_RESET',
  'PASSWORD_RECOVERY_REQUESTED',
  'EMAIL_VERIFIED',
  'MOBILE_CHANGED',
  'MFA_ENROLLED',
  'MFA_VERIFIED',
  'MFA_REPLACED',
  'MFA_RECOVERY_USED',
  'MFA_RECOVERY_REGENERATED',
  'DOCTOR_INVITATION',
  'DOCTOR_INVITATIONS_VIEWED',
  'DOCTOR_INVITATION_LINK_REGENERATED',
  'DOCTOR_INVITATION_REVOKED',
  'DOCTOR_INVITATION_ACCEPTED',
  'GUARDIAN_REVIEW',
  'GUARDIAN_APPROVED',
  'GUARDIAN_REJECTED',
  'GUARDIAN_REVOKED',
  'PATIENT_CONTEXT_SELECTED',
  'AUTHORIZATION_DENIED',
]);

export const initialStatus = (role) =>
  role === ROLES.PATIENT
    ? 'PENDING_VERIFICATION'
    : staff(role)
      ? 'PENDING_SETUP'
      : undefined;

export function canTransition(account, target, evidence = {}) {
  if (!roles.includes(account.role)) return false;
  if (target === 'SUSPENDED')
    return account.status === 'ACTIVE' && evidence.authorizedAdmin === true;
  if (target !== 'ACTIVE' || account.status !== initialStatus(account.role))
    return false;
  if (account.role === ROLES.PATIENT)
    return (
      evidence.registrationComplete === true && evidence.mobileVerified === true
    );
  return (
    evidence.secureSetup === true &&
    evidence.mfaEnrolled === true &&
    (account.role === ROLES.ADMIN ||
      (evidence.invitationAccepted === true &&
        evidence.contactVerified === true))
  );
}

export function manilaDate(at) {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const parts = Object.fromEntries(
    today.map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isAdult(birthDate, at = new Date()) {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate))
    return false;
  const birth = new Date(`${birthDate}T00:00:00Z`);
  if (
    !Number.isFinite(birth.getTime()) ||
    birth.toISOString().slice(0, 10) !== birthDate
  )
    return false;
  const eighteenth = `${Number(birthDate.slice(0, 4)) + 18}${birthDate.slice(4)}`;
  return manilaDate(at) >= eighteenth;
}

export function canAccessDependent(account, relationship, patientId, adult) {
  return (
    account.role === ROLES.PATIENT &&
    account.status === 'ACTIVE' &&
    adult === true &&
    relationship?.status === 'APPROVED' &&
    relationship.guardianAccountId === account.id &&
    relationship.dependentPatientProfileId === patientId
  );
}
