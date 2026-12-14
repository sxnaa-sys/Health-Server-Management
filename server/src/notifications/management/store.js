import mongoose from 'mongoose';
import { actor } from '../../appointments/access.js';
import { availabilityDatabaseAllowed } from '../../appointments/availability/service.js';
import {
  AppointmentError,
  fail as appointmentFail,
} from '../../appointments/rules.js';
import {
  adminNotificationIndexesReady,
  inboxIndexesReady,
  notificationIndexesReady,
  verifyNotificationRuntimeDatabase,
} from '../indexes.js';
import { fail, NotificationError } from '../rules.js';
import { managementEnabled } from './config.js';

export async function managementDatabase(env) {
  const { db } = mongoose.connection;
  return (
    managementEnabled(env) &&
    availabilityDatabaseAllowed(env, db) &&
    (await verifyNotificationRuntimeDatabase(env, db))
  );
}

export async function requireInboxCapture(env) {
  if (
    !(await managementDatabase(env)) ||
    !(await inboxIndexesReady(mongoose.connection.db))
  )
    appointmentFail('APPOINTMENT_INDEXES_REQUIRED', 503);
}

export function notificationManagementStore(env, clock) {
  return async (role, ctx, work, { lock = false, readiness } = {}) => {
    try {
      if (
        ctx.principal?.role !== role ||
        (role === 'ADMIN' && !ctx.principal.mfaVerified)
      )
        fail('NOTIFICATION_DENIED', 403);
      if (!(await managementDatabase(env)))
        fail('NOTIFICATION_UNAVAILABLE', 503);
      const { db } = mongoose.connection;
      if (
        (readiness === 'inbox' && !(await inboxIndexesReady(db))) ||
        (readiness === 'admin' && !(await adminNotificationIndexesReady(db))) ||
        (readiness === 'preferences' && !(await notificationIndexesReady(db)))
      )
        fail('NOTIFICATION_INDEXES_REQUIRED', 503);
      return await mongoose.connection.transaction(
        async (session) => {
          const principal = await actor(ctx, session, lock, 2000);
          return work({
            principal,
            session,
            lock,
            now: new Date(clock()),
            pilot: env.GUARDIAN_REVIEW_ENABLED === 'true',
            secret: env.SESSION_SECRET,
          });
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          maxCommitTimeMS: 10_000,
        },
      );
    } catch (error) {
      if (error instanceof NotificationError) throw error;
      if (error instanceof AppointmentError)
        fail(
          error.status === 404
            ? 'NOTIFICATION_NOT_FOUND'
            : 'NOTIFICATION_DENIED',
          error.status,
        );
      fail('NOTIFICATION_UNAVAILABLE', 503);
    }
  };
}
