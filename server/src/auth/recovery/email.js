import { createHmac, randomBytes } from 'node:crypto';

export const emailTokenPattern = /^[A-Za-z0-9_-]{43}$/;

// The loopback adapter is process-local and delivers only to the context
// identified by the opaque browser-session ID.
export function createEmailSimulation({ env, clock = Date.now }) {
  if (env.AUTH_EMAIL_MODE !== 'simulation') return undefined;
  const messages = new Map();
  return {
    digest(token, purpose, sessionId) {
      return createHmac('sha256', env.AUTH_EMAIL_KEY)
        .update(JSON.stringify([purpose, sessionId, token]))
        .digest('base64url');
    },
    create(sessionId, route, ttl) {
      for (const [key, value] of messages)
        if (value.expiresAt <= clock()) messages.delete(key);
      if (messages.size >= 256) messages.delete(messages.keys().next().value);
      const token = randomBytes(32).toString('base64url');
      const expiresAt = clock() + ttl;
      messages.set(sessionId + route, {
        href: env.CLIENT_URL + route + '#token=' + token,
        expiresAt,
      });
      return { token, expiresAt };
    },
    read(sessionId, route) {
      const message = messages.get(sessionId + route);
      if (message?.expiresAt > clock()) return message;
    },
    consume(sessionId, route) {
      const key = sessionId + route;
      const current = messages.get(key);
      if (!current || current.expiresAt <= clock()) return false;
      return messages.delete(key);
    },
    clear(sessionId, route) {
      messages.delete(sessionId + route);
    },
  };
}
