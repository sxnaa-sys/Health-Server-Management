import mongoose from 'mongoose';
import { z } from 'zod';
import { DoctorProfile } from '../auth/models.js';
import { permits } from '../auth/guardian/permissions.js';
import { authorizePatientContext } from '../auth/guardian/routes.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { objectId } from '../auth/validation.js';
import { catalogReadiness } from '../catalog/indexes.js';
import { paging } from '../catalog/doctor-directory.js';
import { updateBiography } from '../catalog/service.js';
import { biography } from '../catalog/validation.js';
import { sendError } from '../middleware/errors.js';
import { scheduleReadiness } from '../scheduling/indexes.js';
import { availability, scheduleHistory } from '../scheduling/queries.js';
import { calendarInput, shiftDay } from '../scheduling/rules.js';
import { ScheduleError } from '../scheduling/service.js';
import { manilaDate } from '../auth/policy.js';
import { validateRequest } from '../validators/request.js';
import { directoryQueries, directoryRead } from './directory.js';
import { ownAssignments, ownProfile } from './doctor.js';
import { directoryReadiness, requestReadiness } from './indexes.js';
import {
  availabilityAudit,
  checkProposal,
  decision,
  decideRequest,
  rejection,
  requestDetail,
  requestList,
  requestQuery,
  submission,
  submitRequest,
} from './requests.js';

const empty = z.strictObject({});
const idParam = z.strictObject({ id: objectId });
const directoryRef = z.strictObject({ ref: z.uuid() });
const pageQuery = z.strictObject(paging);
const send = (res, status, code) =>
  sendError(res, status, code, 'Service access unavailable.');
const unavailable = (code, status) => {
  throw new ScheduleError(code, status);
};
const withoutService = calendarInput.safeExtend({
  service: z.never().optional(),
});

export function mountServiceAccess(router, { authenticated, env, clock }) {
  if (env.STAFF_MFA_ENABLED !== 'true' || !staffWorkflowEnvironment(env))
    return;
  const pilot = env.GUARDIAN_REVIEW_ENABLED === 'true';
  const context = (req) => ({
    principal: req.principal,
    requestId: req.requestId,
    clock,
  });
  const db = () => mongoose.connection.db;
  async function ready(check, flag, code) {
    const result = await check(db()).catch(() => undefined);
    if (result?.[flag] !== true) unavailable(code, 503);
  }
  function route(
    method,
    path,
    permission,
    work,
    { query = empty, params, body } = {},
  ) {
    router[method](
      path,
      ...authenticated,
      async (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!permits(req.principal, permission)) {
          await availabilityAudit(context(req), 'ACCESS_DENIED');
          return send(res, 403, 'ACCESS_DENIED');
        }
        if (req.principal.role !== 'PATIENT' && !req.principal.mfaVerified)
          return send(res, 403, 'MFA_REQUIRED');
        next();
      },
      ...(params ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body ? [validateRequest('body', body)] : []),
      async (req, res) => {
        try {
          const data = await work(res.locals.validated, context(req));
          return data
            ? res.json({ ok: true, data })
            : send(res, 404, 'SCHEDULE_NOT_FOUND');
        } catch (error) {
          if (error instanceof ScheduleError)
            return send(res, error.status, error.code);
          const status = {
            ACCESS_DENIED: 403,
            PROFILE_INCOMPLETE: 409,
            CONFLICT: 409,
            CATALOG_UNAVAILABLE: 404,
            INVALID_INPUT: 400,
          }[error.code];
          if (status) return send(res, status, error.code);
          throw error;
        }
      },
    );
  }
  async function doctor(ctx) {
    const profile = await DoctorProfile.findOne({
      accountId: ctx.principal.userId,
    })
      .select('_id')
      .maxTimeMS(4000)
      .lean();
    if (!profile) unavailable('PROFILE_INCOMPLETE', 404);
    return profile;
  }
  const own = (method, path, work, options) =>
    route(method, '/doctor/' + path, 'doctor:own-profile', work, options);
  own('get', 'professional-profile', (_, ctx) =>
    ownProfile(ctx.principal.userId),
  );
  own(
    'post',
    'professional-profile',
    async ({ body: { version, ...input } }, ctx) => {
      await ready(
        catalogReadiness,
        'doctorWritesReady',
        'CATALOG_INDEXES_REQUIRED',
      );
      await updateBiography(
        { ...ctx, expectedVersion: version },
        String((await doctor(ctx))._id),
        input,
      );
      return ownProfile(ctx.principal.userId);
    },
    { body: biography.extend({ version: z.int().nonnegative() }) },
  );
  own(
    'get',
    'schedule',
    async ({ query }, ctx) => {
      const result = await availability(String((await doctor(ctx))._id), query);
      const { eligibility, scheduleRevision, scheduleReviewRequired } =
        result.doctor;
      const successor = await scheduleHistory(result.doctor._id, 1);
      return {
        dates: result.dates,
        timezone: result.timezone,
        eligibility,
        scheduleRevision: scheduleRevision ?? 0,
        scheduleReviewRequired,
        versions: successor.rows
          .filter((row) => row.state !== 'WITHDRAWN')
          .map(({ _id, from, until, __v }) => ({ _id, from, until, __v })),
      };
    },
    { query: withoutService },
  );
  own(
    'get',
    'services',
    async ({ query }, ctx) =>
      ownAssignments((await doctor(ctx))._id, query.page),
    { query: pageQuery },
  );
  const requests = 'availability-requests';
  const checkRequestIndexes = () =>
    ready(requestReadiness, 'ready', 'REQUEST_INDEXES_REQUIRED');
  own(
    'get',
    requests,
    async ({ query }, ctx) => requestList(query, await doctor(ctx), false),
    {
      query: requestQuery.refine(({ doctor: filter }) => !filter),
    },
  );
  own(
    'get',
    requests + '/:id',
    async ({ params }, ctx) => requestDetail(params.id, await doctor(ctx)),
    { params: idParam },
  );
  own(
    'post',
    requests,
    async ({ body }, ctx) => {
      await checkRequestIndexes();
      await ready(scheduleReadiness, 'ready', 'SCHEDULE_INDEXES_REQUIRED');
      return submitRequest(ctx, body);
    },
    { body: submission },
  );
  own(
    'post',
    requests + '/:id/withdraw',
    async ({ params, body }, ctx) => {
      await checkRequestIndexes();
      return decideRequest(ctx, params.id, 'WITHDRAWN', body);
    },
    { params: idParam, body: decision },
  );
  const admin = (method, suffix, work, options) =>
    route(
      method,
      '/admin/' + requests + suffix,
      'schedule:manage',
      work,
      options,
    );
  admin('get', '', ({ query }) => requestList(query, null, true), {
    query: requestQuery,
  });
  admin(
    'get',
    '/:id',
    async ({ params }, ctx) => {
      const row = await requestDetail(params.id);
      if (!row.doctor) return row;
      const id = String(row.doctor._id);
      const current = await availability(id, {
        from: row.from,
        until:
          row.until && row.until < shiftDay(row.from, 6)
            ? row.until
            : shiftDay(row.from, 6),
      });
      let validation = 'VALID';
      if (row.status === 'PENDING') {
        try {
          if ((current.doctor.scheduleRevision ?? 0) !== row.baseRevision)
            unavailable('SCHEDULE_CONFLICT', 409);
          if (
            current.doctor.eligibility !== 'ELIGIBLE' ||
            current.doctor.scheduleReviewRequired
          )
            unavailable('DOCTOR_INELIGIBLE', 409);
          await checkProposal(
            id,
            row.proposal,
            manilaDate(new Date(ctx.clock())),
            null,
          );
        } catch (error) {
          if (!(error instanceof ScheduleError)) throw error;
          validation = error.code;
        }
      }
      return {
        ...row,
        current: current.dates,
        eligibility: current.doctor.eligibility,
        validation,
      };
    },
    { params: idParam },
  );
  for (const [action, state, schema] of [
    ['approve', 'APPROVED', decision],
    ['reject', 'REJECTED', rejection],
  ])
    admin(
      'post',
      '/:id/' + action,
      async ({ params, body }, ctx) => {
        await checkRequestIndexes();
        if (state === 'APPROVED')
          await ready(scheduleReadiness, 'ready', 'SCHEDULE_INDEXES_REQUIRED');
        return decideRequest(ctx, params.id, state, body);
      },
      { params: idParam, body: schema },
    );
  for (const [kind, query] of Object.entries(directoryQueries))
    for (const detail of [false, true]) {
      route(
        'get',
        '/patient/directory/' + kind + (detail ? '/:ref' : ''),
        'patient:profile',
        async ({ params, query }, ctx) => {
          return mongoose.connection.transaction(async (session) => {
            if (
              query.profile &&
              !(await authorizePatientContext(
                ctx.principal,
                query.profile,
                pilot,
                new Date(ctx.clock()),
                session,
              ))
            ) {
              await availabilityAudit(ctx, 'ACCESS_DENIED', undefined);
              unavailable('PROFILE_UNAVAILABLE', 404);
            }
            await ready(
              directoryReadiness,
              'ready',
              'DIRECTORY_INDEXES_REQUIRED',
            );
            return directoryRead(kind, query, params?.ref, session);
          });
        },
        {
          query: (detail ? empty : query).extend({
            profile: objectId.optional(),
          }),
          ...(detail && { params: directoryRef }),
        },
      );
    }
}
