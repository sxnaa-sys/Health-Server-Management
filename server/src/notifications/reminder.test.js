import { describe, expect, it } from 'vitest';
import {
  reminderIdentityFor,
  reminderPolicy,
  reminderTimeReason,
  reminderWindow,
} from './reminder-policy.js';
import { reminderType, templates, uid } from './rules.js';
import { renderAppointmentMessage } from './templates.js';

const start = new Date('2026-12-15T01:00:00Z');
const late = new Date('2026-12-14T13:00:00Z');
const activation = {
  NOTIFICATION_SCHEDULER_ENABLED: 'true',
  APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: 'true',
  NOTIFICATION_SMS_MODE: 'simulation',
};

describe('appointment reminder planning', () => {
  it('retains only the two-hour offset when confirmed twelve hours before the start', () => {
    expect(reminderWindow(start, late, 1440, 30)).toBeNull();
    expect(reminderWindow(start, late, 120, 30)).toEqual({
      dueAt: new Date('2026-12-14T23:00:00Z'),
      expiresAt: new Date('2026-12-14T23:30:00Z'),
    });
  });
  it('includes exact due at planning and excludes one millisecond earlier', () => {
    const due = new Date('2026-12-14T23:00:00Z');
    expect(reminderWindow(start, due, 120, 30)?.dueAt).toEqual(due);
    expect(reminderWindow(start, new Date(+due + 1), 120, 30)).toBeNull();
  });
  it('uses the exclusive expiry cap even where the appointment starts first', () => {
    const { dueAt, expiresAt } = reminderWindow(start, late, 120, 180);
    expect(expiresAt).toEqual(start);
    const schedule = { start, dueAt, expiresAt };
    expect(reminderTimeReason(schedule, new Date(+dueAt - 1))).toBe(
      'REMINDER_NOT_DUE',
    );
    expect(reminderTimeReason(schedule, dueAt)).toBeUndefined();
    expect(
      reminderTimeReason(schedule, new Date(+expiresAt - 1)),
    ).toBeUndefined();
    expect(reminderTimeReason(schedule, expiresAt)).toBe('REMINDER_EXPIRED');
    expect(reminderTimeReason(schedule, new Date(+start + 1))).toBe(
      'REMINDER_EXPIRED',
    );
  });
  it('derives a stable occurrence from appointment, source audit and offset', () => {
    const one = reminderIdentityFor('appointment', 'source-a', 120);
    expect(uid.parse(one)).toBe(one);
    expect(reminderIdentityFor('appointment', 'source-a', 120)).toBe(one);
    expect(reminderIdentityFor('appointment', 'source-b', 120)).not.toBe(one);
    expect(reminderIdentityFor('appointment', 'source-a', 1440)).not.toBe(one);
  });
  it('validates isolation activation and inherits existing delivery settings', () => {
    expect(reminderPolicy({})).toBeNull();
    expect(reminderPolicy({ NOTIFICATION_SMS_MODE: 'simulation' })).toBeNull();
    expect(reminderPolicy(activation)).toMatchObject({
      offsets: [1440, 120],
      lateness: 30,
      intervalMs: 60_000,
      batchSize: 25,
      maxAttempts: 3,
      retrySeconds: [60, 300],
      leaseSeconds: 60,
      messageLimit: 480,
    });
    for (const settings of [
      { APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: 'false' },
      { NOTIFICATION_SMS_MODE: 'twilio' },
      { NOTIFICATION_LIVE_SMS_ENABLED: 'true' },
      { NOTIFICATION_REMINDER_FIRST_OFFSET_MINUTES: '120' },
      { NOTIFICATION_REMINDER_SECOND_OFFSET_MINUTES: '0' },
      { NOTIFICATION_REMINDER_MAX_LATENESS_MINUTES: '-1' },
      { NOTIFICATION_SCHEDULER_INTERVAL_SECONDS: 'abc' },
      { NOTIFICATION_PROCESSING_BATCH_SIZE: '26' },
      { NOTIFICATION_PROCESSING_LEASE_SECONDS: '0' },
    ])
      expect(() => reminderPolicy({ ...activation, ...settings })).toThrow();
  });
  it.each([
    [
      'en',
      'Reminder for your appointment MH-A-000001 on December 15, 2026, at 9:00 AM. Log in to view details.',
    ],
    [
      'fil',
      'Paalala sa iyong appointment MH-A-000001 sa Disyembre 15, 2026, 9:00 AM. Mag-log in para sa detalye.',
    ],
  ])(
    'renders the approved %s reminder with Manila time and strict parameters',
    (language, expected) => {
      const params = {
        type: reminderType,
        template: templates[reminderType],
        language,
        appointmentReference: 'MH-A-000001',
        start,
      };
      expect(renderAppointmentMessage(params, 480)).toBe(
        'Manito Health: ' + expected,
      );
      expect(() =>
        renderAppointmentMessage({ ...params, mobile: 'fixture' }, 480),
      ).toThrow();
      expect(() => renderAppointmentMessage(params, 40)).toThrow();
    },
  );
});
