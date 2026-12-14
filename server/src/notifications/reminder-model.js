import mongoose from 'mongoose';
import {
  appointmentReferencePattern,
  suppressionReasons,
  uid,
} from './rules.js';
import {
  MAX_REMINDER_LATENESS_MINUTES,
  reminderIdentityFor,
  reminderWindow,
} from './reminder-policy.js';

const { Schema } = mongoose;
const date = { type: Date, required: true, immutable: true };
const id = (ref) => ({
  type: Schema.Types.ObjectId,
  ref,
  required: true,
  immutable: true,
});
const bounded = (min, max) => ({
  type: Number,
  min,
  max,
  validate: Number.isSafeInteger,
  required: true,
  immutable: true,
});
const reminder = new Schema(
  {
    _id: {
      type: String,
      required: true,
      immutable: true,
      validate: (value) => uid.safeParse(value).success,
    },
    appointmentId: id('Appointment'),
    appointmentReference: {
      type: String,
      match: appointmentReferencePattern,
      required: true,
      immutable: true,
    },
    sourceEventId: id('AuditLog'),
    sourceType: {
      type: String,
      enum: ['APPOINTMENT_CONFIRMED', 'APPOINTMENT_RESCHEDULED'],
      required: true,
      immutable: true,
    },
    scheduleVersion: bounded(1, Number.MAX_SAFE_INTEGER),
    offset: bounded(1, 10080),
    lateness: bounded(1, MAX_REMINDER_LATENESS_MINUTES),
    policyVersion: bounded(1, 1),
    inboxEligible: { type: Boolean, immutable: true },
    occurredAt: date,
    start: date,
    end: date,
    dueAt: date,
    expiresAt: date,
    status: {
      type: String,
      enum: [
        'SCHEDULED',
        'BLOCKED',
        'MATERIALIZED',
        'SUPPRESSED',
        'EXPIRED',
        'CANCELLED',
      ],
      required: true,
    },
    availableAt: Date,
    notificationId: { type: Schema.Types.ObjectId, ref: 'Notification' },
    reason: {
      type: String,
      enum: [...suppressionReasons, 'REMINDER_REVIEW_REQUIRED'],
    },
    completedAt: Date,
  },
  {
    strict: 'throw',
    autoIndex: false,
    autoCreate: false,
    optimisticConcurrency: true,
  },
);

reminder.pre('validate', function () {
  const window = reminderWindow(
    this.start,
    this.occurredAt,
    this.offset,
    this.lateness,
  );
  if (
    this._id !==
      reminderIdentityFor(
        this.appointmentId,
        this.sourceEventId,
        this.offset,
      ) ||
    !window ||
    +this.dueAt !== +window.dueAt ||
    +this.expiresAt !== +window.expiresAt ||
    !(this.start < this.end)
  )
    this.invalidate('dueAt', 'Invalid reminder source or window.');
  const open = ['SCHEDULED', 'BLOCKED'].includes(this.status);
  if (
    open !== Boolean(this.availableAt) ||
    open === Boolean(this.completedAt) ||
    (this.status === 'MATERIALIZED') !== Boolean(this.notificationId) ||
    ['BLOCKED', 'SUPPRESSED', 'EXPIRED', 'CANCELLED'].includes(this.status) !==
      Boolean(this.reason)
  )
    this.invalidate('status', 'Invalid reminder lifecycle.');
});

reminder.index(
  { appointmentId: 1, sourceEventId: 1, offset: 1 },
  {
    name: 'reminder_schedule_identity',
    unique: true,
  },
);
reminder.index(
  { availableAt: 1, _id: 1 },
  {
    name: 'reminder_schedule_queue',
    partialFilterExpression: { availableAt: { $type: 'date' } },
  },
);

reminder.index(
  { expiresAt: 1, _id: 1 },
  {
    name: 'reminder_schedule_expiry',
    partialFilterExpression: { availableAt: { $type: 'date' } },
  },
);

export const AppointmentReminder = mongoose.model(
  'AppointmentReminder',
  reminder,
  'appointment_reminders',
);
