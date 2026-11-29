import { describe, expect, it } from 'vitest';
import { createSmsProvider } from './sms.js';

describe('simulated SMS', () => {
  it('returns unique simulated receipts without echoing the contact or message', async () => {
    const sms = createSmsProvider('simulation');
    const input = {
      to: '+15550100000',
      body: 'Synthetic appointment reminder',
    };
    const first = await sms.send(input);
    const second = await sms.send(input);
    expect(first).toEqual({
      provider: 'simulation',
      status: 'simulated',
      id: expect.any(String),
    });
    expect(first.id).not.toBe(second.id);
  });

  it('rejects live mode during Phase 1', () => {
    expect(() => createSmsProvider('twilio')).toThrow(
      'SMS provider is unavailable',
    );
  });
});
