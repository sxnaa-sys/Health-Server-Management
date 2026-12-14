import mongoose from 'mongoose';
import { scheduleExceptionReasons } from '../auth/policy.js';
import {
  reference,
  schemaOptions,
  reason,
  textField,
} from '../patients/fields.js';
import { date, interval, day, week, timezone, types } from './rules.js';

const { Schema } = mongoose;
const validDate = {
  type: String,
  validate: (value) => date.safeParse(value).success,
};
const requiredDate = { ...validDate, required: true };
const schedulingFields = {
  doctorId: { ...reference('DoctorProfile'), immutable: true },
  from: requiredDate,
  timezone: {
    type: String,
    enum: [timezone],
    required: true,
    immutable: true,
  },
  createdBy: { ...reference('User'), immutable: true },
};
const typed = (schema, required = false) => ({
  type: Schema.Types.Mixed,
  required,
  validate: (value) => schema.safeParse(value).success,
});
const weekly = new Schema(
  {
    ...schedulingFields,
    until: {
      type: String,
      default: null,
      validate: (value) => value === null || date.safeParse(value).success,
    },
    originalUntil: {
      type: String,
      validate: (value) => value === null || date.safeParse(value).success,
    },
    days: typed(week, true),
    state: {
      type: String,
      enum: ['CURRENT', 'SUPERSEDED', 'WITHDRAWN'],
      required: true,
    },
    supersededBy: reference('User', false),
    supersededAt: Date,
  },
  schemaOptions,
);
weekly.index({ doctorId: 1, from: -1, _id: 1 });

const exception = new Schema(
  {
    ...schedulingFields,
    until: requiredDate,
    type: { type: String, enum: types, required: true },
    state: { type: String, enum: ['ACTIVE', 'CANCELLED'], required: true },
    interval: typed(interval),
    hours: typed(day),
    reason: { type: String, enum: scheduleExceptionReasons, required: true },
    notes: { ...textField(1000), select: false },
    cancelledFrom: validDate,
    cancelledAt: Date,
    cancelledBy: reference('User', false),
    cancellationReason: { type: String, enum: reason.options },
  },
  schemaOptions,
);
exception.index({ doctorId: 1, from: -1, _id: 1 });
exception.index({ doctorId: 1, until: 1 });

export const WeeklySchedule = mongoose.model(
  'WeeklySchedule',
  weekly,
  'doctor_weekly_schedules',
);
export const ScheduleException = mongoose.model(
  'ScheduleException',
  exception,
  'doctor_schedule_exceptions',
);
export const scheduleModels = [WeeklySchedule, ScheduleException];
