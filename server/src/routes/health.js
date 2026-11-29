import { Router } from 'express';
import { z } from 'zod';
import { API_PATHS } from '@manito/shared';
import { sendError } from '../middleware/errors.js';
import { validateRequest } from '../validators/request.js';

export function healthRoutes(isReady) {
  const router = Router();
  const validateQuery = validateRequest('query', z.strictObject({}));

  router.get(API_PATHS.health, validateQuery, (_req, res) => {
    res.json({ ok: true, data: { status: 'operational' } });
  });

  router.get(API_PATHS.ready, validateQuery, async (_req, res) => {
    if (!(await isReady())) {
      return sendError(
        res,
        503,
        'DATABASE_UNAVAILABLE',
        'The database is unavailable.',
      );
    }
    return res.json({ ok: true, data: { status: 'ready' } });
  });
  return router;
}
