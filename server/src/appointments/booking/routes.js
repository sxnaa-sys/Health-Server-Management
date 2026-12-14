import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import {
  availabilityDatabaseAllowed,
  availabilityEnabled,
} from '../availability/service.js';
import { appointmentServices } from '../service.js';
import { AppointmentError, decisions } from '../rules.js';
import { bookingReads } from './reads.js';
import {
  bookingSubmission,
  listQuery,
  profileQuery,
  reference,
} from './rules.js';

const root = '/patient/appointments';
const empty = z.strictObject({});
const params = z.strictObject({ appointmentId: reference });
const withdrawal = decisions.withdraw.extend(profileQuery.shape);
const scope = 'appointmentBooking';
const error = (res, status, code) =>
  sendError(res, status, code, 'Appointment operation unavailable.');

export function mountBooking(
  router,
  { env, clock, authenticated, limits, record },
) {
  if (!availabilityEnabled(env)) return;
  const booking = appointmentServices(env, { clock });
  const reads = bookingReads(env, clock);
  const ipLimit = limits.middleware(scope, () => undefined);
  const guard = async (req, res, next) => {
    if (req.principal.role !== 'PATIENT') {
      await record('AUTHORIZATION_DENIED', req, 'DENIED', req.principal.userId);
      return error(res, 403, 'APPOINTMENT_DENIED');
    }
    if (!availabilityDatabaseAllowed(env, mongoose.connection.db))
      return error(res, 503, 'APPOINTMENTS_UNAVAILABLE');
    next();
  };
  const writeLimit = async (req, res, next) => {
    try {
      const rate = await limits.forBinding(scope, req.principal.userId);
      if (rate.allowed) return next();
      res.set('Retry-After', String(rate.retryAfter));
      return error(res, 429, 'RATE_LIMIT_EXCEEDED');
    } catch {
      return error(res, 503, 'APPOINTMENTS_UNAVAILABLE');
    }
  };
  function route(
    method,
    path,
    { query = empty, body, reference = false },
    work,
  ) {
    router[method](
      root + path,
      ...authenticated,
      guard,
      ipLimit,
      ...(reference ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body ? [writeLimit, validateRequest('body', body)] : []),
      async (req, res) => {
        try {
          const ctx = { principal: req.principal, requestId: req.requestId };
          const data = await work(ctx, res.locals.validated);
          return res.json({ ok: true, data });
        } catch (failure) {
          if (!(failure instanceof AppointmentError)) throw failure;
          if (
            ['APPOINTMENT_DENIED', 'APPOINTMENT_NOT_FOUND'].includes(
              failure.code,
            )
          )
            await record(
              'AUTHORIZATION_DENIED',
              req,
              'DENIED',
              req.principal.userId,
            );
          return error(res, failure.status, failure.code);
        }
      },
    );
  }
  route('get', '/booking-options', {}, () => ({
    maxDays: env.APPOINTMENT_AVAILABILITY_MAX_DAYS,
  }));
  route('get', '', { query: listQuery }, (ctx, { query }) =>
    reads.list(ctx, query),
  );
  route('post', '', { body: bookingSubmission }, (ctx, { body }) =>
    booking.submitBooking(ctx, body),
  );
  route(
    'get',
    '/:appointmentId',
    { query: profileQuery, reference: true },
    (ctx, { query, params }) => reads.detail(ctx, query, params.appointmentId),
  );
  route(
    'post',
    '/:appointmentId/withdraw',
    { body: withdrawal, reference: true },
    (ctx, { body: { patientId, ...decision }, params }) =>
      booking.decide(
        { ...ctx, patientId },
        params.appointmentId,
        'withdraw',
        decision,
      ),
  );
}
