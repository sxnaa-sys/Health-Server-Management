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

export {
  catalogServiceCategorySuggestions,
  catalogSpecialtySuggestions,
} from './catalog-suggestions.js';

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

export const accountPasswordPolicy = Object.freeze({ min: 8, max: 128 });

export function passwordChecks(value, role) {
  const length = Array.from(value).length;
  return {
    passwordMin: length >= accountPasswordPolicy.min,
    passwordMax: length <= accountPasswordPolicy.max,
    passwordLetter: /\p{L}/u.test(value),
    passwordNumber: /\p{Nd}/u.test(value),
    passwordUppercase: role === ROLES.ADMIN || /\p{Lu}/u.test(value),
  };
}
export const registrationLegalVersions = Object.freeze({
  privacy: 'capstone-draft-1',
  terms: 'capstone-draft-1',
});

export {
  reportingSelections,
  presentReport,
  findReportDefinition,
} from './reporting.js';
