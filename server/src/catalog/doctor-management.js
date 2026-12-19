import mongoose from 'mongoose';
import { z } from 'zod';
import { permits } from '../auth/guardian/permissions.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { objectId } from '../auth/validation.js';
import { sendError } from '../middleware/errors.js';
import { reason } from '../patients/fields.js';
import { auditPatientRequest } from '../patients/identity.js';
import { validateRequest } from '../validators/request.js';
import { directoryReadiness } from '../service-access/indexes.js';
import { catalogReadiness } from './indexes.js';
import {
  doctorActivity,
  doctorDetail,
  doctorDirectory,
  doctorQuery,
  doctorStatistics,
  paging,
  specialtyDirectory,
  specialtyQuery,
} from './doctor-directory.js';
import {
  createProfessionalProfile,
  previewDoctorPublication,
  revealDoctorLicense,
  reviewLicense,
  saveCatalogEntry,
  setCatalogArchive,
  setOperationalStatus,
  setPublication,
  updateProfessionalProfile,
} from './service.js';
import {
  classification,
  classificationUpdate,
  code,
  operationalStates,
  professional,
  text,
  verification,
} from './validation.js';

const empty = z.strictObject({});
const params = z.strictObject({ id: objectId });
const version = z.int().nonnegative();
const confirmed = z.literal(true);
const lifecycle = z.strictObject({ version, confirmed, reason });
const ok = (res, data) => res.json({ ok: true, data });
const reject = (res, status, code) =>
  sendError(res, status, code, 'Doctor management operation unavailable.');
const DOCTOR = 'DOCTOR_PROFILE';
const SPECIALTY = 'SPECIALTY';

export function mountDoctorManagement(
  router,
  { authenticated, managementProof, env },
) {
  if (env.STAFF_MFA_ENABLED !== 'true' || !staffWorkflowEnvironment(env))
    return;
  const authorize = (permission) => async (req, res, next) => {
    if (!permits(req.principal, permission)) {
      await auditPatientRequest(req, 'ACCESS_DENIED', DOCTOR, undefined, {
        outcome: 'DENIED',
        reasonCode: 'ROLE',
      });
      return reject(res, 403, 'ACCESS_DENIED');
    }
    if (req.principal.mfaVerified !== true)
      return reject(res, 403, 'MFA_REQUIRED');
    next();
  };
  const manage = ['/admin/doctors', '/admin/specialties'];
  function register(
    method,
    path,
    operation,
    {
      query = empty,
      body,
      resource,
      proof = false,
      permission = 'catalog:manage',
      write = false,
    } = {},
  ) {
    router[method](
      path,
      ...authenticated,
      authorize(permission),
      ...(resource ? [validateRequest('params', params)] : []),
      validateRequest('query', query),
      ...(body ? [validateRequest('body', body)] : []),
      ...(proof ? [managementProof] : []),
      async (req, res) => {
        const values = res.locals.validated;
        const ctx = {
          principal: req.principal,
          requestId: req.requestId,
          expectedVersion: values.body?.version,
          previewToken: values.body?.token,
        };
        try {
          if (write) {
            const readiness = await catalogReadiness(
              mongoose.connection.db,
            ).catch(() => null);
            if (!readiness?.doctorWritesReady)
              return reject(res, 503, 'CATALOG_INDEXES_REQUIRED');
          }
          const key = values.params?.id;
          const doctor =
            resource === 'doctor' ? await doctorDetail(key) : undefined;
          if (resource === 'doctor' && !doctor)
            return reject(res, 404, 'CATALOG_UNAVAILABLE');
          return ok(res, await operation({ doctor, key, ctx, values }));
        } catch (error) {
          if (error.code === 'DIRECTORY_INDEXES_REQUIRED')
            return reject(res, 503, error.code);
          if (error.code === 'CONFLICT') return reject(res, 409, 'CONFLICT');
          if (error.code === 'INVALID_INPUT')
            return reject(res, 400, 'INVALID_INPUT');
          if (error.code === 'CATALOG_UNAVAILABLE')
            return reject(res, 404, 'CATALOG_UNAVAILABLE');
          if (error.code === 'ACCESS_DENIED')
            return reject(res, 403, 'ACCESS_DENIED');
          throw error;
        }
      },
    );
  }
  const [doctors, specialties] = manage;
  register('get', doctors, ({ values }) => doctorDirectory(values.query), {
    query: doctorQuery,
  });
  register('get', doctors + '/statistics', doctorStatistics);
  register('get', doctors + '/readiness', async () => ({
    doctorWritesReady:
      (await catalogReadiness(mongoose.connection.db).catch(() => null))
        ?.doctorWritesReady === true,
  }));
  register('get', doctors + '/:id', ({ doctor }) => doctor, {
    resource: 'doctor',
  });
  register(
    'get',
    doctors + '/:id/activity',
    ({ doctor, values }) =>
      doctorActivity(doctor, values.query.page, values.query.scope),
    {
      resource: 'doctor',
      permission: 'catalog:audit',
      query: z.strictObject({
        ...paging,
        scope: z.enum(['review']).optional(),
      }),
    },
  );
  register(
    'get',
    doctors + '/:id/preview',
    ({ doctor, ctx }) =>
      doctor.profile
        ? previewDoctorPublication(ctx, String(doctor.profile._id))
        : null,
    { resource: 'doctor' },
  );
  register(
    'post',
    doctors + '/:id/reveal',
    ({ doctor, ctx }) =>
      revealDoctorLicense(ctx, String(doctor.profile?._id ?? '')),
    {
      resource: 'doctor',
      permission: 'catalog:license',
      body: empty,
      proof: true,
    },
  );

  const mutation = (action, body, operation) =>
    register(
      'post',
      doctors + '/:id/' + action,
      async (args) => {
        await operation({
          ...args,
          profileId: String(args.doctor.profile?._id ?? ''),
          input: args.values.body,
        });
        return { saved: true };
      },
      { resource: 'doctor', write: true, body },
    );
  mutation(
    'profile',
    z.strictObject({
      version: version.nullable(),
      details: professional.safeExtend({
        licenseNumber: professional.shape.licenseNumber.optional(),
      }),
      confirmLicenseChange: z.boolean().default(false),
    }),
    ({ ctx, key, doctor, input }) =>
      (doctor.profile?.doctorId
        ? updateProfessionalProfile
        : createProfessionalProfile)(
        { ...ctx, confirmLicenseChange: input.confirmLicenseChange },
        key,
        input.details,
      ),
  );
  mutation(
    'verification',
    z.strictObject({
      version,
      confirmed,
      decision: verification.extend({ notes: text(1000) }),
      reason: reason.default('IDENTITY_REVIEW'),
    }),
    ({ ctx, profileId, input }) =>
      reviewLicense(
        { ...ctx, actionReason: input.reason },
        profileId,
        input.decision,
      ),
  );
  mutation(
    'operational-status',
    z.strictObject({ version, confirmed, status: z.enum(operationalStates) }),
    ({ ctx, profileId, input }) =>
      setOperationalStatus(ctx, profileId, input.status),
  );
  mutation(
    'publication',
    z
      .strictObject({
        version,
        confirmed,
        published: z.boolean(),
        token: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      })
      .refine((input) => !input.published || Boolean(input.token)),
    async ({ ctx, profileId, input }) => {
      if (input.published) {
        const readiness = await directoryReadiness(
          mongoose.connection.db,
        ).catch(() => null);
        if (!readiness?.ready)
          throw Object.assign(
            new Error('Directory index readiness required.'),
            { code: 'DIRECTORY_INDEXES_REQUIRED' },
          );
      }
      return setPublication(ctx, DOCTOR, profileId, input.published);
    },
  );
  for (const action of ['archive', 'restore']) {
    mutation(action, lifecycle, ({ ctx, profileId, input }) =>
      setCatalogArchive(
        ctx,
        DOCTOR,
        profileId,
        action === 'archive',
        input.reason,
      ),
    );
    register(
      'post',
      specialties + '/:id/' + action,
      async ({ ctx, key, values }) => {
        await setCatalogArchive(
          ctx,
          SPECIALTY,
          key,
          action === 'archive',
          values.body.reason,
        );
        return { saved: true };
      },
      { resource: 'specialty', write: true, body: lifecycle },
    );
  }
  register(
    'get',
    specialties,
    ({ values }) => specialtyDirectory(values.query),
    { query: specialtyQuery },
  );
  register(
    'post',
    specialties,
    async ({ ctx, values }) => {
      await saveCatalogEntry(ctx, SPECIALTY, values.body);
      return { saved: true };
    },
    { write: true, body: classification.extend({ code }) },
  );
  register(
    'post',
    specialties + '/:id',
    async ({ ctx, key, values }) => {
      await saveCatalogEntry(ctx, SPECIALTY, values.body.details, key);
      return { saved: true };
    },
    {
      resource: 'specialty',
      write: true,
      body: z.strictObject({ version, details: classificationUpdate }),
    },
  );
}
