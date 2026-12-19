import {
  appointmentReferencePattern,
  endReasons as notificationReasons,
  languages as notificationLanguages,
  templates as notificationTemplates,
  notificationReferencePattern,
  states as notificationStates,
  types as notificationTypes,
} from '../notifications/rules.js';
import {
  operationalStates,
  verificationStates,
} from '../catalog/validation.js';
import {
  reason,
  appointmentFence,
  matchFields,
  onlineRegistrationSources,
  patientIdPattern,
  registrationSources,
  validBirth,
} from '../patients/fields.js';
import { guardianScopes } from './guardian/permissions.js';
import mongoose from 'mongoose';
import { ROLES } from '@manito/shared';
import {
  accountRole,
  adminUsername,
  birthDate,
  email,
  mobile,
} from './validation.js';
import {
  auditEvents,
  purposes,
  roles,
  scheduleExceptionReasons,
  statuses,
} from './policy.js';

const { Schema } = mongoose;
const ref = (model, required = false) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required,
  default: undefined,
});
const text = (max, required = false) => ({
  type: String,
  trim: true,
  maxlength: max,
  required,
});
const dateOnly = {
  type: String,
  required: true,
  validate: (value) => birthDate.safeParse(value).success,
};
const mobileField = {
  type: String,
  set: (value) => mobile.safeParse(value).data ?? value,
  validate: (value) => mobile.safeParse(value).success,
};
const emailField = {
  type: String,
  set: (value) => email.safeParse(value).data ?? value,
  validate: (value) => email.safeParse(value).success,
};
const timestamps = {
  timestamps: true,
  strict: 'throw',
  autoCreate: false,
  autoIndex: false,
};
const privateAccountFields = [
  'mobileVerificationProvider',
  'languagePreference',
  'applicationLanguage',
  'registrationAcknowledgments',
  'guardianEligibilityVerifiedAt',
  'passwordHash',
  'securityVersion',
  'mfaEnabled',
  'passwordChangedAt',
  'staffMfaSecret',
  'adminLocalOnly',
  'staffSetupProvenance',
  'staffMfaCounter',
  'staffChallengeNonce',
  'staffPendingMfa',
  'staffRecoveryDigests',
  'suspendedBy',
  'suspensionReason',
  'emailNormalized',
  'emailVerificationProvider',
];

function redact(_doc, output) {
  for (const key of privateAccountFields) delete output[key];
  return output;
}

const encryptedMfa = new Schema(
  { version: Number, nonce: String, ciphertext: String, tag: String },
  { _id: false, strict: 'throw' },
);
const pendingMfa = new Schema(
  { enrollmentId: String, encryptedSecret: encryptedMfa, expiresAt: Date },
  { _id: false, strict: 'throw' },
);

const user = new Schema(
  {
    appointmentFence,
    role: { type: String, enum: roles, required: true, immutable: true },
    status: { type: String, enum: statuses, required: true },
    applicationLanguage: {
      type: String,
      enum: notificationLanguages,
      select: false,
    },
    languagePreference: {
      type: String,
      enum: notificationLanguages,
      select: false,
    },
    username: {
      type: String,
      immutable: true,
      set: (value) => (typeof value === 'string' ? value.toLowerCase() : value),
      validate(value) {
        return (
          [ROLES.ADMIN, ROLES.DOCTOR].includes(this.role) &&
          adminUsername.safeParse(value).success
        );
      },
    },
    adminLocalOnly: {
      type: Boolean,
      immutable: true,
      default: false,
      select: false,
    },
    firstName: {
      ...text(100),
      required() {
        return this.role !== ROLES.ADMIN;
      },
    },
    middleName: text(100),
    lastName: {
      ...text(100),
      required() {
        return this.role !== ROLES.ADMIN;
      },
    },
    suffix: text(24),
    mobileNumber: {
      ...mobileField,
      required() {
        return this.role === ROLES.PATIENT;
      },
    },
    mobileVerifiedAt: Date,
    guardianEligibilityVerifiedAt: { type: Date, select: false },
    mobileVerificationProvider: {
      type: String,
      enum: ['simulation', 'twilio'],
      select: false,
    },
    registrationAcknowledgments: {
      type: new Schema(
        {
          privacy: String,
          terms: String,
          acknowledgedAt: Date,
          authorityAt: Date,
        },
        { _id: false, strict: 'throw' },
      ),
      select: false,
    },
    email: text(254),
    emailNormalized: { ...emailField, select: false },
    emailVerifiedAt: Date,
    emailVerificationProvider: {
      type: String,
      enum: ['simulation'],
      select: false,
    },
    passwordHash: {
      type: String,
      match: /^\$argon2id\$v=19\$/,
      required: true,
      select: false,
    },
    passwordChangedAt: { type: Date, select: false },
    securityVersion: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
      select: false,
    },
    mfaEnabled: { type: Boolean, default: false, select: false },
    staffSetupProvenance: { type: String, enum: ['simulation'], select: false },
    staffMfaSecret: { type: encryptedMfa, select: false },
    staffChallengeNonce: { type: String, select: false },
    staffMfaCounter: { type: Number, select: false },
    staffPendingMfa: { type: pendingMfa, select: false },
    staffRecoveryDigests: { type: [String], default: undefined, select: false },
    lastLoginAt: Date,
    activatedAt: Date,
    suspendedAt: Date,
    suspendedBy: { ...ref('User'), select: false },
    suspensionReason: { ...text(100), select: false },
  },
  {
    ...timestamps,
    toJSON: { transform: redact },
    toObject: { transform: redact },
  },
);
user.pre('validate', function normalizeAccountEmail() {
  // Existing documents may have fetched neither the private identifier nor a changed email.
  if (!this.isNew && !this.isModified('email')) return;
  if (!this.email) {
    this.email = undefined;
    this.emailNormalized = undefined;
    return;
  }
  const normalized = email.safeParse(this.email);
  if (!normalized.success) {
    this.invalidate('email', 'Invalid email');
    return;
  }
  this.emailNormalized = normalized.data;
});
user.pre('validate', function ensureActivationEvidence() {
  if (this.status !== 'ACTIVE' || (!this.isNew && !this.isModified('status')))
    return;
  if (this.role === ROLES.PATIENT && !this.mobileVerifiedAt)
    this.invalidate('status', 'Mobile verification is required');
  if (
    this.role !== ROLES.PATIENT &&
    !this.mfaEnabled &&
    !(this.role === ROLES.ADMIN && this.adminLocalOnly && this.username)
  )
    this.invalidate('status', 'Staff MFA enrollment is required');
});
user.index(
  { username: 1 },
  {
    unique: true,
    partialFilterExpression: { username: { $type: 'string' } },
  },
);
user.index(
  { mobileNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { mobileNumber: { $type: 'string' } },
  },
);
user.index(
  { emailNormalized: 1 },
  {
    unique: true,
    partialFilterExpression: { emailNormalized: { $type: 'string' } },
  },
);

const address = new Schema(
  {
    // Historical addresses remain readable as recorded; new writes are code-validated at the service boundary.
    region: text(100),
    province: text(100),
    municipality: text(100),
    barangay: text(100),
    details: text(180),
  },
  { _id: false, strict: 'throw' },
);
const patient = new Schema(
  {
    appointmentFence,
    accountId: ref('User'),
    patientId: { type: String, immutable: true, match: patientIdPattern },
    registrationSource: {
      type: String,
      enum: registrationSources,
      immutable: true,
    },
    createdBy: { ...ref('User'), immutable: true },
    status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
    recordVersion: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
    archivedAt: Date,
    archivedBy: ref('User'),
    sex: { type: String, enum: ['FEMALE', 'MALE', 'UNKNOWN'] },
    mobileNumber: mobileField,
    email: emailField,
    matchFirst: { type: String, select: false },
    matchLast: { type: String, select: false },
    matchMiddle: { type: String, select: false },
    matchFull: { type: String, select: false },
    matchShort: { type: String, select: false },

    firstName: text(100, true),
    middleName: text(100),
    lastName: text(100, true),
    suffix: text(24),
    dateOfBirth: { ...dateOnly, validate: (value) => validBirth(value) },
    address,
  },
  timestamps,
);
patient.index(
  { accountId: 1 },
  {
    unique: true,
    partialFilterExpression: { accountId: { $type: 'objectId' } },
  },
);

patient.pre('validate', function () {
  if (
    this.isNew &&
    this.registrationSource &&
    !onlineRegistrationSources.includes(this.registrationSource)
  )
    this.invalidate(
      'registrationSource',
      'Legacy registration sources cannot be used for new profiles',
    );
  this.set(matchFields(this));
});
patient.index(
  { patientId: 1 },
  { unique: true, partialFilterExpression: { patientId: { $type: 'string' } } },
);
patient.index({ dateOfBirth: 1, matchLast: 1, matchFirst: 1 });
for (const field of [
  'matchFirst',
  'matchMiddle',
  'matchLast',
  'matchFull',
  'matchShort',
])
  patient.index({ [field]: 1 });
patient.index({ status: 1, createdAt: -1 });

const doctor = new Schema(
  {
    appointmentFence,
    accountId: { ...ref('User', true), immutable: true },
    doctorId: { type: String, immutable: true, match: /^MH-D-\d{6,}$/ },
    displayName: text(120, true),
    professionalTitle: text(120),
    primarySpecialtyId: ref('Specialty'),
    additionalSpecialtyIds: {
      type: [Schema.Types.ObjectId],
      ref: 'Specialty',
      default: undefined,
    },
    licenseNumber: { ...text(100), select: false },
    verificationStatus: { type: String, enum: verificationStates },
    verifiedBy: ref('User'),
    verifiedAt: Date,
    verificationNotes: { ...text(1000), select: false },
    biography: text(2000),
    operationalStatus: { type: String, enum: operationalStates },
    publicationSpecialtyVersions: {
      type: [
        new Schema(
          {
            specialtyId: ref('Specialty', true),
            version: { type: Number, required: true, min: 0 },
          },
          { _id: false, versionKey: false, strict: 'throw' },
        ),
      ],
      default: undefined,
    },
    scheduleRevision: { type: Number, min: 0, validate: Number.isSafeInteger },
    scheduleReviewRequired: Boolean,
    availabilityRequestRevision: Number,
    directoryRef: String,
    published: Boolean,
    archivedAt: Date,
    archivedBy: ref('User'),
    archiveReason: { type: String, enum: reason.options },
  },
  timestamps,
);
doctor.index({ accountId: 1 }, { unique: true });
doctor.index(
  { doctorId: 1 },
  { unique: true, partialFilterExpression: { doctorId: { $type: 'string' } } },
);

const guardian = new Schema(
  {
    appointmentFence,
    guardianAccountId: ref('User', true),
    dependentPatientProfileId: ref('PatientProfile', true),
    identityReviewRequired: { type: Boolean, default: undefined },
    intakeReceipt: { type: Boolean, default: undefined },
    submittedChild: {
      type: new Schema(
        { firstName: text(100), lastName: text(100), dateOfBirth: text(10) },
        { _id: false },
      ),
      default: undefined,
    },
    relationshipType: {
      type: String,
      enum: ['mother', 'father', 'legalGuardian', 'other'],
      required: true,
    },
    status: {
      type: String,
      enum: [
        'PENDING_REVIEW',
        'IDENTITY_REVIEW',
        'APPROVED',
        'REJECTED',
        'REVOKED',
      ],
      default: 'PENDING_REVIEW',
      required: true,
    },
    requestedScopes: {
      type: [{ type: String, enum: guardianScopes }],
      default: ['ADMINISTRATIVE_PROFILE'],
    },
    approvedScopes: {
      type: [{ type: String, enum: guardianScopes }],
      default: undefined,
    },
    expiresAt: Date,
    reviewMode: { type: String, enum: ['simulation'] },
    submissionId: String,
    requestedAt: { type: Date, default: Date.now },
    reviewedAt: Date,
    reviewedBy: ref('User'),
    reviewReason: text(100),
    revokedAt: Date,
    revokedBy: ref('User'),
    revocationReason: text(100),
  },
  timestamps,
);
guardian.index(
  { guardianAccountId: 1, dependentPatientProfileId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['PENDING_REVIEW', 'APPROVED'] },
    },
  },
);

guardian.index({ status: 1, requestedAt: -1 });
guardian.index(
  { guardianAccountId: 1, submissionId: 1 },
  {
    unique: true,
    partialFilterExpression: { submissionId: { $type: 'string' } },
  },
);

const challenge = new Schema(
  {
    _id: String,
    binding: { type: String, required: true, select: false },
    purgeAt: { type: Date, required: true },
    challengeId: { type: String, required: true },
    purpose: { type: String, enum: purposes, required: true },
    provider: { type: String, enum: ['simulation', 'twilio'], required: true },
    providerReference: { type: String, select: false },
    codeDigest: { type: String, select: false },
    status: {
      type: String,
      enum: ['STARTING', 'PENDING', 'CONSUMED', 'FAILED'],
      required: true,
    },
    attemptCount: { type: Number, min: 0, default: 0 },
    resendAvailableAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: Date,
  },
  timestamps,
);
challenge.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

const counter = new Schema(
  {
    _id: String,
    count: Number,
    resetAt: Date,
    blockedUntil: Date,
  },
  { ...timestamps, timestamps: false },
);
counter.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const auditReasons = Object.freeze([
  'INVALID_CREDENTIALS',
  'EXPIRED',
  'REVOKED',
  'STATUS',
  'ACCESS_REVIEW',
  'EMPLOYMENT_CHANGE',
  'SECURITY_REVIEW',
  'ROLE',
  'RESOURCE_SCOPE',
  'MFA',
  'ATTEMPT_LIMIT',
  'PROVIDER_UNAVAILABLE',
  'INVALID_CODE',
  'SECURITY_VERSION',
]);
const auditSubdocument = { _id: false, versionKey: false, strict: 'throw' };
const auditedPlacement = new Schema(
  { doctorId: ref('DoctorProfile'), start: Date, end: Date },
  auditSubdocument,
);
const appointmentChange = new Schema(
  {
    from: String,
    to: String,
    version: Number,
    reason: String,
    previous: auditedPlacement,
    current: auditedPlacement,
    actorKind: {
      type: String,
      enum: ['ADMIN', 'DOCTOR', 'PATIENT', 'GUARDIAN'],
    },
    reviewResolved: Boolean,
    intervalChanged: Boolean,
    notificationCaptured: Boolean,
    resolutionReason: String,
    alternativeReason: String,
    publicReason: String,
    consultationId: ref('ClinicalRecord'),
  },
  auditSubdocument,
);
const audit = new Schema(
  {
    eventType: { type: String, enum: auditEvents, required: true },
    actorAccountId: ref('User'),
    targetReference: Schema.Types.ObjectId,
    scheduleRecordId: Schema.Types.ObjectId,
    appointmentChange,
    notificationChange: new Schema(
      {
        reference: {
          type: String,
          required: true,
          match: notificationReferencePattern,
        },
        appointmentReference: {
          type: String,
          required: true,
          match: appointmentReferencePattern,
        },
        sourceEventId: {
          ...ref('AuditLog'),
          required() {
            return this.type !== 'APPOINTMENT_REMINDER';
          },
        },
        reminderScheduleId: {
          type: String,
          match: /^[a-f0-9-]{36}$/,
          required() {
            return this.type === 'APPOINTMENT_REMINDER';
          },
        },
        type: { type: String, enum: notificationTypes, required: true },
        from: { type: String, enum: notificationStates },
        to: { type: String, enum: notificationStates, required: true },
        version: {
          type: Number,
          min: 0,
          required: true,
          validate: Number.isSafeInteger,
        },
        template: { type: String, enum: Object.values(notificationTemplates) },
        attempt: { type: Number, min: 1, validate: Number.isSafeInteger },
        nextAttemptAt: Date,
        reason: { type: String, enum: notificationReasons },
      },
      auditSubdocument,
    ),
    reportingAccess: new Schema(
      {
        operation: {
          type: String,
          enum: [
            'METRICS',
            'AGGREGATE',
            'PATIENT_REPORT',
            'APPOINTMENT_REPORT',
            'DOCTOR_REPORT',
            'REPORT_EXPORT',
          ],
          required: true,
        },
        metrics: {
          type: [
            new Schema(
              {
                metric: {
                  type: String,
                  match: /^[a-z_]{1,64}$/,
                  required: true,
                },
                definitionVersion: {
                  type: Number,
                  enum: [1, 2, 3],
                  required: true,
                },
              },
              auditSubdocument,
            ),
          ],
          validate: (values) => values.length <= 10,
        },
        startDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
        endDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
        granularity: { type: String, enum: ['day', 'week', 'month'] },
        format: { type: String, enum: ['csv', 'pdf', 'print'] },
        locale: { type: String, enum: ['en', 'fil'] },
        failure: { type: String, match: /^REPORTING_[A-Z_]+$/ },
      },
      auditSubdocument,
    ),
    notificationPreference: new Schema(
      {
        decision: { type: String, enum: ['GRANTED', 'WITHDRAWN'] },
        disclosureVersion: { type: String, enum: ['APPOINTMENT_SMS_V1'] },
        permissionId: ref('NotificationPermission'),
        contactBinding: {
          type: String,
          match: /^[a-f0-9]{64}$/,
          select: false,
        },
        language: { type: String, enum: ['en', 'fil', 'DEFAULT'] },
        languageScope: { type: String, enum: ['APPLICATION', 'NOTIFICATION'] },
      },
      auditSubdocument,
    ),
    notificationOperation: new Schema(
      {
        action: { type: String, enum: ['PREVIEW', 'RECOVER'], required: true },
        reason: {
          type: String,
          enum: ['INTERRUPTED_PROCESSING', 'AUTHORIZED_REVIEW', 'DUE_WORK'],
        },
        from: { type: String, enum: notificationStates, required: true },
        to: { type: String, enum: notificationStates },
        code: { type: String, match: /^NOTIFICATION_[A-Z_]+$/ },
      },
      auditSubdocument,
    ),
    notificationReminder: new Schema(
      {
        id: { type: String, required: true },
        status: {
          type: String,
          required: true,
          enum: [
            'SCHEDULED',
            'BLOCKED',
            'MATERIALIZED',
            'SUPPRESSED',
            'EXPIRED',
            'CANCELLED',
          ],
        },
        reason: {
          type: String,
          enum: [...notificationReasons, 'REMINDER_REVIEW_REQUIRED'],
        },
      },
      auditSubdocument,
    ),
    notificationEventOutcome: {
      type: String,
      enum: [
        'CAPTURED',
        'MATERIALIZED',
        'MATERIALIZATION_FAILED',
        ...notificationReasons,
      ],
    },
    appointmentCommandKey: { type: String, select: false },
    appointmentCommandDigest: { type: String, select: false },
    actionReason: {
      type: String,
      enum: [...new Set([...reason.options, ...scheduleExceptionReasons])],
    },
    resourceType: {
      type: String,
      enum: [
        'PATIENT_PROFILE',
        'DUPLICATE_REVIEW',
        'ACCOUNT_LINK',
        'CARE_GRANT',
        'CLINICAL_RECORD',
        'SUMMARY',
        'CORRECTION_REQUEST',
        'DOCTOR_PROFILE',
        'SPECIALTY',
        'SERVICE_CATEGORY',
        'HEALTHCARE_SERVICE',
        'DOCTOR_SERVICE',
        'DOCTOR_SCHEDULE',
        'AVAILABILITY_REQUEST',
        'APPOINTMENT',
        'NOTIFICATION',
        'REPORTING',
        'NOTIFICATION_PREFERENCE',
        'APPOINTMENT_NOTIFICATION_EVENT',
        'APPOINTMENT_REMINDER',
      ],
    },
    outcome: {
      type: String,
      enum: ['SUCCESS', 'FAILURE', 'DENIED'],
      required: true,
    },
    reasonCode: { type: String, enum: auditReasons },
    requestId: { type: String, required: true, match: /^[0-9a-f-]{36}$/i },
    occurredAt: { type: Date, required: true },
    metadata: new Schema(
      {
        role: { type: String, enum: accountRole.options },
        system: Boolean,
        purpose: { type: String, enum: purposes },
      },
      { _id: false, versionKey: false, strict: 'throw' },
    ),
  },
  { ...timestamps, timestamps: false },
);
audit.index({ occurredAt: -1 });
audit.index({ actorAccountId: 1, occurredAt: -1 });
audit.index({ targetReference: 1, occurredAt: -1 });

export const User = mongoose.model('User', user, 'users');
export const PatientProfile = mongoose.model(
  'PatientProfile',
  patient,
  'patients',
);
export const DoctorProfile = mongoose.model('DoctorProfile', doctor, 'doctors');
export const GuardianRelationship = mongoose.model(
  'GuardianRelationship',
  guardian,
  'guardian_relationships',
);
export const VerificationChallenge = mongoose.model(
  'VerificationChallenge',
  challenge,
  'verification_challenges',
);
export const AuthRateCounter = mongoose.model(
  'AuthRateCounter',
  counter,
  'auth_rate_counters',
);
export const AuditLog = mongoose.model('AuditLog', audit, 'audit_logs');
export const authModels = [
  User,
  PatientProfile,
  DoctorProfile,
  GuardianRelationship,
  VerificationChallenge,
  AuthRateCounter,
  AuditLog,
];
