import mongoose from 'mongoose';
import {
  reference,
  appointmentFence,
  schemaOptions,
  textField,
  reason,
} from '../patients/fields.js';
import { catalogStates, duration } from './validation.js';

const { Schema } = mongoose;
const lifecycle = {
  archivedAt: Date,
  archivedBy: reference('User', false),
  archiveReason: { type: String, enum: reason.options },
};
const status = { type: String, enum: catalogStates, required: true };
const classification = {
  ...lifecycle,
  code: {
    type: String,
    required: true,
    immutable: true,
    match: /^[A-Z][A-Z0-9_-]{1,39}$/,
  },
  name: textField(120, true),
  description: textField(1000),
  status,
};

function model(name, collection, fields, indexes) {
  const schema = new Schema({ ...fields, appointmentFence }, schemaOptions);
  for (const [keys, options] of indexes) schema.index(keys, options);
  return mongoose.model(name, schema, collection);
}

export const Specialty = model(
  'Specialty',
  'doctor_specialties',
  { ...classification, contentVersion: { type: Number, default: 0, min: 0 } },
  [[{ code: 1 }, { unique: true }]],
);
export const ServiceCategory = model(
  'ServiceCategory',
  'service_categories',
  { ...classification, contentVersion: { type: Number, default: 0, min: 0 } },
  [[{ code: 1 }, { unique: true }]],
);
export const HealthcareService = model(
  'HealthcareService',
  'healthcare_services',
  {
    ...lifecycle,
    serviceId: {
      type: String,
      immutable: true,
      required: true,
      match: /^MH-S-\d{6,}$/,
    },
    categoryId: reference('ServiceCategory'),
    name: textField(120, true),
    description: textField(2000, true),
    preparation: textField(2000),
    durationMinutes: {
      type: Number,
      required: true,
      validate: (value) => duration.safeParse(value).success,
    },
    status,
    published: { type: Boolean, default: false },
    directoryRef: String,
    publishedCategoryVersion: Number,
  },
  [[{ serviceId: 1 }, { unique: true }], [{ categoryId: 1, status: 1 }]],
);

export const DoctorService = model(
  'DoctorService',
  'doctor_services',
  {
    ...lifecycle,
    doctorId: { ...reference('DoctorProfile'), immutable: true },
    serviceId: { ...reference('HealthcareService'), immutable: true },
    assignedBy: { ...reference('User'), immutable: true },
    status,
    deactivatedAt: Date,
    deactivatedBy: reference('User', false),
    deactivationReason: { type: String, enum: reason.options },
  },
  [
    [
      { doctorId: 1, serviceId: 1 },
      {
        unique: true,
        partialFilterExpression: { status: 'ACTIVE' },
        name: 'unique_active_doctor_service',
      },
    ],
    [{ serviceId: 1, status: 1 }],
    [{ doctorId: 1, status: 1 }],
  ],
);

export const catalogModels = [
  Specialty,
  ServiceCategory,
  HealthcareService,
  DoctorService,
];
