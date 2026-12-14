import { describe, expect, it } from 'vitest';
import {
  adminDecisions,
  calendarBounds,
  commandDigest,
  listQuery,
} from './rules.js';

const base = {
  confirmed: true,
  version: 1,
  key: '61771fcc-28c1-40bf-baa8-69e78046a185',
};
const doctorId = '507f1f77bcf86cd799439011';

describe('Administrator appointment commands', () => {
  it('keeps approval on the original interval and rejects mass assignment', () => {
    expect(
      adminDecisions.approve.safeParse({ ...base, doctorId }).success,
    ).toBe(true);
    expect(
      adminDecisions.approve.safeParse({
        ...base,
        doctorId,
        scheduled: { date: '2032-02-29', startMinute: 480 },
      }).success,
    ).toBe(false);
    expect(
      adminDecisions.approve.safeParse({
        ...base,
        doctorId,
        status: 'CONFIRMED',
      }).success,
    ).toBe(false);
    expect(
      adminDecisions.approve.safeParse({
        ...base,
        doctorId,
        alternative: { confirmed: false, reason: 'OTHER' },
      }).success,
    ).toBe(false);
    expect(
      adminDecisions.approve.safeParse({
        ...base,
        doctorId,
        alternative: { confirmed: true, reason: 'unknown' },
      }).success,
    ).toBe(false);
  });

  it('uses structured Patient reasons and keeps private notes separate', () => {
    expect(
      adminDecisions.reject.safeParse({
        ...base,
        publicReason: 'REQUEST_INCOMPLETE',
        notes: 'Synthetic',
      }).success,
    ).toBe(true);
    expect(
      adminDecisions.cancel.safeParse({
        ...base,
        publicReason: 'Private free text',
      }).success,
    ).toBe(false);
    expect(adminDecisions.resolve.safeParse({ ...base }).success).toBe(false);
  });

  it('scopes the normalized request digest to the operation and version', () => {
    const data = adminDecisions.approve.parse({
      ...base,
      doctorId,
      notes: ' Synthetic ',
    });
    expect(commandDigest('approve', data)).toBe(
      commandDigest(
        'approve',
        adminDecisions.approve.parse({ doctorId, ...base, notes: 'Synthetic' }),
      ),
    );
    expect(commandDigest('approve', data)).not.toBe(
      commandDigest('reschedule', data),
    );
    expect(commandDigest('approve', data)).not.toBe(
      commandDigest('approve', { ...data, version: 2 }),
    );
  });

  it('validates date bounds, search and pagination without accepting raw filters', () => {
    expect(
      listQuery.parse({ search: '  Manito Fixture  ', page: '50' }),
    ).toMatchObject({ search: 'Manito Fixture', page: 50, group: 'all' });
    for (const input of [
      { page: '51' },
      { search: '(.*)' },
      { status: { $ne: '' } },
      { from: '2032-04-10', until: '2032-04-01' },
      { from: '2031-04-10', until: '2032-04-30' },
    ]) {
      expect(listQuery.safeParse(input).success).toBe(false);
    }
  });

  it('groups Monday to Sunday across month and year boundaries', () => {
    expect(calendarBounds('2027-01-01', 'weekly')).toEqual({
      from: '2026-12-28',
      until: '2027-01-03',
    });
    expect(calendarBounds('2032-02-29', 'daily')).toEqual({
      from: '2032-02-29',
      until: '2032-02-29',
    });
  });
});
