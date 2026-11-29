import { z } from 'zod';
import { API_TIMEOUT_MS } from '../app/config.js';

const envelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ status: z.string() }) }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string() }) }),
]);

export async function requestStatus(path, signal) {
  const response = await fetch(path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)]),
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const result = envelope.parse(await response.json());
  if (response.ok && result.ok) return result.data.status;
  if (
    response.status === 503 &&
    !result.ok &&
    result.error.code === 'DATABASE_UNAVAILABLE'
  ) {
    return 'notReady';
  }
  throw new Error('Unexpected status response');
}
