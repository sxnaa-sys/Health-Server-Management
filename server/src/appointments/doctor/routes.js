import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { validateRequest } from '../../validators/request.js';
import { activityQuery } from '../admin/rules.js';
import { availabilityEnabled } from '../availability/service.js';
import { reference } from '../booking/rules.js';
import { AppointmentError } from '../rules.js';
import { appointmentServices } from '../service.js';
import { doctorAppointmentReads } from './reads.js';
import { agendaQuery, directoryQuery, doctorDecisions } from './rules.js';

const root = '/doctor/appointments';
const empty = z.strictObject({});
const referenceParams = z.strictObject({ appointmentId: reference });
const scope = 'appointmentManagement';
const send = (res, status, code) =>
  sendError(res, status, code, 'Appointment operation unavailable.');

export function mountDoctorAppointments(
  router,
  { env, clock, authenticated, limits, record, managementProof },
) {
  if (!availabilityEnabled(env)) return;
  const appointments = appointmentServices(env, { clock });
  const reads = doctorAppointmentReads(env, clock);
  const rate = limits.middleware(scope, () => undefined);
  const role = async (req, res, next) => {
    if (req.principal.role === 'DOCTOR' && req.principal.mfaVerified === true)
      return next();
    await record('AUTHORIZATION_DENIED', req, 'DENIED', req.principal.userId);
    return send(res, 403, 'APPOINTMENT_DENIED');
  };
  const accountRate = async (req, res, next) => {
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
    path,
    work,
    { query = empty, body, appointment = false } = {},
  ) {
    router[body ? 'post' : 'get'](
      root + path,
      ...authenticated,
      role,
      rate,
      validateRequest('query', query),
      ...(appointment ? [validateRequest('params', referenceParams)] : []),
      ...(body
        ? [accountRate, validateRequest('body', body), managementProof]
        : []),
      async (req, res) => {
        try {
          const ctx = { principal: req.principal, requestId: req.requestId };
          const data = await work(ctx, res.locals.validated);
          return res.json({ ok: true, data });
        } catch (error) {
          if (!(error instanceof AppointmentError)) throw error;
          if (error.status === 404)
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
  route('/stats', reads.stats);
  route('/options', reads.options);
  route('', (ctx, { query }) => reads.list(ctx, query), {
    query: directoryQuery,
  });
  route('/calendar', (ctx, { query }) => reads.calendar(ctx, query), {
    query: agendaQuery,
  });
  for (const [operation, suffix] of [
    ['detail', ''],
    ['history', '/history'],
    ['consultation', '/consultation'],
  ])
    route(
      '/:appointmentId' + suffix,
      (ctx, { params, query }) =>
        reads.appointment(ctx, params.appointmentId, operation, query.page),
      {
        appointment: true,
        query: operation === 'history' ? activityQuery : empty,
      },
    );
  for (const [operation, suffix] of [
    ['begin', '/start'],
    ['complete', '/complete'],
    ['noShow', '/no-show'],
  ])
    route(
      '/:appointmentId' + suffix,
      (ctx, { params, body }) =>
        appointments.decideDoctor(ctx, params.appointmentId, operation, body),
      { appointment: true, body: doctorDecisions[operation] },
    );
}
