import { describe, expect, it } from 'vitest';
import { bookingPayload, calendarDays, changeDraft } from './state.js';

const draft = {
  service: { ref: 'service' },
  doctor: { ref: 'doctor' },
  date: '2032-02-29',
  slot: { duration: 35, localStart: '08:15' },
  reason: ' Fixture visit ',
  acknowledged: true,
};

describe('appointment booking draft', () => {
  it('clears dependent fields and acknowledgement when selections change', () => {
    expect(changeDraft(draft, { service: { ref: 'new' } })).toMatchObject({
      doctor: null,
      date: null,
      slot: null,
      acknowledged: false,
      reason: draft.reason,
    });
    expect(changeDraft(draft, { doctor: 'any' })).toMatchObject({
      date: null,
      slot: null,
      acknowledged: false,
    });
    expect(changeDraft(draft, { date: '2032-03-01' })).toMatchObject({
      service: draft.service,
      doctor: draft.doctor,
      slot: null,
      acknowledged: false,
    });
  });

  it('creates only the allowlisted request and keeps the same logical retry key', () => {
    const profile = { id: 'patient', displayName: 'Private fixture name' };
    const payload = bookingPayload(profile, draft, 'same-key');
    expect(payload).toEqual({
      patientId: 'patient',
      serviceRef: 'service',
      preferredDoctorRef: 'doctor',
      requested: { date: '2032-02-29', startMinute: 495 },
      expectedDurationMinutes: 35,
      reason: 'Fixture visit',
      pendingApprovalAcknowledged: true,
      key: 'same-key',
    });
    expect(bookingPayload(profile, draft, 'same-key')).toEqual(payload);
    const any = bookingPayload(
      profile,
      { ...draft, doctor: 'any', reason: ' ' },
      'new-key',
    );
    expect(any).not.toHaveProperty('preferredDoctorRef');
    expect(any).not.toHaveProperty('reason');
  });

  it('keeps dates in the Manila month, excludes elapsed days and respects configurable bounds', () => {
    expect(calendarDays('2032-02', '2032-02-25', 31, 0).days).toEqual([
      '2032-02-25',
      '2032-02-26',
      '2032-02-27',
      '2032-02-28',
      '2032-02-29',
    ]);
    expect(calendarDays('2032-03', '2032-02-25', 31, 0).days).toHaveLength(31);
    expect(calendarDays('2032-02', '2032-02-25', 2, 2).days).toEqual([
      '2032-02-27',
      '2032-02-28',
    ]);
  });
});
