import { describe, expect, it } from 'vitest';
import {
  bookingDigest,
  bookingSubmission,
  listQuery,
  groups,
} from './rules.js';
import { actions, decisions } from '../rules.js';

const input = {
  patientId: '507f1f77bcf86cd799439011',
  serviceRef: 'ad066040-e866-4b9d-a088-9953e2d4a179',
  key: '61771fcc-28c1-40bf-baa8-69e78046a185',
  requested: { date: '2032-02-29', startMinute: 495 },
  expectedDurationMinutes: 35,
  pendingApprovalAcknowledged: true,
};
describe('appointment booking transport', () => {
  it('requires acknowledgement and rejects protected or malformed input', () => {
    expect(bookingSubmission.safeParse(input).success).toBe(true);
    for (const patch of [
      { pendingApprovalAcknowledged: false },
      { expectedDurationMinutes: 0 },
      { doctorId: input.patientId },
      { reason: '<script>' },
      { status: 'CONFIRMED' },
    ])
      expect(bookingSubmission.safeParse({ ...input, ...patch }).success).toBe(
        false,
      );
  });

  it('normalizes equivalent retries and includes the reviewed duration in the digest', () => {
    const first = bookingSubmission.parse({
      ...input,
      reason: '  Cafe\u0301  ',
    });
    const second = bookingSubmission.parse({ ...input, reason: 'Café' });
    expect(bookingDigest(first)).toBe(bookingDigest(second));
    expect(bookingDigest({ ...first, expectedDurationMinutes: 45 })).not.toBe(
      bookingDigest(second),
    );
  });

  it('bounds pagination and permits withdrawal only from pending approval', () => {
    expect(listQuery.parse({ patientId: input.patientId }).page).toBe(1);
    expect(
      listQuery.safeParse({ patientId: input.patientId, page: '51' }).success,
    ).toBe(false);
    expect(groups.active).toContain('IN_PROGRESS');
    expect(groups.history).toContain('NO_SHOW');
    expect(actions.withdraw).toMatchObject({
      from: ['PENDING_APPROVAL'],
      to: 'CANCELLED',
      roles: ['PATIENT', 'GUARDIAN'],
      event: 'APPOINTMENT_CANCELLED',
    });
    expect(
      decisions.withdraw.safeParse({ version: 1, confirmed: true, reason: '' })
        .success,
    ).toBe(false);
  });
});
