import { describe, expect, it } from 'vitest';
import { deliveryState, manilaRange } from './admin.js';
import { disclosureVersion, managementEnabled } from './config.js';
import { verifiedContactBinding } from '../authorization.js';
import { NotificationPermission } from '../models.js';

const now = new Date('2026-12-14T16:00:00Z');

describe('notification management contracts', () => {
  it('defaults to 30 Manila calendar days after local midnight', () => {
    const range = manilaRange({}, now);
    expect(range.from).toBe('2026-11-16');
    expect(range.until).toBe('2026-12-15');
    expect(range.end.toISOString()).toBe('2026-12-15T16:00:00.000Z');
    expect(+range.end - +range.start).toBe(30 * 86_400_000);
  });
  it('allows an inclusive one-day range and rejects reversed or over-limit dates', () => {
    const range = manilaRange(
      { from: '2026-12-15', until: '2026-12-15' },
      now,
      2,
    );
    expect(range.start.toISOString()).toBe('2026-12-14T16:00:00.000Z');
    expect(() =>
      manilaRange({ from: '2026-12-16', until: '2026-12-15' }, now),
    ).toThrow();
    expect(() =>
      manilaRange({ from: '2026-12-10', until: '2026-12-15' }, now, 2),
    ).toThrow();
  });
  it('counts a failure with a due instant only in the scheduled retry category', () => {
    expect(deliveryState({ status: 'FAILED', nextAttemptAt: now })).toBe(
      'RETRY_SCHEDULED',
    );
    expect(deliveryState({ status: 'FAILED' })).toBe('FAILED');
    expect(deliveryState({ status: 'SUPPRESSED' })).toBe('SUPPRESSED');
  });
  it('keeps the portal opt-in independent from simulated execution', () => {
    expect(managementEnabled({ NOTIFICATION_SMS_MODE: 'simulation' })).toBe(
      false,
    );
    expect(managementEnabled({ NOTIFICATION_MANAGEMENT_ENABLED: 'true' })).toBe(
      true,
    );
  });
  it('binds explicit permission to the verified simulated destination revision', () => {
    const account = {
      _id: '111111111111111111111111',
      mobileNumber: '+639840001234',
      mobileVerifiedAt: new Date(+now - 100),
      mobileVerificationProvider: 'simulation',
    };
    const options = { now, secret: 'synthetic test binding key' };
    const binding = verifiedContactBinding(account, options);
    expect(binding).toMatch(/^[a-f0-9]{64}$/);
    expect(
      verifiedContactBinding({ ...account, mobileVerifiedAt: now }, options),
    ).not.toBe(binding);
    expect(
      verifiedContactBinding(
        { ...account, mobileVerificationProvider: 'twilio' },
        options,
      ),
    ).toBeUndefined();
  });
  it('requires a disclosure and contact binding for an account-wide grant', async () => {
    const base = {
      recipientId: '111111111111111111111111',
      channel: 'SMS',
      decision: 'GRANTED',
      provenance: 'SYNTHETIC_RECIPIENT',
      recordedAt: now,
    };
    await expect(new NotificationPermission(base).validate()).rejects.toThrow();
    await expect(
      new NotificationPermission({
        ...base,
        disclosureVersion,
        contactBinding: 'a'.repeat(64),
      }).validate(),
    ).resolves.toBeUndefined();
  });
});
