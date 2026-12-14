import mongoose from 'mongoose';
import { notificationRuntimeDatabaseAllowed } from '../indexes.js';
import { z } from 'zod';
import { sendError } from '../../middleware/errors.js';
import { date } from '../../scheduling/rules.js';
import { validateRequest } from '../../validators/request.js';
import {
  appointmentReferencePattern,
  identity,
  languages,
  NotificationError,
  notificationReferencePattern,
  types,
  version,
} from '../rules.js';
import { adminNotifications } from './admin.js';
import { disclosureVersion, managementEnabled } from './config.js';
import { inboxOperations } from './inbox.js';
import { notificationPreferences } from './preferences.js';
import { managementDatabase } from './store.js';

const empty = z.strictObject({});
const profile = z.strictObject({ patientId: identity });
const inboxId = z.strictObject({ id: identity });
const reference = z.strictObject({
  reference: z.string().regex(notificationReferencePattern),
});
const integer = (min, max) =>
  z
    .union([z.string().regex(/^[0-9]{1,5}$/), z.number()])
    .pipe(z.coerce.number().int().min(min).max(max));
const page = integer(1, 100).prefault('1');
const baseRange = {
  from: date.optional(),
  until: date.optional(),
  page,
  limit: integer(1, 100).prefault('25'),
};
const deliveryQuery = z.strictObject({
  ...baseRange,
  type: z.enum(types).optional(),
  status: z
    .enum([
      'PENDING',
      'PROCESSING',
      'RETRY_SCHEDULED',
      'SIMULATED',
      'FAILED',
      'SUPPRESSED',
      'CANCELLED',
    ])
    .optional(),
  recipientKind: z.enum(['PATIENT', 'GUARDIAN']).optional(),
  language: z.enum(languages).optional(),
  search: z
    .string()
    .trim()
    .max(22)
    .refine(
      (value) =>
        notificationReferencePattern.test(value) ||
        appointmentReferencePattern.test(value),
    )
    .optional(),
});
const remindersQuery = z.strictObject({
  ...baseRange,
  status: z
    .enum([
      'SCHEDULED',
      'BLOCKED',
      'MATERIALIZED',
      'SUPPRESSED',
      'EXPIRED',
      'CANCELLED',
    ])
    .optional(),
  offset: integer(1, 10080).optional(),
});
const history = profile.extend({
  filter: z.enum(['all', 'unread']).default('all'),
  page,
  limit: integer(1, 50).prefault('20'),
});
const recovery = z.strictObject({
  confirmed: z.literal(true),
  version,
  reason: z.enum(['INTERRUPTED_PROCESSING', 'AUTHORIZED_REVIEW', 'DUE_WORK']),
});

export function mountNotificationManagement(
  router,
  { env, clock, limits, authenticated },
) {
  if (!managementEnabled(env)) return;
  const admin = adminNotifications(env, clock);
  const inbox = inboxOperations(env, clock);
  const preferences = notificationPreferences(env, clock);
  const error = (res, status, code) =>
    sendError(res, status, code, 'Notification operation unavailable.');

  function route(method, path, role, options, work) {
    const scope =
      role === 'ADMIN'
        ? 'notificationManagement'
        : path.startsWith('/patient/notification-preferences')
          ? 'notificationPreferences'
          : 'notificationInbox';
    const ip = limits.middleware(scope, () => undefined);
    router[method](
      path,
      (_req, res, next) =>
        notificationRuntimeDatabaseAllowed(env, mongoose.connection.db)
          ? next()
          : error(res, 503, 'NOTIFICATION_UNAVAILABLE'),
      ...authenticated,
      (req, res, next) =>
        req.principal.role === role &&
        (role !== 'ADMIN' || req.principal.mfaVerified)
          ? next()
          : error(res, 403, 'NOTIFICATION_DENIED'),
      ip,
      ...(options.params ? [validateRequest('params', options.params)] : []),
      validateRequest('query', options.query ?? empty),
      ...(options.body ? [validateRequest('body', options.body)] : []),
      async (req, res) => {
        res.set('Cache-Control', 'no-store');
        try {
          if (method !== 'get') {
            if (!(await managementDatabase(env)))
              return error(res, 503, 'NOTIFICATION_UNAVAILABLE');
            const rate = await limits.forBinding(scope, req.principal.userId);
            if (!rate.allowed) {
              res.set('Retry-After', String(rate.retryAfter));
              return error(res, 429, 'RATE_LIMIT_EXCEEDED');
            }
          }
          return res.json({
            ok: true,
            data: await work(
              {
                principal: req.principal,
                requestId: req.requestId,
                mfaVerifiedAt: req.session?.auth?.mfaVerifiedAt,
              },
              res.locals.validated,
            ),
          });
        } catch (failure) {
          return failure instanceof NotificationError
            ? error(res, failure.status, failure.code)
            : error(res, 503, 'NOTIFICATION_UNAVAILABLE');
        }
      },
    );
  }

  const adminRoot = '/admin/notifications';
  route('get', adminRoot + '/capability', 'ADMIN', {}, async () => {
    if (!(await managementDatabase(env)))
      throw new NotificationError('NOTIFICATION_UNAVAILABLE', 503);
    return { available: true };
  });
  route('get', adminRoot, 'ADMIN', { query: deliveryQuery }, (ctx, { query }) =>
    admin.list(ctx, query),
  );
  route(
    'get',
    adminRoot + '/reminders',
    'ADMIN',
    { query: remindersQuery },
    (ctx, { query }) => admin.schedules(ctx, query),
  );
  route(
    'get',
    adminRoot + '/:reference',
    'ADMIN',
    { params: reference },
    (ctx, { params }) => admin.detail(ctx, params.reference),
  );
  route(
    'post',
    adminRoot + '/:reference/preview',
    'ADMIN',
    { params: reference, body: empty },
    (ctx, { params }) => admin.preview(ctx, params.reference),
  );
  route(
    'post',
    adminRoot + '/:reference/recover',
    'ADMIN',
    { params: reference, body: recovery },
    (ctx, { params, body }) => admin.recover(ctx, params.reference, body),
  );

  const patient = '/patient/notifications';
  route('get', patient, 'PATIENT', { query: history }, (ctx, { query }) =>
    inbox.list(ctx, query),
  );
  route(
    'get',
    patient + '/unread',
    'PATIENT',
    { query: profile },
    (ctx, { query }) => inbox.count(ctx, query.patientId),
  );
  route(
    'get',
    patient + '/:id',
    'PATIENT',
    { query: profile, params: inboxId },
    (ctx, { query, params }) => inbox.detail(ctx, query.patientId, params.id),
  );
  route(
    'post',
    patient + '/read-all',
    'PATIENT',
    { body: profile },
    (ctx, { body }) => inbox.markAll(ctx, body.patientId),
  );
  route(
    'patch',
    patient + '/:id/read',
    'PATIENT',
    {
      params: inboxId,
      body: profile.extend({ read: z.boolean() }),
    },
    (ctx, { params, body }) =>
      inbox.mark(ctx, body.patientId, params.id, body.read),
  );

  const settings = '/patient/notification-preferences';
  route('get', settings, 'PATIENT', {}, (ctx) => preferences.read(ctx));
  route(
    'post',
    settings + '/grant',
    'PATIENT',
    {
      body: z.strictObject({
        confirmed: z.literal(true),
        disclosureVersion: z.literal(disclosureVersion),
      }),
    },
    (ctx) => preferences.permission(ctx, true),
  );
  route('post', settings + '/withdraw', 'PATIENT', { body: empty }, (ctx) =>
    preferences.permission(ctx, false),
  );
  route(
    'patch',
    settings + '/language',
    'PATIENT',
    {
      body: z.strictObject({ language: z.enum(languages).nullable() }),
    },
    (ctx, { body }) => preferences.language(ctx, body.language),
  );
  route(
    'patch',
    settings + '/display-language',
    'PATIENT',
    { body: z.strictObject({ language: z.enum(languages) }) },
    (ctx, { body }) =>
      preferences.language(ctx, body.language, 'applicationLanguage'),
  );
}
