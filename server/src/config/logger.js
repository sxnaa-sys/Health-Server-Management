import pino from 'pino';

// Callers log fixed events and allowlisted metadata only.
export const logger = pino({
  level: 'info',
  redact: {
    paths: [
      'req',
      'request',
      'res',
      'response',
      'err',
      'error',
      'headers',
      'body',
      'password',
      'cookie',
      'authorization',
      'MONGODB_URI',
      'uri',
    ],
    remove: true,
  },
});
