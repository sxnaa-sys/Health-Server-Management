import {
  defenseDatabaseAllowed,
  defenseEnabled,
} from '../../config/defense.js';
import mongoose from 'mongoose';
import { manilaDate } from '../../auth/policy.js';
import { staffWorkflowEnvironment } from '../../auth/staff/local-admin.js';
import { readWindows } from '../../scheduling/queries.js';
import { ScheduleError } from '../../scheduling/service.js';
import { actor, patientAuthority, patientSource } from '../access.js';
import { syntheticAppointmentDatabase } from '../indexes.js';
import { AppointmentError, fail } from '../rules.js';
import { availabilityIndexesReady } from './indexes.js';
import {
  eligibleDoctors,
  loadReservations,
  publishedService,
} from './queries.js';
import {
  checkBudget,
  dailyQuery,
  datesQuery,
  evaluate,
  limits,
  proposalQuery,
  requestedDates,
} from './rules.js';

export const availabilityEnabled = (env) =>
  env.STAFF_MFA_ENABLED === 'true' && staffWorkflowEnvironment(env);

export function availabilityDatabaseAllowed(env, db) {
  if (!availabilityEnabled(env) || !db) return false;
  if (defenseEnabled(env)) return defenseDatabaseAllowed(env, db);
  const { hosts } = db.client.options;
  const { port } = new URL(env.MONGODB_URI);
  return (
    hosts.length === 1 &&
    hosts[0].host === '127.0.0.1' &&
    hosts[0].port === Number(port) &&
    (db.databaseName === env.MONGODB_DB_NAME ||
      syntheticAppointmentDatabase(db))
  );
}

export function appointmentAvailability(env, { clock = Date.now } = {}) {
  const pilot = env.GUARDIAN_REVIEW_ENABLED === 'true';
  const step = env.APPOINTMENT_SLOT_INTERVAL_MINUTES;
  const maximum = env.APPOINTMENT_AVAILABILITY_MAX_DAYS;

  async function authority(ctx, patientId, now, session, originalRelationship) {
    const principal = await actor(ctx, session, false, limits.queryMs);
    const patient = await patientSource(
      patientId,
      session,
      false,
      limits.queryMs,
    );
    return patientAuthority(
      principal,
      patient,
      'REQUEST_APPOINTMENT',
      {
        session,
        now,
        pilot,
        lock: false,
        maxTimeMS: limits.queryMs,
      },
      originalRelationship,
    );
  }

  async function calculate(ctx, mode, schema, input) {
    if (ctx?.principal?.role !== 'PATIENT') fail('APPOINTMENT_DENIED', 403);
    const validated = schema.safeParse(input);
    if (!validated.success) fail('INVALID_AVAILABILITY_REQUEST', 400);
    const query = validated.data;
    const { from, until } = requestedDates(query, maximum);
    const connection = mongoose.connection;
    const deadline = performance.now() + limits.totalMs;
    let session;
    try {
      if (!availabilityDatabaseAllowed(env, connection.db))
        fail('AVAILABILITY_UNAVAILABLE', 503);
      if (!(await availabilityIndexesReady(connection.db, limits.queryMs)))
        fail('AVAILABILITY_INDEXES_REQUIRED', 503);
      checkBudget(deadline);
      session = await connection.startSession();
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        maxCommitTimeMS: limits.queryMs,
      });
      const now = new Date(clock());
      const identity = await authority(
        ctx,
        query.patientProfileId,
        now,
        session,
      );
      const service = await publishedService(query.serviceRef, session);
      const today = manilaDate(now);
      const startDay = from < today ? today : from;
      let doctors = [];
      let windows = [];
      let busy = {};
      if (startDay <= until || query.preferredDoctorRef) {
        doctors = await eligibleDoctors(
          service._id,
          query.preferredDoctorRef,
          session,
        );
        checkBudget(deadline);
        if (doctors.length && startDay <= until) {
          windows = await readWindows(
            doctors,
            startDay,
            until,
            undefined,
            session,
            {
              rowLimit: limits.rows,
              maxTimeMS: limits.queryMs,
            },
          );
          checkBudget(deadline);
          busy = await loadReservations(
            doctors,
            query.patientProfileId,
            startDay,
            until,
            session,
          );
        }
      }
      const result = evaluate({
        mode,
        query,
        from,
        until,
        service: service.durationMinutes,
        doctors,
        windows,
        ...busy,
        step,
        now,
        deadline,
      });
      checkBudget(deadline);
      await session.commitTransaction();
      // Recheck outside the historical snapshot before releasing restricted results.
      await authority(
        ctx,
        query.patientProfileId,
        new Date(clock()),
        null,
        identity.guardianId,
      );
      checkBudget(deadline);
      return result;
    } catch (error) {
      if (error instanceof AppointmentError) throw error;
      if (
        error instanceof ScheduleError &&
        error.code === 'AVAILABILITY_QUERY_LIMIT'
      )
        fail(error.code, error.status);
      fail('AVAILABILITY_RETRY', 503);
    } finally {
      await session?.endSession().catch(() => {});
    }
  }

  return {
    dates: (ctx, input) => calculate(ctx, 'dates', datesQuery, input),
    daily: (ctx, input) => calculate(ctx, 'daily', dailyQuery, input),
    validateProposal: (ctx, input) =>
      calculate(ctx, 'proposal', proposalQuery, input),
  };
}
