import mongoose from 'mongoose';
import { z } from 'zod';
import { permits } from '../auth/guardian/permissions.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { objectId } from '../auth/validation.js';
import { sendError } from '../middleware/errors.js';
import { reason } from '../patients/fields.js';
import { validateRequest } from '../validators/request.js';
import { directoryReadiness } from '../service-access/indexes.js';
import { catalogReadiness } from './indexes.js';
import {
  candidateQuery,
  categoryQuery,
  listAssignments,
  listCandidates,
  listCategories,
  listServices,
  pageQuery,
  serviceActivity,
  serviceDetail,
  serviceQuery,
  serviceStatistics,
} from './service-directory.js';
import {
  assignDoctorService,
  catalogDenial,
  changeServiceStatus,
  deactivateAssignment,
  getCatalogEntry,
  saveCatalogEntry,
  setCatalogArchive,
  setPublication,
} from './service.js';
import {
  classification,
  classificationUpdate,
  code,
  serviceInput,
} from './validation.js';

const empty = z.strictObject({});
const version = z.int().nonnegative();
const lifecycle = z.strictObject({
  version,
  confirmed: z.literal(true),
  reason,
});
const details = serviceInput.omit({ status: true });
const params = z.strictObject({ id: objectId });
const service = 'HEALTHCARE_SERVICE';
const category = 'SERVICE_CATEGORY';
const reject = (res, status, code) =>
  sendError(res, status, code, 'Service management operation unavailable.');
const errors = {
  ACCESS_DENIED: 403,
  CATALOG_UNAVAILABLE: 404,
  INVALID_INPUT: 400,
  CONFLICT: 409,
  CATEGORY_UNAVAILABLE: 409,
  CATEGORY_HAS_ACTIVE_SERVICES: 409,
  DOCTOR_INELIGIBLE: 409,
  DIRECTORY_INDEXES_REQUIRED: 503,
};

export function mountServiceManagement(router, { authenticated, env }) {
  if (env.STAFF_MFA_ENABLED !== 'true' || !staffWorkflowEnvironment(env))
    return;
  const base = '/admin/services';
  const categories = '/admin/service-categories';
  const authorize = (audit) => async (req, res, next) => {
    if (!permits(req.principal, audit ? 'catalog:audit' : 'catalog:manage')) {
      await catalogDenial(
        { principal: req.principal, requestId: req.requestId },
        service,
      );
      return reject(res, 403, 'ACCESS_DENIED');
    }
    if (req.principal.mfaVerified !== true)
      return reject(res, 403, 'MFA_REQUIRED');
    next();
  };
  const route = (
    method,
    path,
    work,
    { query = empty, body, resource = false, audit = false } = {},
  ) =>
    router[method](
      path,
      ...authenticated,
      authorize(audit),
      ...(resource ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body ? [validateRequest('body', body)] : []),
      async (req, res) => {
        const input = res.locals.validated;
        try {
          if (body) {
            const readiness = await catalogReadiness(
              mongoose.connection.db,
            ).catch(() => null);
            if (!readiness?.ready)
              return reject(res, 503, 'CATALOG_INDEXES_REQUIRED');
          }
          const data = await work({
            id: input.params?.id,
            query: input.query,
            body: input.body,
            ctx: {
              principal: req.principal,
              requestId: req.requestId,
              expectedVersion: input.body?.version,
              serviceContentOnly: true,
            },
          });
          if (data === undefined)
            return reject(res, 404, 'CATALOG_UNAVAILABLE');
          return res.json({ ok: true, data });
        } catch (error) {
          if (Object.hasOwn(errors, error.code))
            return reject(res, errors[error.code], error.code);
          throw error;
        }
      },
    );
  route('get', base, ({ query }) => listServices(query), {
    query: serviceQuery,
  });
  route('get', base + '/statistics', serviceStatistics);
  route('get', base + '/readiness', async () => ({
    ready:
      (await catalogReadiness(mongoose.connection.db).catch(() => null))
        ?.ready === true,
  }));
  route('get', base + '/:id', ({ id }) => serviceDetail(id), {
    resource: true,
  });
  for (const [path, read, query, audit] of [
    [
      'candidates',
      (row, input) => listCandidates(row, input),
      candidateQuery,
      false,
    ],
    [
      'assignments',
      (row, input) => listAssignments(row, input.page),
      pageQuery,
      false,
    ],
    [
      'activity',
      (row, input) => serviceActivity(String(row._id), input.page),
      pageQuery,
      true,
    ],
  ])
    route(
      'get',
      base + '/:id/' + path,
      async ({ id, query }) => {
        const row = await serviceDetail(id);
        return row && read(row, query);
      },
      { resource: true, query, audit },
    );
  route('post', base, ({ ctx, body }) => saveCatalogEntry(ctx, service, body), {
    body: details,
  });
  route(
    'post',
    base + '/:id',
    ({ ctx, body, id }) => saveCatalogEntry(ctx, service, body.details, id),
    { resource: true, body: z.strictObject({ version, details }) },
  );
  route(
    'post',
    base + '/:id/status',
    ({ ctx, body, id }) =>
      changeServiceStatus(ctx, id, body.status, body.reason),
    {
      resource: true,
      body: lifecycle.extend({ status: z.enum(['ACTIVE', 'INACTIVE']) }),
    },
  );
  route(
    'post',
    base + '/:id/publication',
    async ({ ctx, body, id }) => {
      const readiness = await directoryReadiness(mongoose.connection.db).catch(
        () => null,
      );
      if (body.published && !readiness?.ready)
        throw Object.assign(new Error(), {
          code: 'DIRECTORY_INDEXES_REQUIRED',
        });
      return setPublication(
        { ...ctx, categoryVersion: body.categoryVersion },
        service,
        id,
        body.published,
      );
    },
    {
      resource: true,
      body: z
        .strictObject({
          version,
          confirmed: z.literal(true),
          published: z.boolean(),
          categoryVersion: version.optional(),
        })
        .refine(
          (input) => !input.published || input.categoryVersion !== undefined,
        ),
    },
  );
  route(
    'post',
    base + '/:id/assign',
    ({ ctx, body, id }) =>
      assignDoctorService(ctx, body.doctorId, id, {
        actionReason: body.reason,
      }),
    { resource: true, body: lifecycle.extend({ doctorId: objectId }) },
  );
  route(
    'post',
    base + '/:id/reassign',
    ({ ctx, body, id }) =>
      assignDoctorService(ctx, body.doctorId, id, {
        priorId: body.assignmentId,
        priorVersion: body.assignmentVersion,
        actionReason: body.reason,
      }),
    {
      resource: true,
      body: lifecycle.extend({
        doctorId: objectId,
        assignmentId: objectId,
        assignmentVersion: version,
      }),
    },
  );
  route(
    'post',
    base + '/:id/revoke',
    ({ ctx, body, id }) =>
      deactivateAssignment(ctx, body.assignmentId, id, body.reason),
    { resource: true, body: lifecycle.extend({ assignmentId: objectId }) },
  );
  route(
    'get',
    categories + '/:id',
    async ({ ctx, id }) => {
      const row = await getCatalogEntry(ctx, category, id);
      return { _id: row.id, name: row.name };
    },
    { resource: true },
  );
  route('get', categories, ({ query }) => listCategories(query), {
    query: categoryQuery,
  });
  route(
    'post',
    categories,
    ({ ctx, body }) => saveCatalogEntry(ctx, category, body),
    { body: classification.extend({ code }) },
  );
  route(
    'post',
    categories + '/:id',
    ({ ctx, id, body }) => saveCatalogEntry(ctx, category, body.details, id),
    {
      resource: true,
      body: z.strictObject({ version, details: classificationUpdate }),
    },
  );
  for (const [path, type] of [
    [base, service],
    [categories, category],
  ])
    for (const action of ['archive', 'restore'])
      route(
        'post',
        path + '/:id/' + action,
        ({ ctx, id, body }) =>
          setCatalogArchive(ctx, type, id, action === 'archive', body.reason),
        { resource: true, body: lifecycle },
      );
}
