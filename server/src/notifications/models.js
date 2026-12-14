import { retryableCodes } from './delivery-policy.js';
import { deliveryResult } from './provider-contract.js';
import mongoose from 'mongoose';
import {
  appointmentReferencePattern,
  channel,
  endReasons,
  eventTypes,
  failureCodes,
  languages,
  notificationReferencePattern,
  providerReferencePattern,
  relations,
  reminderIdentity,
  reminderType,
  sourceKinds,
  states,
  suppressionReasons,
  templates,
  types,
  uid,
} from './rules.js';

const { Schema } = mongoose;
const options = {
  strict: 'throw',
  autoIndex: false,
  autoCreate: false,
  optimisticConcurrency: true,
};
const embedded = { strict: 'throw', _id: false };
const choice = (values, required = true) => ({
  type: String,
  enum: values,
  required,
});
const ref = (model, required = true) => ({
  type: Schema.Types.ObjectId,
  ref: model,
  required,
});
const integer = (min) => ({
  type: Number,
  min,
  required: true,
  validate: Number.isSafeInteger,
});
const at = { type: Date, required: true };
const identifier = (pattern) => ({
  type: String,
  required: true,
  match: pattern,
});
const digest = identifier(/^[a-f0-9]{64}$/);
const fixed = (field) => ({ ...field, immutable: true });

const protectedSchema = new Schema(
  {
    reference: fixed(identifier(notificationReferencePattern)),
    appointmentId: fixed(ref('Appointment')),
    appointmentReference: fixed(identifier(appointmentReferencePattern)),
    patientId: fixed(ref('PatientProfile')),
    recipientId: fixed(ref('User')),
    recipientKind: fixed(choice(relations)),
    guardianId: fixed(ref('GuardianRelationship', false)),
    sourceKind: fixed(choice(sourceKinds)),
    sourceId: fixed({ type: String, required: true, maxlength: 36 }),
    appointmentVersion: fixed(integer(0)),
    type: fixed(choice(types)),
    channel: fixed(choice([channel])),
    language: fixed(choice(languages)),
    template: fixed(choice(Object.values(templates))),
    eventContentVersion: fixed({ type: Number, enum: [1] }),
    requiresAccountPermission: fixed({ type: Boolean }),
    timing: fixed({ type: new Schema({ start: at, end: at }, embedded) }),
    contactBinding: fixed({ ...digest, select: false }),
    digest: fixed({ ...digest, select: false }),
    status: choice(states),
    createdAt: fixed(at),
    updatedAt: at,
    attemptCount: { ...integer(0), required: false },
    nextAttemptAt: Date,
    schedulerAt: Date,
    appointmentFence: { type: Number, select: false },
    processing: new Schema(
      {
        id: {
          type: String,
          required: true,
          validate: (value) => uid.safeParse(value).success,
        },
        ownerId: ref('User'),
        claimedAt: at,
        leaseUntil: Date,
        attempt: integer(1),
      },
      embedded,
    ),
    finishedAt: Date,
    reason: choice(endReasons, false),
  },
  options,
);
protectedSchema.pre('validate', function () {
  const isReminder = this.type === reminderType;
  const validSource = isReminder
    ? reminderIdentity.safeParse({
        kind: this.sourceKind,
        id: this.sourceId,
        appointmentVersion: this.appointmentVersion,
      }).success
    : this.sourceKind === 'APPOINTMENT_EVENT' &&
      /^[a-f0-9]{24}$/.test(this.sourceId ?? '');
  if (!validSource) this.invalidate('sourceId', 'Invalid source.');
  if (templates[this.type] !== this.template)
    this.invalidate('template', 'Invalid template.');
  if (Boolean(this.guardianId) !== (this.recipientKind === 'GUARDIAN'))
    this.invalidate('guardianId', 'Invalid recipient relationship.');
  if (
    ((isReminder ||
      ['APPOINTMENT_CONFIRMED', 'APPOINTMENT_RESCHEDULED'].includes(
        this.type,
      )) &&
      !this.timing) ||
    (this.timing &&
      (this.type === 'APPOINTMENT_REJECTED' ||
        !(this.timing.start < this.timing.end)))
  )
    this.invalidate('timing', 'Invalid appointment interval.');
  if (
    this.schedulerAt &&
    (!isReminder ||
      this.eventContentVersion !== 1 ||
      !(
        this.status === 'PENDING' ||
        (this.status === 'FAILED' && this.nextAttemptAt)
      ))
  )
    this.invalidate('schedulerAt', 'Invalid reminder delivery selection.');
  const complete = !['PENDING', 'PROCESSING'].includes(this.status);
  if (
    complete !== Boolean(this.finishedAt) ||
    (this.status === 'PROCESSING') !== Boolean(this.processing) ||
    (this.finishedAt && +this.finishedAt !== +this.updatedAt) ||
    (this.processing &&
      (+this.processing.claimedAt !== +this.updatedAt ||
        this.processing.claimedAt < this.createdAt)) ||
    this.updatedAt < this.createdAt
  )
    this.invalidate('status', 'Incompatible lifecycle fields.');
  if (
    (this.nextAttemptAt &&
      (this.status !== 'FAILED' ||
        !retryableCodes.includes(this.reason) ||
        this.attemptCount < 1 ||
        !(this.createdAt < this.nextAttemptAt))) ||
    (this.processing &&
      this.attemptCount !== undefined &&
      (this.attemptCount !== this.processing.attempt ||
        !(this.processing.claimedAt < this.processing.leaseUntil)))
  )
    this.invalidate('status', 'Invalid delivery scheduling or claim.');
  const allowed =
    this.status === 'FAILED'
      ? failureCodes
      : this.status === 'SUPPRESSED'
        ? suppressionReasons
        : this.status === 'CANCELLED'
          ? ['SOURCE_OBSOLETE', 'EXPLICIT_CANCELLATION']
          : [];
  if (
    allowed.length ? !allowed.includes(this.reason) : this.reason !== undefined
  )
    this.invalidate('reason', 'Invalid outcome metadata.');
});
for (const method of ['toJSON', 'toObject']) {
  protectedSchema.set(method, {
    transform(_doc, row) {
      delete row.contactBinding;
      delete row.digest;
      return row;
    },
  });
}
protectedSchema.index({ reference: 1 }, { unique: true });
protectedSchema.index(
  { sourceKind: 1, sourceId: 1, recipientId: 1, channel: 1, type: 1 },
  { unique: true, name: 'notification_logical_identity' },
);

export const deliveryQueueIndex = {
  key: { status: 1, nextAttemptAt: 1, reference: 1 },
  name: 'notification_processing_queue',
};
const deliveryReceipt = new Schema(
  {
    digest,
    reference: identifier(providerReferencePattern),
    outcome: choice(['SIMULATED', 'FAILED', 'UNKNOWN']),
    failureCode: choice(failureCodes, false),
    executedAt: at,
  },
  embedded,
);

const attempt = new Schema(
  {
    notificationId: fixed(ref('Notification')),
    number: fixed(integer(1)),
    mode: fixed(choice(['simulation'])),
    claimId: fixed({
      type: String,
      required: true,
      validate: (value) => uid.safeParse(value).success,
    }),
    ownerId: fixed(ref('User')),
    startedAt: fixed(at),
    simulationReceipt: deliveryReceipt,
    finishedAt: Date,
    status: choice([
      'PROCESSING',
      'SIMULATED',
      'FAILED',
      'SUPPRESSED',
      'CANCELLED',
    ]),
    outcomeCode: choice(endReasons, false),
    providerReference: { type: String, match: providerReferencePattern },
  },
  options,
);
attempt.pre('validate', function () {
  const complete = this.status !== 'PROCESSING';
  if (
    complete !== Boolean(this.finishedAt) ||
    this.finishedAt < this.startedAt ||
    (this.status === 'SIMULATED') !== Boolean(this.providerReference)
  )
    this.invalidate('status', 'Invalid attempt lifecycle.');
  const allowed =
    this.status === 'FAILED'
      ? failureCodes
      : this.status === 'SUPPRESSED'
        ? suppressionReasons
        : this.status === 'CANCELLED'
          ? ['SOURCE_OBSOLETE', 'EXPLICIT_CANCELLATION']
          : [];
  if (
    allowed.length
      ? !allowed.includes(this.outcomeCode)
      : this.outcomeCode !== undefined
  )
    this.invalidate('outcomeCode', 'Invalid attempt outcome.');
  const receipt = this.simulationReceipt;
  if (
    receipt &&
    (receipt.executedAt < this.startedAt ||
      !deliveryResult.safeParse({
        mode: this.mode,
        outcome: receipt.outcome,
        ...(receipt.outcome === 'SIMULATED'
          ? { providerReference: receipt.reference }
          : { failureCode: receipt.failureCode }),
      }).success ||
      (complete &&
        (this.finishedAt < receipt.executedAt ||
          this.status !==
            (receipt.outcome === 'SIMULATED' ? 'SIMULATED' : 'FAILED') ||
          (this.status === 'SIMULATED'
            ? this.providerReference !== receipt.reference
            : this.outcomeCode !== receipt.failureCode))))
  )
    this.invalidate('simulationReceipt', 'Invalid durable simulation outcome.');
  if (
    this.$locals.priorReceipt &&
    this.$locals.priorReceipt !== JSON.stringify(receipt)
  )
    this.invalidate(
      'simulationReceipt',
      'Durable simulation receipts are immutable.',
    );
  if (!this.isNew && this.$locals.priorStatus !== 'PROCESSING')
    this.invalidate('status', 'Completed attempt history cannot be changed.');
});
attempt.post('init', function () {
  this.$locals.priorStatus = this.status;
  this.$locals.priorReceipt =
    this.simulationReceipt && JSON.stringify(this.simulationReceipt);
});
attempt.post('save', function () {
  this.$locals.priorStatus = this.status;
  this.$locals.priorReceipt =
    this.simulationReceipt && JSON.stringify(this.simulationReceipt);
});
attempt.index({ notificationId: 1, number: 1 }, { unique: true });

const permission = new Schema(
  {
    patientId: fixed(ref('PatientProfile', false)),
    recipientId: fixed(ref('User')),
    channel: fixed(choice([channel])),
    type: fixed(choice(eventTypes.concat(reminderType), false)),
    decision: choice(['GRANTED', 'DENIED', 'WITHDRAWN']),
    provenance: choice(['SYNTHETIC_FIXTURE', 'SYNTHETIC_RECIPIENT']),
    disclosureVersion: choice(['APPOINTMENT_SMS_V1'], false),
    contactBinding: { ...digest, required: false, select: false },
    recordedAt: at,
    appointmentFence: { type: Number, min: 0, select: false },
  },
  options,
);
permission.pre('validate', function () {
  const scoped = this.provenance === 'SYNTHETIC_FIXTURE';
  if (
    Boolean(this.patientId) !== scoped ||
    Boolean(this.type) !== scoped ||
    Boolean(this.disclosureVersion) === scoped ||
    (!scoped && this.decision === 'GRANTED' && !this.contactBinding)
  )
    this.invalidate('provenance', 'Invalid notification permission scope.');
});
permission.index(
  { patientId: 1, recipientId: 1, channel: 1, type: 1 },
  { unique: true, name: 'notification_permission_scope' },
);

export const Notification = mongoose.model(
  'Notification',
  protectedSchema,
  'notifications',
);
export const NotificationAttempt = mongoose.model(
  'NotificationAttempt',
  attempt,
  'notification_delivery_attempts',
);
export const NotificationPermission = mongoose.model(
  'NotificationPermission',
  permission,
  'notification_permissions',
);

const eventStatus = ['PENDING', 'MATERIALIZED', 'SUPPRESSED', 'FAILED'];
const eventSchedule = new Schema({ start: at, end: at }, embedded);
const eventRecord = new Schema(
  {
    // The built-in unique _id is the committed appointment audit ID.
    _id: fixed(ref('AuditLog')),
    appointmentId: fixed(ref('Appointment')),
    appointmentReference: fixed(identifier(appointmentReferencePattern)),
    appointmentVersion: fixed(integer(1)),
    patientId: fixed(ref('PatientProfile')),
    recipientId: fixed(ref('User')),
    recipientKind: fixed(choice(relations)),
    guardianId: fixed(ref('GuardianRelationship', false)),
    type: fixed(choice(eventTypes)),
    requiresAccountPermission: fixed({ type: Boolean }),
    actorId: fixed(ref('User')),
    occurredAt: fixed(at),
    previous: fixed({ type: eventSchedule }),
    current: fixed({ type: eventSchedule }),
    status: choice(eventStatus),
    availableAt: Date,
    completedAt: Date,
    notificationId: ref('Notification', false),
    reason: choice([...suppressionReasons, 'MATERIALIZATION_FAILED'], false),
  },
  options,
);

eventRecord.pre('validate', function () {
  const pending = this.status === 'PENDING';
  const failed = this.status === 'FAILED';
  const materialized = this.status === 'MATERIALIZED';
  const suppressed = this.status === 'SUPPRESSED';
  if (
    (this.recipientKind === 'GUARDIAN') !== Boolean(this.guardianId) ||
    !(this.recipientKind === 'GUARDIAN' || this.recipientKind === 'PATIENT')
  )
    this.invalidate('recipientKind', 'Invalid event recipient.');
  const scheduleNeeded = [
    'APPOINTMENT_CONFIRMED',
    'APPOINTMENT_RESCHEDULED',
  ].includes(this.type);
  if (
    (scheduleNeeded && !this.current) ||
    (this.type === 'APPOINTMENT_RESCHEDULED' &&
      (!this.previous ||
        (+this.previous.start === +this.current?.start &&
          +this.previous.end === +this.current?.end))) ||
    [this.previous, this.current].some(
      (range) => range && !(range.start < range.end),
    )
  )
    this.invalidate('current', 'Invalid event interval.');
  if (
    (pending || failed) !== Boolean(this.availableAt) ||
    (materialized || suppressed) !== Boolean(this.completedAt) ||
    materialized !== Boolean(this.notificationId) ||
    (failed || suppressed) !== Boolean(this.reason) ||
    failed !== (this.reason === 'MATERIALIZATION_FAILED')
  )
    this.invalidate('status', 'Invalid processing state.');
});

eventRecord.index(
  { availableAt: 1, _id: 1 },
  {
    name: 'appointment_notification_event_queue',
    partialFilterExpression: { availableAt: { $type: 'date' } },
  },
);
export const AppointmentNotificationEvent = mongoose.model(
  'AppointmentNotificationEvent',
  eventRecord,
  'appointment_notification_events',
);
