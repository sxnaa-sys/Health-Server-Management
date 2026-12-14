import mongoose from 'mongoose';
import { z } from 'zod';
import { objectId } from '../auth/validation.js';
import { permits } from '../auth/guardian/permissions.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { validateRequest } from '../validators/request.js';
import { sendError } from '../middleware/errors.js';
import { DoctorProfile } from '../auth/models.js';
import { scheduleReadiness } from './indexes.js';
import {
  calendarInput,
  date,
  rangeDays,
  cancellationInput,
  exceptionInput,
  reviewInput,
  weeklyInput,
} from './rules.js';
import {
  activity,
  availability,
  dailyAvailability,
  dailyQuery,
  directory,
  directoryQuery,
  exceptionDetail,
  exceptionImpact,
  exceptionHistory,
  pageQuery,
  scheduleHistory,
} from './queries.js';
import {
  cancelException,
  createException,
  createSchedule,
  reviewSchedule,
  scheduleAudit,
  ScheduleError,
} from './service.js';

const empty = z.strictObject({});
const doctor = z.strictObject({ id: objectId });
const exception = doctor.extend({ exception: objectId });
const fail = (res, status, code) =>
  sendError(res, status, code, 'Doctor scheduling operation unavailable.');

export function mountScheduling(router, { authenticated, env, clock }) {
  if (env.STAFF_MFA_ENABLED !== 'true' || !staffWorkflowEnvironment(env))
    return;
  const base = '/admin/schedules';
  const ctx = (req) => ({
    principal: req.principal,
    requestId: req.requestId,
    clock,
  });
  const authorize = (audit) => async (req, res, next) => {
    if (!permits(req.principal, audit ? 'catalog:audit' : 'schedule:manage')) {
      await scheduleAudit(ctx(req), 'SCHEDULE_ACCESS_DENIED');
      return fail(res, 403, 'ACCESS_DENIED');
    }
    if (!req.principal.mfaVerified) return fail(res, 403, 'MFA_REQUIRED');
    next();
  };
  const readiness = () =>
    scheduleReadiness(mongoose.connection.db).catch(() => ({ ready: false }));
  function route(
    method,
    path,
    work,
    { params, query = empty, body, audit = false } = {},
  ) {
    router[method](
      base + path,
      ...authenticated,
      authorize(audit),
      ...(params ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body ? [validateRequest('body', body)] : []),
      async (req, res) => {
        const input = res.locals.validated;
        if (body && !(await readiness()).ready)
          return fail(res, 503, 'SCHEDULE_INDEXES_REQUIRED');
        try {
          if (
            params &&
            !(await DoctorProfile.exists({ _id: input.params.id }).maxTimeMS(
              4000,
            ))
          )
            return fail(res, 404, 'SCHEDULE_NOT_FOUND');
          const data = await work(input, ctx(req));
          return data
            ? res.json({ ok: true, data })
            : fail(res, 404, 'SCHEDULE_NOT_FOUND');
        } catch (error) {
          if (error instanceof ScheduleError)
            return fail(res, error.status, error.code);
          throw error;
        }
      },
    );
  }

  route('get', '', ({ query }) => directory(query), { query: directoryQuery });
  route('get', '/readiness', async () => ({
    ready: (await readiness()).ready,
  }));
  route('get', '/daily', ({ query }) => dailyAvailability(query), {
    query: dailyQuery,
  });
  route(
    'get',
    '/:id/calendar',
    ({ params, query }) => availability(params.id, query),
    { params: doctor, query: calendarInput },
  );
  route(
    'get',
    '/:id/weekly',
    ({ params, query }) => scheduleHistory(params.id, query.page),
    { params: doctor, query: pageQuery },
  );
  route(
    'post',
    '/:id/weekly',
    ({ params, body }, ctx) => createSchedule(ctx, params.id, body),
    { params: doctor, body: weeklyInput },
  );
  route(
    'get',
    '/:id/exception-impact',
    ({ params, query }) => exceptionImpact(params.id, query.from, query.until),
    {
      params: doctor,
      query: z
        .strictObject({ from: date, until: date })
        .refine(
          ({ from, until }) =>
            rangeDays(from, until) >= 1 && rangeDays(from, until) <= 366,
        ),
    },
  );
  route(
    'get',
    '/:id/exceptions',
    ({ params, query }) => exceptionHistory(params.id, query.page),
    { params: doctor, query: pageQuery },
  );
  route(
    'get',
    '/:id/exceptions/:exception',
    ({ params }) => exceptionDetail(params.id, params.exception),
    { params: exception },
  );
  route(
    'post',
    '/:id/exceptions',
    ({ params, body }, ctx) => createException(ctx, params.id, body),
    { params: doctor, body: exceptionInput },
  );
  route(
    'post',
    '/:id/exceptions/:exception/cancel',
    ({ params, body }, ctx) =>
      cancelException(ctx, params.id, params.exception, body),
    { params: exception, body: cancellationInput },
  );
  route(
    'post',
    '/:id/review',
    ({ params, body }, ctx) => reviewSchedule(ctx, params.id, body),
    { params: doctor, body: reviewInput },
  );
  route(
    'get',
    '/:id/activity',
    ({ params, query }) => activity(params.id, query.page),
    { params: doctor, query: pageQuery, audit: true },
  );
}
