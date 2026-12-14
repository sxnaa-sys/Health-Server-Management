import { defenseEnabled } from '../../config/defense.js';
export const managementEnabled = (env) =>
  (process.env.NODE_ENV === 'test' || defenseEnabled(env)) &&
  env.NOTIFICATION_MANAGEMENT_ENABLED === 'true';

export const disclosureVersion = 'APPOINTMENT_SMS_V1';
