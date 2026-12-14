import { describe, expect, it } from 'vitest';
import en from '../../../locales/en.json';
import fil from '../../../locales/fil.json';
import { allowedActions, localClock, minutes } from './shared.js';

describe('Administrator appointment presentation', () => {
  it('keeps elapsed pending requests visible without exposing approval', () => {
    expect(
      allowedActions({ status: 'PENDING_APPROVAL', started: true }),
    ).toEqual(['reject', 'cancel']);
    expect(
      allowedActions({
        status: 'PENDING_APPROVAL',
        approvalIssue: 'APPOINTMENT_REQUESTER_UNAVAILABLE',
      }),
    ).toEqual(['reject', 'cancel']);
  });

  it('restricts no-show and review controls to relevant confirmed records', () => {
    expect(
      allowedActions({
        status: 'CONFIRMED',
        started: true,
        elapsed: true,
        reviewRequired: true,
      }),
    ).toEqual(['reschedule', 'resolve', 'noShow']);
    for (const status of [
      'COMPLETED',
      'REJECTED',
      'CANCELLED',
      'IN_PROGRESS',
      'NO_SHOW',
    ])
      expect(
        allowedActions({ status, elapsed: true, reviewRequired: true }),
      ).toEqual([]);
  });

  it('calibrates proposed local times to Manila regardless of the browser timezone', () => {
    expect(localClock('2026-12-30T16:15:00Z')).toBe('00:15');
    expect(minutes('08:45')).toBe(525);
  });

  it('maintains parallel English and Filipino appointment keys', () => {
    function paths(value, prefix = '') {
      return Object.entries(value)
        .flatMap(([key, child]) =>
          typeof child === 'string'
            ? [prefix + key]
            : paths(child, prefix + key + '.'),
        )
        .sort();
    }
    expect(paths(en.adminAppointments)).toEqual(paths(fil.adminAppointments));
    expect(paths(en.patientBooking.decisionReasons)).toEqual(
      paths(fil.patientBooking.decisionReasons),
    );
  });
});
