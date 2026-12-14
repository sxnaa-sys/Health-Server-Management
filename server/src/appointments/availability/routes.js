import mongoose from 'mongoose';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { AppointmentError } from '../rules.js';
import { dailyQuery, datesQuery } from './rules.js';
import {
  appointmentAvailability,
  availabilityDatabaseAllowed,
  availabilityEnabled,
} from './service.js';

const scope = 'appointmentAvailability';
const send = (res, status, code) =>
  sendError(res, status, code, 'Appointment availability is unavailable.');

export function mountAppointmentAvailability(
  router,
  { authenticated, env, clock, limits, record },
) {
  if (!availabilityEnabled(env)) return;
  const availability = appointmentAvailability(env, { clock });
  const rate = limits.middleware(scope, () => undefined);
  for (const [path, query] of [
    ['dates', datesQuery],
    ['daily', dailyQuery],
  ]) {
    router.get(
      '/patient/appointments/availability/' + path,
      ...authenticated,
      async (req, res, next) => {
        if (req.principal.role !== 'PATIENT') {
          await record(
            'AUTHORIZATION_DENIED',
            req,
            'DENIED',
            req.principal.userId,
          );
          return send(res, 403, 'APPOINTMENT_DENIED');
        }
        if (!availabilityDatabaseAllowed(env, mongoose.connection.db))
          return send(res, 503, 'AVAILABILITY_UNAVAILABLE');
        next();
      },
      rate,
      async (req, res, next) => {
        try {
          const result = await limits.forBinding(scope, req.principal.userId);
          if (result.allowed) return next();
          res.set('Retry-After', String(result.retryAfter));
          return send(res, 429, 'RATE_LIMIT_EXCEEDED');
        } catch {
          return send(res, 503, 'AVAILABILITY_RETRY');
        }
      },
      validateRequest('query', query),
      async (req, res) => {
        try {
          const data = await availability[path](
            { principal: req.principal, requestId: req.requestId },
            res.locals.validated.query,
          );
          return res.json({ ok: true, data });
        } catch (error) {
          if (!(error instanceof AppointmentError)) throw error;
          if (
            ['APPOINTMENT_NOT_FOUND', 'APPOINTMENT_DENIED'].includes(error.code)
          )
            await record(
              'AUTHORIZATION_DENIED',
              req,
              'DENIED',
              req.principal.userId,
            );
          return send(res, error.status, error.code);
        }
      },
    );
  }
}
