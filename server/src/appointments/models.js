import { appointmentFence } from '../patients/fields.js';
import mongoose from 'mongoose';
import { reference, schemaOptions, textField } from '../patients/fields.js';
import { duration } from '../catalog/validation.js';
import {
  actions,
  plain,
  publicDecisionReasons,
  reserved,
  rescheduleReason,
  reviewReasons,
  reviewSources,
  states,
  timezone,
  validStoredInterval,
} from './rules.js';

const { Schema } = mongoose;
const embedded = { _id: false, versionKey: false, strict: 'throw' };
const range = new Schema(
  {
    date: { type: String, required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
  },
  embedded,
);
const version = {
  type: Number,
  min: 0,
  validate: Number.isSafeInteger,
  required: true,
};
const snapshot = new Schema(
  {
    code: textField(40, true),
    name: textField(120, true),
    preparation: textField(2000),
    duration: {
      type: Number,
      required: true,
      validate: (value) => duration.safeParse(value).success,
    },
    version,
  },
  embedded,
);
const baseline = new Schema(
  {
    doctor: version,
    account: version,
    primarySpecialty: version,
    service: version,
    category: version,
    assignment: version,
    schedule: version,
    assignmentId: reference('DoctorService'),
  },
  embedded,
);
const review = new Schema(
  {
    reason: {
      type: String,
      required: true,
      enum: reviewReasons,
    },
    sources: { type: [{ type: String, enum: reviewSources }], required: true },
    observed: baseline,
    detectedAt: { type: Date, required: true },
    detectedBy: reference('User'),
  },
  embedded,
);
const bounded = (length) => ({
  ...textField(length),
  validate: (value) => plain(length).safeParse(value).success,
});
const decision = new Schema(
  {
    action: { type: String, enum: Object.keys(actions), required: true },
    actor: reference('User'),
    relationship: {
      type: String,
      required: true,
      enum: ['ADMIN', 'DOCTOR', 'PATIENT', 'GUARDIAN'],
    },
    at: { type: Date, required: true },
    reason: bounded(500),
  },
  embedded,
);
const immutableRef = (model, required = true) => ({
  ...reference(model, required),
  immutable: true,
});
const schema = new Schema(
  {
    appointmentId: {
      type: String,
      required: true,
      immutable: true,
      match: /^MH-A-\d{6,}$/,
    },
    patientId: immutableRef('PatientProfile'),
    requesterId: immutableRef('User'),
    requesterKind: {
      type: String,
      enum: ['PATIENT', 'GUARDIAN'],
      required: true,
      immutable: true,
    },
    guardianId: immutableRef('GuardianRelationship', false),
    serviceId: immutableRef('HealthcareService'),
    serviceSnapshot: { type: snapshot, required: true, immutable: true },
    preferredDoctorId: immutableRef('DoctorProfile', false),
    preferredDoctorName: { ...textField(120), immutable: true },
    doctorId: reference('DoctorProfile', false),
    assignedDoctorName: textField(120),
    requested: { type: range, required: true, immutable: true },
    scheduled: range,
    baseline,
    review,
    timezone: {
      type: String,
      enum: [timezone],
      required: true,
      immutable: true,
    },
    status: { type: String, enum: states, required: true },
    reason: { ...bounded(500), immutable: true },
    notes: { ...bounded(1000), select: false },
    decision,
    appointmentFence,
    startedAt: Date,
    completedAt: Date,
    publicReason: { type: String, enum: publicDecisionReasons },
    key: {
      type: String,
      required: true,
      immutable: true,
      select: false,
      match: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    },
    digest: {
      type: String,
      required: true,
      immutable: true,
      select: false,
      match: /^[a-f0-9]{64}$/,
    },
  },
  { ...schemaOptions, optimisticConcurrency: true },
);

schema.pre('validate', function () {
  const minutes = this.serviceSnapshot?.duration;
  if (!validStoredInterval(this.requested, minutes))
    this.invalidate('requested', 'Invalid requested interval.');
  if (this.scheduled && !validStoredInterval(this.scheduled, minutes))
    this.invalidate('scheduled', 'Invalid scheduled interval.');
  const hasReservationHistory = Boolean(
    this.scheduled && this.doctorId && this.baseline,
  );
  if (
    [this.scheduled, this.doctorId, this.baseline].some(Boolean) !==
      hasReservationHistory ||
    (['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'NO_SHOW'].includes(
      this.status,
    ) &&
      !hasReservationHistory) ||
    (['PENDING_APPROVAL', 'REJECTED'].includes(this.status) &&
      hasReservationHistory)
  )
    this.invalidate('scheduled', 'Invalid assignment for status.');
  if ((this.requesterKind === 'GUARDIAN') !== Boolean(this.guardianId))
    this.invalidate('guardianId', 'Invalid requester relationship.');
  const rule = this.decision && actions[this.decision.action];
  if (
    (this.status === 'PENDING_APPROVAL') === Boolean(this.decision) ||
    (this.decision &&
      (!rule ||
        rule.to !== this.status ||
        !rule.roles.includes(this.decision.relationship) ||
        (['cancel', 'withdraw', 'reject', 'noShow'].includes(
          this.decision.action,
        ) &&
          !this.decision.reason) ||
        (this.decision.action === 'reschedule' &&
          !rescheduleReason.safeParse(this.decision.reason).success)))
  )
    this.invalidate('decision', 'Invalid lifecycle decision.');
  if (this.review && (!hasReservationHistory || !this.review.sources?.length))
    this.invalidate('review', 'Invalid review metadata.');
});
schema.index({ appointmentId: 1 }, { unique: true });
export const appointmentHistoryIndex = 'patientId_1_requested.start_-1__id_-1';
schema.index(
  { patientId: 1, 'requested.start': -1, _id: -1 },
  { name: appointmentHistoryIndex },
);
schema.index({ requesterId: 1, patientId: 1, key: 1 }, { unique: true });
for (const field of ['doctorId', 'patientId']) {
  schema.index(
    { [field]: 1, 'scheduled.start': 1, 'scheduled.end': 1 },
    { partialFilterExpression: { status: { $in: [...reserved] } } },
  );
}
export const assignedAppointmentIndex = {
  key: { doctorId: 1, 'scheduled.start': -1, _id: -1 },
};
export const Appointment = mongoose.model(
  'Appointment',
  schema,
  'appointments',
);
