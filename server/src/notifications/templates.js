import { z } from 'zod';
import {
  appointmentReferencePattern,
  checked,
  eventTypes,
  languages,
  reminderType,
  templates,
} from './rules.js';

const copy = {
  [reminderType]: {
    en: (ref, date, time) =>
      `Reminder for your appointment ${ref} on ${date}, at ${time}. Log in to view details.`,
    fil: (ref, date, time) =>
      `Paalala sa iyong appointment ${ref} sa ${date}, ${time}. Mag-log in para sa detalye.`,
  },
  APPOINTMENT_CONFIRMED: {
    en: (ref, date, time) =>
      `Your appointment ${ref} is confirmed for ${date}, at ${time}. Log in to view details.`,
    fil: (ref, date, time) =>
      `Kumpirmado na ang iyong appointment ${ref} sa ${date}, ${time}. Mag-log in para sa detalye.`,
  },
  APPOINTMENT_REJECTED: {
    en: (ref) =>
      `Your appointment request ${ref} was not approved. Log in to view details.`,
    fil: (ref) =>
      `Hindi naaprubahan ang iyong kahilingan para sa appointment ${ref}. Mag-log in para sa detalye.`,
  },
  APPOINTMENT_CANCELLED: {
    en: (ref) =>
      `Your appointment ${ref} has been cancelled. Log in to view details.`,
    fil: (ref) =>
      `Nakansela ang iyong appointment ${ref}. Mag-log in para sa detalye.`,
  },
  APPOINTMENT_RESCHEDULED: {
    en: (ref, date, time) =>
      `Your appointment ${ref} has been rescheduled to ${date}, at ${time}. Log in to view details.`,
    fil: (ref, date, time) =>
      `Nailipat ang iyong appointment ${ref} sa ${date}, ${time}. Mag-log in para sa detalye.`,
  },
};
export const scheduledEvent = (type) =>
  type === reminderType ||
  type === 'APPOINTMENT_CONFIRMED' ||
  type === 'APPOINTMENT_RESCHEDULED';

const messageTypes = [...eventTypes, reminderType];
const parameters = z
  .strictObject({
    type: z.enum(messageTypes),
    template: z.enum(messageTypes.map((type) => templates[type])),
    language: z.enum(languages),
    appointmentReference: z.string().regex(appointmentReferencePattern),
    start: z.date().optional(),
  })
  .refine(
    ({ type, template, start }) =>
      template === templates[type] && Boolean(start) === scheduledEvent(type),
  );

export const preferredLanguage = (value) =>
  languages.includes(value) ? value : 'en';

export function validatedMessage(message, limit) {
  return checked(
    z
      .string()
      .min(1)
      .refine(
        (value) =>
          Array.from(value).length <= limit &&
          !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value),
      ),
    message,
  );
}

export function renderAppointmentMessage(input, limit) {
  const { type, language, start, appointmentReference } = checked(
    parameters,
    input,
  );
  const locale = language === 'fil' ? 'fil-PH' : 'en-PH';
  const timeZone = 'Asia/Manila';
  const date =
    start &&
    new Intl.DateTimeFormat(locale, {
      timeZone,
      dateStyle: type === reminderType ? 'long' : 'medium',
    }).format(start);
  const time =
    start &&
    new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' }).format(
      start,
    );
  return validatedMessage(
    'Manito Health: ' + copy[type][language](appointmentReference, date, time),
    limit,
  );
}

export const eventMessage = (row) => ({
  appointmentReference: row.appointmentReference,
  type: row.type,
  ...(scheduledEvent(row.type) && { start: row.timing?.start }),
});
