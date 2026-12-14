import {
  reportingSettings,
  validReportingSettings,
} from '../reporting/config.js';
import {
  reminderSettings,
  validReminderSettings,
} from '../notifications/reminder-policy.js';
import {
  isolatedAdminEnvironment,
  staffWorkflowEnvironment,
} from '../auth/staff/local-admin.js';
import { defenseDatabaseName, defenseEnabled } from './defense.js';
import { isIP } from 'node:net';
import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { APP_TIMEZONE } from '@manito/shared';

function secureMongoUri(uri) {
  if (
    !/^mongodb(?:\+srv)?:\/\/[^/?#\s]+(?:\/[^?#\s]*)?(?:\?[^#\s]*)?$/.test(uri)
  )
    return false;
  const options = new URLSearchParams(uri.split('?')[1]);
  return [...options].every(([key, value]) => {
    const option = key.toLowerCase();
    if (['tls', 'ssl'].includes(option)) return value.toLowerCase() === 'true';
    if (
      [
        'tlsinsecure',
        'tlsallowinvalidcertificates',
        'tlsallowinvalidhostnames',
        'tlsdisablecertificaterevocationcheck',
        'tlsdisableocspendpointcheck',
      ].includes(option)
    ) {
      return value.toLowerCase() === 'false';
    }
    return true;
  });
}

const secret = z
  .union([z.literal(''), z.string().regex(/^[A-Za-z0-9_-]{43,128}$/)])
  .default('');

const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: z
      .string()
      .trim()
      .refine((value) => !value || secureMongoUri(value))
      .default(''),
    DEFENSE_MODE: z.enum(['true', 'false']).default('false'),
    MONGODB_DB_NAME: z
      .enum([
        'manito_health',
        'manito_health_registration_dev',
        defenseDatabaseName,
      ])
      .default('manito_health'),
    CLIENT_URL: z
      .url({ protocol: /^https?$/ })
      .refine((value) => new URL(value).origin === value)
      .default('http://localhost:5173'),
    APP_NAME: z.string().trim().min(1).default('Manito Health'),
    APP_TIMEZONE: z.literal(APP_TIMEZONE).default(APP_TIMEZONE),
    SMS_MODE: z.enum(['simulation', 'twilio']).default('simulation'),
    TWILIO_ACCOUNT_SID: z.string().optional(),
    TWILIO_AUTH_TOKEN: z.string().optional(),
    TWILIO_PHONE_NUMBER: z.string().optional(),
    STAFF_MFA_ENABLED: z.enum(['true', 'false']).default('false'),
    STAFF_MFA_ENCRYPTION_KEY: secret,
    STAFF_MFA_KEY_VERSION: z.coerce.number().int().min(1).max(65535).default(1),
    STAFF_MFA_CHALLENGE_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(600)
      .default(300),
    STAFF_MFA_ENROLLMENT_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(600)
      .default(300),
    STAFF_INVITATION_HOURS: z.coerce.number().int().min(1).max(72).default(24),
    STAFF_MFA_ACCOUNT_ATTEMPTS: z.coerce
      .number()
      .int()
      .min(5)
      .max(20)
      .default(8),
    STAFF_RECOVERY_KEY: secret,
    STAFF_INVITATION_KEY: secret,
    GUARDIAN_REVIEW_ENABLED: z.enum(['true', 'false']).default('false'),
    ADMIN_LOCAL_PASSWORD_LOGIN: z.enum(['true', 'false']).default('false'),
    ADMIN_PASSWORD_RESET_ALLOWED: z.enum(['true', 'false']).default('false'),
    STAFF_BOOTSTRAP_ALLOWED: z.enum(['true', 'false']).default('false'),
    AUTH_EMAIL_MODE: z.enum(['disabled', 'simulation']).default('disabled'),
    AUTH_EMAIL_KEY: secret,
    EMAIL_VERIFICATION_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(3600)
      .default(900),
    PASSWORD_RECOVERY_ENABLED: z.enum(['true', 'false']).default('false'),
    RECOVERY_PROOF_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(900)
      .default(600),
    LOGIN_ENABLED: z.enum(['true', 'false']).default('false'),
    REGISTRATION_ENABLED: z.enum(['true', 'false']).default('false'),
    REGISTRATION_LIVE_APPROVED: z.enum(['true', 'false']).default('false'),
    REGISTRATION_CATALOG_PATH: z.string().optional(),
    TRUSTED_PROXY_ADDRESS: z
      .string()
      .refine((value) => Boolean(isIP(value)))
      .optional(),
    NOTIFICATION_MANAGEMENT_ENABLED: z.enum(['true', 'false']).default('false'),
    NOTIFICATION_MANAGEMENT_MAX_DAYS: z
      .string()
      .regex(/^(?:[1-8][0-9]|90|[1-9])$/)
      .default('90'),
    APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: z
      .enum(['true', 'false'])
      .default('false'),
    ...reminderSettings,
    ...reportingSettings,
    NOTIFICATION_SMS_MODE: z.string().optional(),
    NOTIFICATION_LIVE_SMS_ENABLED: z.string().optional(),
    NOTIFICATION_MAX_ATTEMPTS: z.string().optional(),
    NOTIFICATION_RETRY_DELAY_FIRST_SECONDS: z.string().optional(),
    NOTIFICATION_RETRY_DELAY_SECOND_SECONDS: z.string().optional(),
    NOTIFICATION_PROCESSING_LEASE_SECONDS: z.string().optional(),
    NOTIFICATION_PROCESSING_BATCH_SIZE: z.string().optional(),
    NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH: z.string().optional(),
    SESSION_SECRET: secret,
    SESSION_COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_.-]{1,64}$/)
      .default('manito.sid'),
    SESSION_COOKIE_SECURE: z.enum(['true', 'false']).optional(),
    STAFF_ABSOLUTE_SESSION_TIMEOUT_SECONDS: z.coerce
      .number()
      .int()
      .min(901)
      .max(86400)
      .default(28800),
    PATIENT_ABSOLUTE_SESSION_TIMEOUT_SECONDS: z.coerce
      .number()
      .int()
      .min(1801)
      .max(86400)
      .default(43200),
    OTP_PROVIDER: z.enum(['disabled', 'simulation', 'twilio']).optional(),
    OTP_HMAC_SECRET: secret,
    TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
    TWILIO_VERIFY_TOKEN_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(600)
      .max(86400)
      .default(600),
    APPOINTMENT_SLOT_INTERVAL_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(120)
      .default(15),
    APPOINTMENT_AVAILABILITY_MAX_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(31)
      .default(31),
    AUTH_ACCOUNT_RATE_LIMIT: z.coerce.number().int().min(5).max(200).default(8),
    AUTH_IP_RATE_LIMIT: z.coerce.number().int().min(5).max(500).default(45),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV === 'production' && !env.MONGODB_URI) {
      context.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'Required in production',
      });
    }
    const requireSetting = (name) =>
      context.addIssue({
        code: 'custom',
        path: [name],
        message: 'Invalid authentication configuration',
      });
    const defense = defenseEnabled(env);
    if (
      (env.DEFENSE_MODE === 'true' ||
        env.MONGODB_DB_NAME === defenseDatabaseName) &&
      !defense
    )
      requireSetting('DEFENSE_MODE');
    if (
      env.GUARDIAN_REVIEW_ENABLED === 'true' &&
      !staffWorkflowEnvironment(env)
    )
      requireSetting('GUARDIAN_REVIEW_ENABLED');
    const production = env.NODE_ENV === 'production';
    for (const setting of [
      'ADMIN_LOCAL_PASSWORD_LOGIN',
      'ADMIN_PASSWORD_RESET_ALLOWED',
    ]) {
      if (env[setting] === 'true' && !isolatedAdminEnvironment(env))
        requireSetting(setting);
    }
    if (
      env.STAFF_BOOTSTRAP_ALLOWED === 'true' &&
      !staffWorkflowEnvironment(env)
    )
      requireSetting('STAFF_BOOTSTRAP_ALLOWED');
    if (env.STAFF_MFA_ENABLED === 'true') {
      if (!staffWorkflowEnvironment(env)) requireSetting('STAFF_MFA_ENABLED');
      for (const name of [
        'STAFF_MFA_ENCRYPTION_KEY',
        'STAFF_RECOVERY_KEY',
        'STAFF_INVITATION_KEY',
      ]) {
        const key = Buffer.from(env[name], 'base64url');
        if (
          key.length !== 32 ||
          key.toString('base64url') !== env[name] ||
          env[name] === env.SESSION_SECRET ||
          env[name] === env.OTP_HMAC_SECRET
        )
          requireSetting(name);
      }
      if (
        new Set([
          env.STAFF_MFA_ENCRYPTION_KEY,
          env.STAFF_RECOVERY_KEY,
          env.STAFF_INVITATION_KEY,
        ]).size !== 3
      )
        requireSetting('STAFF_INVITATION_KEY');
    }
    if (production) {
      if (env.MONGODB_DB_NAME !== 'manito_health')
        requireSetting('MONGODB_DB_NAME');
      if (!env.SESSION_SECRET) requireSetting('SESSION_SECRET');
      if (!env.CLIENT_URL.startsWith('https://')) requireSetting('CLIENT_URL');
      if (env.SESSION_COOKIE_SECURE === 'false')
        requireSetting('SESSION_COOKIE_SECURE');
      if (env.OTP_PROVIDER === 'simulation') requireSetting('OTP_PROVIDER');
    }
    if (env.NODE_ENV === 'test' && env.MONGODB_URI)
      requireSetting('MONGODB_URI');
    if (
      env.OTP_PROVIDER &&
      env.OTP_PROVIDER !== 'disabled' &&
      !env.OTP_HMAC_SECRET
    )
      requireSetting('OTP_HMAC_SECRET');
    if (
      env.OTP_PROVIDER === 'simulation' &&
      !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(
        env.CLIENT_URL,
      )
    )
      requireSetting('CLIENT_URL');
    if (env.OTP_HMAC_SECRET && env.OTP_HMAC_SECRET === env.SESSION_SECRET)
      requireSetting('OTP_HMAC_SECRET');
    if (env.OTP_PROVIDER === 'twilio') {
      if (!/^AC[a-fA-F0-9]{32}$/.test(env.TWILIO_ACCOUNT_SID ?? ''))
        requireSetting('TWILIO_ACCOUNT_SID');
      if (!env.TWILIO_AUTH_TOKEN?.trim()) requireSetting('TWILIO_AUTH_TOKEN');
      if (!/^VA[a-fA-F0-9]{32}$/.test(env.TWILIO_VERIFY_SERVICE_SID ?? ''))
        requireSetting('TWILIO_VERIFY_SERVICE_SID');
      if (env.NODE_ENV === 'test') requireSetting('OTP_PROVIDER');
    }
    if (
      env.SESSION_COOKIE_NAME.startsWith('__Host-') &&
      !production &&
      env.SESSION_COOKIE_SECURE !== 'true'
    )
      requireSetting('SESSION_COOKIE_NAME');
    if (env.PASSWORD_RECOVERY_ENABLED === 'true') {
      if (
        env.LOGIN_ENABLED !== 'true' ||
        env.OTP_PROVIDER !== 'simulation' ||
        !/^mongodb:\/\/127\.0\.0\.1:\d+\//.test(env.MONGODB_URI) ||
        !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(env.CLIENT_URL)
      )
        requireSetting('PASSWORD_RECOVERY_ENABLED');
    }
    if (env.AUTH_EMAIL_MODE === 'simulation') {
      if (env.PASSWORD_RECOVERY_ENABLED !== 'true')
        requireSetting('AUTH_EMAIL_MODE');
      const key = Buffer.from(env.AUTH_EMAIL_KEY, 'base64url');
      if (
        key.length !== 32 ||
        key.toString('base64url') !== env.AUTH_EMAIL_KEY ||
        [
          env.OTP_HMAC_SECRET,
          env.SESSION_SECRET,
          env.STAFF_RECOVERY_KEY,
          env.STAFF_MFA_ENCRYPTION_KEY,
          env.STAFF_INVITATION_KEY,
        ].includes(env.AUTH_EMAIL_KEY)
      )
        requireSetting('AUTH_EMAIL_KEY');
    }
    if (env.LOGIN_ENABLED === 'true') {
      if (!env.SESSION_SECRET) requireSetting('SESSION_SECRET');
      if (!env.MONGODB_URI) requireSetting('MONGODB_URI');
      if (
        env.MONGODB_DB_NAME === 'manito_health_registration_dev' &&
        env.REGISTRATION_ENABLED !== 'true'
      )
        requireSetting('REGISTRATION_ENABLED');
    }
    if (env.REGISTRATION_ENABLED === 'true') {
      if (!env.SESSION_SECRET) requireSetting('SESSION_SECRET');
      if (!env.MONGODB_URI) requireSetting('MONGODB_URI');
      if (env.OTP_PROVIDER === 'simulation') {
        if (
          env.NODE_ENV !== 'development' ||
          (env.MONGODB_DB_NAME !== 'manito_health_registration_dev' && !defense)
        )
          requireSetting('MONGODB_DB_NAME');
      } else {
        if (
          !production ||
          env.OTP_PROVIDER !== 'twilio' ||
          env.REGISTRATION_LIVE_APPROVED !== 'true'
        )
          requireSetting('REGISTRATION_LIVE_APPROVED');
        if (!env.REGISTRATION_CATALOG_PATH?.trim())
          requireSetting('REGISTRATION_CATALOG_PATH');
        if (env.MONGODB_DB_NAME !== 'manito_health')
          requireSetting('MONGODB_DB_NAME');
      }
    }
    if (
      !validReminderSettings(env) ||
      (env.NOTIFICATION_SCHEDULER_ENABLED === 'true' &&
        process.env.NODE_ENV !== 'test' &&
        !defense)
    )
      requireSetting('NOTIFICATION_SCHEDULER_ENABLED');
    if (
      !validReportingSettings(env) ||
      (env.REPORTING_ENABLED === 'true' &&
        process.env.NODE_ENV !== 'test' &&
        !defense)
    )
      requireSetting('REPORTING_ENABLED');
    if (env.SMS_MODE === 'twilio') {
      context.addIssue({
        code: 'custom',
        path: ['SMS_MODE'],
        message: 'Live provider is unavailable in Phase 1',
      });
    }
  });

export function parseEnv(input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map(({ path }) => path.join('.'))),
    ];
    throw new Error(`Invalid environment settings: ${fields.join(', ')}`);
  }
  return result.data;
}

export function loadEnv() {
  config({
    path: fileURLToPath(
      new URL(
        process.env.MANITO_CONFIG_PROFILE === 'defense'
          ? '../../.env.defense'
          : '../../.env',
        import.meta.url,
      ),
    ),
    quiet: true,
  });
  const env = parseEnv(process.env);
  if (process.env.MANITO_CONFIG_PROFILE === 'defense' && !defenseEnabled(env))
    throw new Error('Invalid environment settings: DEFENSE_MODE');
  return env;
}
