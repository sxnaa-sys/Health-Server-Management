import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { capturesEvent, intervalChanged } from './appointment-events.js';
import { appointmentNotificationEventIndexPlan } from './indexes.js';
import { AppointmentNotificationEvent } from './models.js';
import { eventTypes, templates } from './rules.js';
import {
  preferredLanguage,
  renderAppointmentMessage,
  validatedMessage,
} from './templates.js';

const [approve, reject, cancel, reschedule] = eventTypes;
const before = {
  start: new Date('2030-03-16T16:00:00Z'),
  end: new Date('2030-03-16T16:30:00Z'),
  doctorId: 'first',
};
const after = {
  start: new Date('2030-03-16T17:00:00Z'),
  end: new Date('2030-03-16T17:30:00Z'),
  doctorId: 'first',
};
const reference = 'MH-A-123456';

describe('appointment event capture policy', () => {
  it.each([
    [approve, 'PENDING_APPROVAL', 'CONFIRMED', 'ADMIN', undefined, after, true],
    [
      reject,
      'PENDING_APPROVAL',
      'REJECTED',
      'ADMIN',
      undefined,
      undefined,
      true,
    ],
    [
      cancel,
      'PENDING_APPROVAL',
      'CANCELLED',
      'ADMIN',
      undefined,
      undefined,
      true,
    ],
    [cancel, 'CONFIRMED', 'CANCELLED', 'ADMIN', before, before, true],
    [reschedule, 'CONFIRMED', 'CONFIRMED', 'ADMIN', before, after, true],
    [
      reschedule,
      'CONFIRMED',
      'CONFIRMED',
      'ADMIN',
      before,
      { ...before, doctorId: 'second' },
      false,
    ],
    [
      cancel,
      'PENDING_APPROVAL',
      'CANCELLED',
      'PATIENT',
      undefined,
      undefined,
      false,
    ],
    [
      cancel,
      'PENDING_APPROVAL',
      'CANCELLED',
      'GUARDIAN',
      undefined,
      undefined,
      false,
    ],
    [cancel, 'IN_PROGRESS', 'CANCELLED', 'ADMIN', before, before, false],
    [
      'APPOINTMENT_REQUESTED',
      undefined,
      'PENDING_APPROVAL',
      'PATIENT',
      undefined,
      undefined,
      false,
    ],
    [
      'APPOINTMENT_REVIEW_REQUIRED',
      'CONFIRMED',
      'CONFIRMED',
      'ADMIN',
      before,
      before,
      false,
    ],
    [
      'APPOINTMENT_REVIEW_RESOLVED',
      'CONFIRMED',
      'CONFIRMED',
      'ADMIN',
      before,
      before,
      false,
    ],
    [
      'APPOINTMENT_NO_SHOW',
      'CONFIRMED',
      'NO_SHOW',
      'DOCTOR',
      before,
      before,
      false,
    ],
    [
      'APPOINTMENT_STARTED',
      'CONFIRMED',
      'IN_PROGRESS',
      'DOCTOR',
      before,
      before,
      false,
    ],
    [
      'APPOINTMENT_COMPLETED',
      'IN_PROGRESS',
      'COMPLETED',
      'DOCTOR',
      before,
      before,
      false,
    ],
    [
      'CLINICAL_RECORD_FINALIZED',
      'IN_PROGRESS',
      'COMPLETED',
      'DOCTOR',
      before,
      before,
      false,
    ],
    [
      'APPOINTMENT_REMINDER',
      'CONFIRMED',
      'CONFIRMED',
      'ADMIN',
      before,
      before,
      false,
    ],
  ])(
    '%s %s to %s with %s',
    (type, from, to, actorKind, previous, current, expected) => {
      expect(
        capturesEvent(type, { from, to, actorKind, previous, current }),
      ).toBe(expected);
    },
  );

  it('uses schedule instants and validates immutable event facts and processing state', async () => {
    expect(intervalChanged(before, { ...before, doctorId: 'second' })).toBe(
      false,
    );
    const objectId = '111111111111111111111111';
    const record = {
      _id: objectId,
      appointmentId: objectId,
      appointmentReference: reference,
      appointmentVersion: 2,
      patientId: objectId,
      recipientId: objectId,
      recipientKind: 'PATIENT',
      actorId: objectId,
      type: reschedule,
      occurredAt: before.start,
      previous: { start: before.start, end: before.end },
      current: { start: after.start, end: after.end },
      status: 'PENDING',
      availableAt: before.start,
    };
    const event = new AppointmentNotificationEvent(record);
    await expect(event.validate()).resolves.toBeUndefined();
    expect(String(event._id)).toBe(objectId);
    expect(event.schema.path('appointmentVersion').options.immutable).toBe(
      true,
    );
    expect(event.schema.path('current').options.immutable).toBe(true);
    await expect(
      new AppointmentNotificationEvent({
        ...record,
        status: 'MATERIALIZED',
      }).validate(),
    ).rejects.toThrow();
    await expect(
      new AppointmentNotificationEvent({
        ...record,
        current: record.previous,
      }).validate(),
    ).rejects.toThrow();
    await expect(
      new AppointmentNotificationEvent({
        ...record,
        recipientKind: 'GUARDIAN',
      }).validate(),
    ).rejects.toThrow();
    expect(
      () =>
        new AppointmentNotificationEvent({
          ...record,
          mobileNumber: '+639999999999',
        }),
    ).toThrow();
    expect(appointmentNotificationEventIndexPlan[0][1][0].key).toEqual({
      availableAt: 1,
      _id: 1,
    });
  });
});

const expected = {
  en: [
    'Your appointment MH-A-123456 is confirmed for Mar 17, 2030, at 12:00 AM. Log in to view details.',
    'Your appointment request MH-A-123456 was not approved. Log in to view details.',
    'Your appointment MH-A-123456 has been cancelled. Log in to view details.',
    'Your appointment MH-A-123456 has been rescheduled to Mar 17, 2030, at 12:00 AM. Log in to view details.',
  ],
  fil: [
    'Kumpirmado na ang iyong appointment MH-A-123456 sa Mar 17, 2030, 12:00 AM. Mag-log in para sa detalye.',
    'Hindi naaprubahan ang iyong kahilingan para sa appointment MH-A-123456. Mag-log in para sa detalye.',
    'Nakansela ang iyong appointment MH-A-123456. Mag-log in para sa detalye.',
    'Nailipat ang iyong appointment MH-A-123456 sa Mar 17, 2030, 12:00 AM. Mag-log in para sa detalye.',
  ],
};

const params = (type, language) => ({
  type,
  language,
  template: templates[type],
  appointmentReference: reference,
  ...([approve, reschedule].includes(type) && { start: before.start }),
});
describe('appointment templates V1', () => {
  for (const language of ['en', 'fil']) {
    it.each(eventTypes)('renders %s in ' + language, (type) => {
      expect(renderAppointmentMessage(params(type, language), 480)).toBe(
        'Manito Health: ' + expected[language][eventTypes.indexOf(type)],
      );
    });
  }
  it('defaults unsupported or missing preferences and rejects invalid parameters', () => {
    expect(preferredLanguage(undefined)).toBe('en');
    expect(preferredLanguage('en-PH')).toBe('en');
    expect(preferredLanguage('fil')).toBe('fil');
    const data = params(approve, 'en');
    for (const value of [
      { ...data, template: 'APPOINTMENT_CONFIRMED_V2' },
      { ...data, template: templates[reject] },
      { ...data, appointmentReference: 'Someone’s appointment' },
      { ...data, start: new Date(NaN) },
      { ...data, start: undefined },
      { ...data, note: 'Private text' },
      { ...params(cancel, 'fil'), start: before.start },
    ])
      expect(() => renderAppointmentMessage(value, 480)).toThrow();
    expect(() => renderAppointmentMessage(data, 10)).toThrow();
    expect(validatedMessage('é🫶', 2)).toBe('é🫶');
    for (const forbidden of ['line\nbreak', 'bidi\u202e', 'separator\u2028'])
      expect(() => validatedMessage(forbidden, 480)).toThrow();
  });
  it('formats Manila midnight identically in independent host timezones', () => {
    const path = new URL('./templates.js', import.meta.url).href;
    const script = `import { renderAppointmentMessage } from ${JSON.stringify(path)};
      const data = ${JSON.stringify(params(approve, 'en'))};
      data.start = new Date(data.start);
      for (const language of ['en', 'fil']) console.log(renderAppointmentMessage({ ...data, language }, 480));`;
    const output = (TZ) =>
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, TZ },
        encoding: 'utf8',
      });
    expect(output('Asia/Manila')).toBe(output('America/Los_Angeles'));
    expect(output('UTC')).toContain('Mar 17, 2030');
  });
});
