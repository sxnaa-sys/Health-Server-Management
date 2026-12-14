import mongoose from 'mongoose';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import {
  availabilityDatabaseAllowed,
  availabilityEnabled,
} from '../availability/service.js';
import { reference } from '../booking/rules.js';
import { AppointmentError } from '../rules.js';
import { appointmentServices } from '../service.js';
import { managementReads } from './reads.js';
import {
  activityQuery,
  adminDecisions,
  calendarQuery,
  candidateQuery,
  listQuery,
} from './rules.js';

const root = '/admin/appointments';
const empty = z.strictObject({});
const params = z.strictObject({ appointmentId: reference });
const scope = 'appointmentManagement';
const send = (res, status, code) =>
  sendError(res, status, code, 'Appointment management unavailable.');

export function mountAppointmentManagement(
  router,
  { env, clock, authenticated, limits, record, managementProof },
) {
  if (!availabilityEnabled(env)) return;
  const reads = managementReads(env, clock);
  const booking = appointmentServices(env, { clock });
  const rate = limits.middleware(scope, () => undefined);
  const guard = async (req, res, next) => {
    if (req.principal.role !== 'ADMIN' || req.principal.mfaVerified !== true) {
      await record('AUTHORIZATION_DENIED', req, 'DENIED', req.principal.userId);
      return send(res, 403, 'APPOINTMENT_DENIED');
    }
    if (!availabilityDatabaseAllowed(env, mongoose.connection.db))
      return send(res, 503, 'APPOINTMENTS_UNAVAILABLE');
    next();
  };
  const writeRate = async (req, res, next) => {
    try {
      const result = await limits.forBinding(scope, req.principal.userId);
      if (result.allowed) return next();
      res.set('Retry-After', String(result.retryAfter));
      return send(res, 429, 'RATE_LIMIT_EXCEEDED');
    } catch {
      return send(res, 503, 'APPOINTMENTS_UNAVAILABLE');
    }
  };
  function route(
    method,
    path,
    { query = empty, body, appointment = false },
    work,
  ) {
    router[method](
      root + path,
      ...authenticated,
      guard,
      rate,
      ...(appointment ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body
        ? [writeRate, validateRequest('body', body), managementProof]
        : []),
      async (req, res) => {
        try {
          const ctx = { principal: req.principal, requestId: req.requestId };
          return res.json({
            ok: true,
            data: await work(ctx, res.locals.validated),
          });
        } catch (error) {
          if (!(error instanceof AppointmentError)) throw error;
          return send(res, error.status, error.code);
        }
      },
    );
  }
  route('get', '/stats', {}, (ctx) => reads.stats(ctx));
  route('get', '/options', {}, (ctx) => reads.options(ctx));
  route('get', '', { query: listQuery }, (ctx, { query }) =>
    reads.list(ctx, query),
  );
  route('get', '/calendar', { query: calendarQuery }, (ctx, { query }) =>
    reads.calendar(ctx, query),
  );
  for (const [operation, query] of Object.entries({
    detail: empty,
    candidates: candidateQuery,
    activity: activityQuery,
  })) {
    route(
      'get',
      '/:appointmentId' + (operation === 'detail' ? '' : '/' + operation),
      { appointment: true, query },
      (ctx, { params, query }) =>
        reads.appointment(ctx, params.appointmentId, operation, query),
    );
  }
  for (const [operation, body] of Object.entries(adminDecisions)) {
    const path = operation === 'noShow' ? 'no-show' : operation;
    route(
      'post',
      '/:appointmentId/' + path,
      { appointment: true, body },
      (ctx, { params, body }) =>
        booking.decideAdmin(ctx, params.appointmentId, operation, body),
    );
  }
}
