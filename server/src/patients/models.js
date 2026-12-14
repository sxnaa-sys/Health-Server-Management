import mongoose from 'mongoose';
import { reason, reference, schemaOptions, textField } from './fields.js';
import { birthDate } from '../auth/validation.js';

const { Schema } = mongoose;
const model = (name, collection, fields, indexes = [], validate) => {
  const schema = new Schema(fields, {
    ...schemaOptions,
    optimisticConcurrency: true,
  });
  for (const [key, options] of indexes) schema.index(key, options);
  if (validate) schema.pre('validate', validate);
  return mongoose.model(name, schema, collection);
};
const embedded = (fields) =>
  new Schema(fields, { _id: false, strict: 'throw' });
const choice = (values, required = true) => ({
  type: String,
  enum: values,
  required,
});
const dateOnly = {
  type: String,
  validate: (value) =>
    birthDate.safeParse(value).success && value > '0000-12-31',
};
const patient = reference('PatientProfile');
const actor = reference('User');
const clinician = reference('DoctorProfile');
const review = {
  requestedBy: actor,
  reviewedBy: reference('User', false),
  reviewedAt: Date,
  reviewReason: choice(reason.options, false),
};
export const DuplicateReview = model(
  'DuplicateReview',
  'patient_duplicate_reviews',
  {
    patientProfileId: patient,
    candidateProfileId: patient,
    status: choice([
      'FURTHER_REVIEW_REQUIRED',
      'EXISTING_PATIENT_CONFIRMED',
      'DISTINCT_PATIENT_CONFIRMED',
    ]),
    ...review,
  },
  [[{ patientProfileId: 1, candidateProfileId: 1 }, { unique: true }]],
);
export const careScopes = [
  'READ_CLINICAL',
  'WRITE_CLINICAL',
  'RELEASE_SUMMARY',
];
export const CareGrant = model(
  'CareGrant',
  'patient_care_grants',
  {
    patientProfileId: patient,
    doctorId: clinician,
    source: choice(['EXPLICIT', 'WALK_IN', 'APPOINTMENT']),
    scopes: {
      type: [String],
      enum: careScopes,
      validate: (value) =>
        value.length > 0 && new Set(value).size === value.length,
    },
    grantedBy: actor,
    effectiveAt: { type: Date, required: true },
    expiresAt: {
      type: Date,
      validate(value) {
        return value > this.effectiveAt;
      },
    },
    grantReason: choice(reason.options),
    revokedBy: reference('User', false),
    revokedAt: Date,
    revokedReason: choice(reason.options, false),
  },
  [[{ patientProfileId: 1, doctorId: 1, revokedAt: 1, effectiveAt: -1 }]],
);
export const clinicalSource = [
  'CLINICIAN',
  'PATIENT_REPORTED',
  'GUARDIAN_REPORTED',
  'PAPER_TRANSCRIPTION',
];
const source = choice(clinicalSource);
const provenance = embedded({
  originalDate: dateOnly,
  originalAuthor: textField(160),
  encodedAt: { type: Date, required: true },
  encodedBy: clinician,
  paperReference: textField(100),
  transcriptionStatus: choice(['TRANSCRIBED', 'SOURCE_REVIEWED']),
  notes: textField(1500),
});
const history = {
  clinicalDate: dateOnly,
  notes: textField(3000),
};
const allergy = embedded({
  ...history,
  lifecycle: {
    ...choice(['ACTIVE', 'INACTIVE', 'ENTERED_IN_ERROR']),
    default: 'ACTIVE',
  },
  assessment: choice(['DOCUMENTED', 'NO_KNOWN_ALLERGIES', 'UNKNOWN']),
  substance: {
    ...textField(160),
    required() {
      return this.assessment === 'DOCUMENTED';
    },
  },
  reaction: textField(500),
  severity: choice(['MILD', 'MODERATE', 'SEVERE', 'UNKNOWN'], false),
});
const condition = embedded({
  ...history,
  name: textField(160, true),
  status: choice(['CURRENT', 'HISTORICAL', 'UNCERTAIN']),
});
const medication = embedded({
  ...history,
  name: textField(160, true),
  dosage: textField(100),
  frequency: textField(100),
  route: textField(100),
  startDate: dateOnly,
  endDate: {
    ...dateOnly,
    validate(value) {
      return (
        dateOnly.validate(value) && (!this.startDate || value >= this.startDate)
      );
    },
  },
  status: choice(['CURRENT', 'HISTORICAL', 'UNKNOWN']),
});
const encounter = embedded({
  encounteredAt: Date,
  appointmentId: reference('Appointment', false),
  encounterSource: choice(['APPOINTMENT', 'WALK_IN', 'HISTORICAL_PAPER']),
  concern: textField(3000),
  history: textField(3000),
  observations: textField(3000),
  assessment: textField(3000),
  followUp: textField(3000),
  followUpDate: dateOnly,
  referrals: textField(3000),
  vitalRefs: {
    type: [
      embedded({
        recordId: reference('ClinicalRecord'),
        version: {
          type: Number,
          required: true,
          min: 0,
          validate: Number.isSafeInteger,
        },
      }),
    ],
    default: undefined,
    validate: (values) =>
      values.length <= 8 &&
      new Set(values.map(({ recordId }) => String(recordId))).size ===
        values.length,
  },
  notes: textField(5000),
});
const number = (min, max = Infinity, required = false) => ({
  type: Number,
  required,
  min,
  max,
  set: (value) => (typeof value === 'number' ? value : NaN),
  validate: Number.isFinite,
});
export const vitalUnits = Object.freeze({
  bloodPressure: 'mmHg',
  temperature: '°C',
  pulse: 'beats/min',
  respiration: 'breaths/min',
  oxygenSaturation: '%',
  height: 'cm',
  weight: 'kg',
});
const vitals = embedded({
  measuredAt: { type: Date, required: true },
  encounterId: reference('ClinicalRecord', false),
  bloodPressure: embedded({
    systolic: number(0, Infinity, true),
    diastolic: number(0, Infinity, true),
  }),
  temperature: number(-Infinity),
  pulse: number(0),
  respiration: number(0),
  oxygenSaturation: number(0, 100),
  height: number(0),
  weight: number(0),
  notes: textField(3000),
});
export const recordKinds = [
  'ALLERGY',
  'CONDITION',
  'MEDICATION',
  'ENCOUNTER',
  'VITALS',
];
const payload = embedded({ allergy, condition, medication, encounter, vitals });
function validatePayload() {
  const key = this.kind?.toLowerCase();
  const data = this.payload?.[key];
  if (
    !data ||
    Object.keys(this.payload.toObject()).some((field) => field !== key)
  )
    this.invalidate(
      'payload',
      'One payload matching the clinical record type is required',
    );
  if (
    this.kind === 'ALLERGY' &&
    data?.assessment !== 'DOCUMENTED' &&
    (data?.substance || data?.reaction || data?.severity)
  )
    this.invalidate('payload', 'Allergy details require a documented allergy');
  if (
    this.kind === 'ENCOUNTER' &&
    data &&
    ((this.status !== 'DRAFT' &&
      this.status !== 'ABANDONED' &&
      data.encounterSource !== 'HISTORICAL_PAPER' &&
      !data.encounteredAt) ||
      (data.encounterSource === 'APPOINTMENT') !==
        Boolean(data.appointmentId) ||
      (data.encounterSource === 'HISTORICAL_PAPER') !==
        (this.source === 'PAPER_TRANSCRIPTION'))
  )
    this.invalidate('payload', 'Encounter source and provenance must agree');
  if ((this.source === 'PAPER_TRANSCRIPTION') !== Boolean(this.paper))
    this.invalidate(
      'paper',
      'Paper transcription requires separate source attribution',
    );
  if (
    this.kind === 'VITALS' &&
    data &&
    !Object.keys(vitalUnits).some((field) => data[field] != null)
  )
    this.invalidate('payload', 'At least one measurement is required');
}
const clinicalFields = {
  patientProfileId: patient,
  doctorId: clinician,
  kind: choice(recordKinds),
  source,
  payload: { type: payload, required: true },
  paper: provenance,
};
export const encounterAppointmentIndex = {
  key: { 'payload.encounter.appointmentId': 1 },
  unique: true,
  partialFilterExpression: {
    kind: 'ENCOUNTER',
    'payload.encounter.appointmentId': { $type: 'objectId' },
  },
};
export const ClinicalRecord = model(
  'ClinicalRecord',
  'patient_clinical_records',
  {
    ...clinicalFields,
    entryKey: { type: String, immutable: true },
    status: choice(['DRAFT', 'FINALIZED', 'ABANDONED']),
    abandonedAt: Date,
    abandonedReason: textField(500),
    finalizedAt: Date,
    finalizedBy: reference('DoctorProfile', false),
    currentRevision: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
    },
  },
  [
    [{ patientProfileId: 1, kind: 1, createdAt: -1 }],
    [
      { patientProfileId: 1, doctorId: 1, entryKey: 1 },
      {
        unique: true,
        partialFilterExpression: { entryKey: { $type: 'string' } },
      },
    ],
    [{ doctorId: 1, 'payload.encounter.encounteredAt': -1 }],
    [{ patientProfileId: 1, 'payload.encounter.encounteredAt': -1 }],
  ],
  function () {
    validatePayload.call(this);
    if (this.status === 'ABANDONED' && this.kind !== 'ENCOUNTER')
      this.invalidate('status', 'Only consultations can be abandoned');
  },
);
export const ClinicalAmendment = model(
  'ClinicalAmendment',
  'patient_clinical_amendments',
  {
    ...clinicalFields,
    recordId: reference('ClinicalRecord'),
    version: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    reason: textField(500, true),
  },
  [[{ recordId: 1, version: 1 }, { unique: true }]],
  validatePayload,
);

export const PatientSummary = model(
  'PatientSummary',
  'patient_clinical_summaries',
  {
    patientProfileId: patient,
    encounterId: reference('ClinicalRecord'),
    doctorId: clinician,
    sourceVersion: {
      type: Number,
      min: 0,
      required: true,
      validate: Number.isSafeInteger,
    },
    previousSummaryId: reference('PatientSummary', false),
    title: textField(160),
    summary: textField(5000, true),
    history: embedded({
      allergies: textField(1500),
      conditions: textField(1500),
      medications: textField(1500),
    }),
    followUpDate: dateOnly,
    vitalRefs: {
      type: [
        embedded({
          recordId: reference('ClinicalRecord'),
          version: {
            type: Number,
            required: true,
            min: 0,
            validate: Number.isSafeInteger,
          },
        }),
      ],
      default: undefined,
    },
    releasedVitals: {
      type: [
        embedded({
          recordId: reference('ClinicalRecord'),
          version: Number,
          measuredAt: Date,
          bloodPressure: embedded({ systolic: Number, diastolic: Number }),
          temperature: Number,
          pulse: Number,
          respiration: Number,
          oxygenSaturation: Number,
          height: Number,
          weight: Number,
        }),
      ],
      default: undefined,
    },
    audience: {
      type: String,
      enum: ['PATIENT', 'PATIENT_AND_GUARDIAN'],
      default: 'PATIENT',
    },
    releasedBy: reference('DoctorProfile', false),
    releaseVersion: Number,
    encounterDate: Date,
    doctorName: textField(150),
    followUp: textField(2000),
    status: choice(['DRAFT', 'RELEASED', 'WITHDRAWN']),
    releasedAt: Date,
    withdrawnAt: Date,
    withdrawnBy: reference('DoctorProfile', false),
    withdrawReason: choice(reason.options, false),
  },
  [
    [{ patientProfileId: 1, status: 1, releasedAt: -1 }],
    [
      { encounterId: 1, doctorId: 1, sourceVersion: 1 },
      { unique: true, partialFilterExpression: { status: 'DRAFT' } },
    ],
    [
      { encounterId: 1 },
      { unique: true, partialFilterExpression: { status: 'RELEASED' } },
    ],
  ],
);
export const correctionCategories = [
  'PERSONAL',
  'CONTACT',
  'ADDRESS',
  'SUMMARY',
  'HISTORY',
  'VITALS',
];
export const correctionStates = [
  'PENDING',
  'UNDER_REVIEW',
  'RESOLVED',
  'REJECTED',
  'WITHDRAWN',
];
export const PatientCorrection = model(
  'PatientCorrection',
  'patient_correction_requests',
  {
    patientProfileId: patient,
    requesterId: actor,
    summaryId: reference('PatientSummary', false),
    category: choice(correctionCategories),
    status: choice(correctionStates),
    description: textField(2000, true),
    clarification: textField(1000),
    submissionId: textField(36, true),
    reviewedBy: reference('User', false),
    reviewedAt: Date,
    reviewReason: choice(reason.options, false),
  },
  [
    [{ requesterId: 1, submissionId: 1 }, { unique: true }],
    [{ patientProfileId: 1, requesterId: 1, createdAt: -1 }],
    [{ category: 1, status: 1, createdAt: -1 }],
  ],
);
export const patientRecordModels = [
  DuplicateReview,
  CareGrant,
  ClinicalRecord,
  ClinicalAmendment,
  PatientSummary,
  PatientCorrection,
];
