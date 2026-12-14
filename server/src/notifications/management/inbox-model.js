import mongoose from 'mongoose';
import { appointmentReferencePattern, types } from '../rules.js';

const { Schema } = mongoose;
const reference = (ref, required = true) => ({
  type: Schema.Types.ObjectId,
  ref,
  required,
  immutable: true,
});
const at = { type: Date, required: true, immutable: true };
const inbox = new Schema(
  {
    sourceId: {
      type: String,
      required: true,
      immutable: true,
      match: /^(?:[a-f0-9]{24}|[a-f0-9-]{36})$/,
    },
    appointmentId: reference('Appointment'),
    appointmentReference: {
      type: String,
      required: true,
      immutable: true,
      match: appointmentReferencePattern,
    },
    patientId: reference('PatientProfile'),
    recipientId: reference('User'),
    guardianId: reference('GuardianRelationship', false),
    type: { type: String, enum: types, required: true, immutable: true },
    appointmentVersion: {
      type: Number,
      min: 1,
      validate: Number.isSafeInteger,
      required: true,
      immutable: true,
    },
    start: { type: Date, immutable: true },
    end: { type: Date, immutable: true },
    occurredAt: at,
    createdAt: at,
    readAt: { type: Date, default: null },
  },
  { strict: 'throw', autoIndex: false, autoCreate: false },
);

inbox.index(
  { recipientId: 1, sourceId: 1 },
  { unique: true, name: 'appointment_inbox_source_recipient' },
);
inbox.index(
  { recipientId: 1, patientId: 1, guardianId: 1, occurredAt: -1, _id: -1 },
  { name: 'appointment_inbox_history' },
);
inbox.index(
  { recipientId: 1, patientId: 1, guardianId: 1, occurredAt: -1, _id: -1 },
  {
    name: 'appointment_inbox_unread',
    partialFilterExpression: { readAt: null },
  },
);

export const AppointmentInbox = mongoose.model(
  'AppointmentInbox',
  inbox,
  'appointment_inbox',
);
