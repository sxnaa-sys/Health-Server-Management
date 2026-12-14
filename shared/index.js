export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  DOCTOR: 'DOCTOR',
  PATIENT: 'PATIENT',
});
export const APP_TIMEZONE = 'Asia/Manila';
export const API_PATHS = Object.freeze({
  health: '/api/health',
  ready: '/api/ready',
});

export const appointmentStatuses = Object.freeze([
  'pending',
  'approved',
  'inProgress',
  'completed',
  'declined',
  'cancelled',
  'noShow',
]);

export { normalizePhilippineMobile } from './phone.js';

export const registrationPasswordPolicy = Object.freeze({ min: 15, max: 128 });
export const registrationLegalVersions = Object.freeze({
  privacy: 'capstone-draft-1',
  terms: 'capstone-draft-1',
});

export {
  reportingSelections,
  presentReport,
  findReportDefinition,
} from './reporting.js';
