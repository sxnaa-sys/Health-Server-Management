import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { agendaQuery, directoryQuery, doctorDecisions } from './rules.js';
import { calendarBounds, commandDigest } from '../admin/rules.js';

describe('Doctor appointment request validation', () => {
  it('scopes directory inputs to assigned states and bounded plain queries', () => {
    expect(directoryQuery.parse({})).toEqual({ sort: 'recent', page: 1 });
    for (const fields of [
      { doctorId: '012345678901234567890123' },
      { status: 'PENDING_APPROVAL' },
      { page: '51' },
      { from: '2026-12-29', until: '2026-12-12' },
      { from: '2026-01-01', until: '2027-02-01' },
      { search: '.*(x)' },
      { search: { $exists: true } },
    ])
      expect(directoryQuery.safeParse(fields).success).toBe(false);
    expect(
      directoryQuery.parse({
        search: '  Niña Abad ',
        status: 'IN_PROGRESS',
        page: '2',
      }),
    ).toMatchObject({ search: 'Niña Abad', status: 'IN_PROGRESS', page: 2 });
  });

  it('uses Monday–Sunday across months and rejects invalid calendar dates', () => {
    const agenda = agendaQuery.parse({ date: '2027-01-01', view: 'weekly' });
    expect(calendarBounds(agenda.date, agenda.view)).toEqual({
      from: '2026-12-28',
      until: '2027-01-03',
    });
    expect(agendaQuery.safeParse({ date: '2027-02-29' }).success).toBe(false);
    expect(
      agendaQuery.safeParse({ date: '2027-02-28', from: '2025-01-01' }).success,
    ).toBe(false);
  });

  it('requires version, acknowledgement and normalized keys and rejects protected assertions', () => {
    const key = randomUUID();
    const good = { key: key.toUpperCase(), version: 2, confirmed: true };
    expect(doctorDecisions.begin.parse(good)).toEqual({ ...good, key });
    for (const protectedField of [
      'doctorId',
      'patientId',
      'startedAt',
      'consultationId',
      'reviewResolved',
      'status',
    ])
      expect(
        doctorDecisions.begin.safeParse({ ...good, [protectedField]: true })
          .success,
      ).toBe(false);
    expect(
      doctorDecisions.complete.safeParse({ ...good, finalized: true }).success,
    ).toBe(false);
    expect(
      doctorDecisions.complete.safeParse({ ...good, confirmed: false }).success,
    ).toBe(false);
    expect(
      doctorDecisions.noShow.safeParse({ ...good, reason: ' ' }).success,
    ).toBe(false);
    expect(
      doctorDecisions.noShow.parse({ ...good, reason: ' Patient absent ' })
        .reason,
    ).toBe('Patient absent');
    expect(commandDigest('begin', doctorDecisions.begin.parse(good))).not.toBe(
      commandDigest('complete', doctorDecisions.complete.parse(good)),
    );
  });
});
