import { randomUUID } from 'node:crypto';

/** Providers implement send({ to, body }) and return a provider-specific receipt. */
export function createSmsProvider(mode) {
  if (mode !== 'simulation') throw new Error('SMS provider is unavailable');
  return {
    async send() {
      return { id: randomUUID(), provider: 'simulation', status: 'simulated' };
    },
  };
}
