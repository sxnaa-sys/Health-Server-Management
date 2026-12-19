import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { isDatabaseReady } from './config/database.js';
import { logger as defaultLogger } from './config/logger.js';
import { handleErrors, sendError } from './middleware/errors.js';
import { inspectExportBody } from './reporting/export-request.js';
import { healthRoutes } from './routes/health.js';
import { authCors, authRequestId, requireCsrf } from './auth/http.js';

const clientDist = fileURLToPath(
  new URL('../../client/dist/', import.meta.url),
);

export function createApp({
  production = false,
  serveClient = production,
  isReady = isDatabaseReady,
  logger = defaultLogger,
  auth,
  trustProxy,
  apiRequestLimit = 120,
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(
    helmet({
      strictTransportSecurity: production ? undefined : false,
      contentSecurityPolicy: {
        directives: { upgradeInsecureRequests: production ? [] : null },
      },
    }),
  );
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/auth', authRequestId);
  if (production && auth)
    app.use('/api/auth', (req, res, next) =>
      req.secure
        ? next()
        : sendError(
            res,
            403,
            'SECURE_TRANSPORT_REQUIRED',
            'Use a secure connection.',
          ),
    );
  app.use(
    '/api',
    rateLimit({
      windowMs: 60_000,
      limit: apiRequestLimit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) =>
        sendError(
          res,
          429,
          'RATE_LIMITED',
          'Too many requests. Try again later.',
        ),
    }),
  );
  if (auth)
    app.use(
      '/api/auth',
      authCors(auth.origin),
      auth.sessions,
      requireCsrf(auth.origin),
    );
  app.use('/api', express.json({ limit: '16kb', verify: inspectExportBody }));
  if (auth?.recovery) app.use('/api/auth', auth.recovery);
  if (auth?.login) app.use('/api/auth', auth.login);
  if (auth?.registration) app.use('/api/auth', auth.registration);
  app.use(healthRoutes(isReady));
  app.use('/api', (_req, res) =>
    sendError(res, 404, 'NOT_FOUND', 'The API route was not found.'),
  );
  if (serveClient) {
    app.use(express.static(clientDist));
    app.get('/{*page}', (req, res, next) => {
      if (req.path.startsWith('/assets/') || !req.accepts('html'))
        return next();
      if (
        /^\/(?:patient|doctor|admin|login|register|staff|verify-account|forgot-password|reset-password)(?:\/|$)/.test(
          req.path,
        )
      )
        res.set('Cache-Control', 'no-store');
      return res.sendFile('index.html', { root: clientDist });
    });
  }
  app.use((_req, res) =>
    sendError(res, 404, 'NOT_FOUND', 'The route was not found.'),
  );
  app.use(handleErrors(logger));
  return app;
}
