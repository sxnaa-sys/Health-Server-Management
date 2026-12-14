import { describe, expect, it } from 'vitest';
import { biography } from '../catalog/validation.js';
import { manilaDate } from '../auth/policy.js';
import { weekdays } from '../scheduling/rules.js';
import {
  decision,
  proposal,
  proposalsConflict,
  rejection,
  submission,
} from './requests.js';
import { directoryQueries } from './directory.js';

const from = '2028-02-29';
const hours = {
  work: [{ start: 480, end: 960 }],
  breaks: [{ start: 720, end: 780 }],
};
const days = Object.fromEntries(weekdays.map((name) => [name, hours]));
const base = { from, revision: 0, confirmed: true };
const weekly = { ...base, type: 'WEEKLY', until: null, days };
const exception = (type, fields) => ({
  ...base,
  type,
  reason: 'LEAVE',
  ...fields,
});
const partial = exception('PARTIAL_DAY', {
  interval: { start: 480, end: 540 },
});
const full = exception('FULL_DAY', { until: '2028-03-05' });
const replacement = exception('REPLACEMENT', { hours });

describe('Phase 5.5 input contracts', () => {
  it('allows a biography edit and rejects unrelated professional fields', () => {
    expect(
      biography.parse({ biography: 'Synthetic professional text' }),
    ).toEqual({ biography: 'Synthetic professional text' });
    expect(
      biography.safeParse({ biography: null, licenseNumber: 'synthetic' })
        .success,
    ).toBe(false);
    expect(
      biography.safeParse({ biography: 'Synthetic', published: true }).success,
    ).toBe(false);
  });
  it('validates all schedule request types with the shared interval and break limits', () => {
    for (const input of [weekly, partial, full, replacement])
      expect(proposal.safeParse(input).success).toBe(true);
    const invalid = [
      { ...partial, interval: { start: 540, end: 480 } },
      { ...partial, notes: 'Confidential field' },
      { ...full, until: '2029-03-05' },
      {
        ...weekly,
        days: { ...days, mon: { ...hours, breaks: [{ start: 10, end: 20 }] } },
      },
      { ...replacement, hours: { work: [], breaks: [] } },
      { ...weekly, confirmed: false },
      { ...partial, from: '2027-02-29' },
      { ...weekly, doctorId: 'bbbbbbbbbbbbbbbbbbbbbbbb' },
    ];
    for (const input of invalid)
      expect(proposal.safeParse(input).success).toBe(false);
    expect(
      submission.safeParse({ proposal: weekly, reason: ' ' }).success,
    ).toBe(false);
    expect(
      submission.safeParse({ proposal: weekly, reason: 'a'.repeat(501) })
        .success,
    ).toBe(false);
  });
  it('distinguishes incompatible proposals from adjacent and compatible ones', () => {
    expect(proposalsConflict(weekly, { ...weekly, from: '2028-03-10' })).toBe(
      true,
    );
    expect(
      proposalsConflict(
        { ...weekly, until: from },
        { ...weekly, from: '2028-03-01' },
      ),
    ).toBe(false);
    expect(proposalsConflict(weekly, partial)).toBe(false);
    expect(proposalsConflict(partial, full)).toBe(true);
    expect(proposalsConflict(full, partial)).toBe(true);
    expect(
      proposalsConflict(partial, { ...full, acknowledgePartial: true }),
    ).toBe(false);
    expect(proposalsConflict(partial, replacement)).toBe(false);
    expect(proposalsConflict(replacement, replacement)).toBe(true);
    expect(
      proposalsConflict(partial, {
        ...partial,
        interval: { start: 540, end: 600 },
      }),
    ).toBe(false);
  });
  it('requires a confirmed version and an allowlisted reason for rejection', () => {
    expect(decision.safeParse({ version: 0, confirmed: true }).success).toBe(
      true,
    );
    expect(
      decision.safeParse({ version: 0, confirmed: true, proposal: weekly })
        .success,
    ).toBe(false);
    expect(
      rejection.safeParse({ version: 0, confirmed: true, reason: 'OTHER' })
        .success,
    ).toBe(true);
    expect(
      rejection.safeParse({
        version: 0,
        confirmed: true,
        reason: 'private notes',
      }).success,
    ).toBe(false);
  });
  it('rejects unbounded, private and unsupported directory queries', () => {
    expect(
      directoryQueries.services.safeParse({ search: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(
      directoryQueries.services.safeParse({ status: 'INACTIVE' }).success,
    ).toBe(false);
    expect(
      directoryQueries.doctors.safeParse({
        service: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      }).success,
    ).toBe(false);
    expect(directoryQueries.doctors.safeParse({ page: '1000' }).success).toBe(
      false,
    );
    expect(directoryQueries.services.parse({ page: '2' }).page).toBe(2);
  });
  it('uses the Manila midnight boundary independently of the host timezone', () => {
    expect(manilaDate(new Date('2028-02-28T15:59:59Z'))).toBe('2028-02-28');
    expect(manilaDate(new Date('2028-02-28T16:00:00Z'))).toBe(from);
  });
});
