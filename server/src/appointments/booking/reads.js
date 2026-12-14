import mongoose from 'mongoose';
import { inspectIndexPlan, installIndexPlan } from '../../auth/indexes.js';
import { matchesCatalogIndex } from '../../catalog/indexes.js';
import { actor, missing, patientAuthority, patientSource } from '../access.js';
import { availabilityDatabaseAllowed } from '../availability/service.js';
import { syntheticAppointmentDatabase } from '../indexes.js';
import { Appointment, appointmentHistoryIndex } from '../models.js';
import { AppointmentError, fail } from '../rules.js';
import { groups } from './rules.js';

export const bookingAppointmentIndexPlan = [
  [
    Appointment.collection.name,
    Appointment.schema
      .indexes()
      .filter(
        ([key, options]) =>
          key.appointmentId === 1 || options.name === appointmentHistoryIndex,
      )
      .map(([key, options]) => ({ key, ...options })),
  ],
];
export function installSyntheticBookingIndex(db) {
  if (!syntheticAppointmentDatabase(db))
    throw new Error('Dedicated loopback appointment tests required.');
  const [[collection, indexes]] = bookingAppointmentIndexPlan;
  return installIndexPlan(db, [
    [
      collection,
      indexes.filter(({ name }) => name === appointmentHistoryIndex),
    ],
  ]);
}
const fields =
  '-_id appointmentId serviceSnapshot requested scheduled status preferredDoctorId preferredDoctorName assignedDoctorName __v';

export function patientProjection(
  row,
  { now, detail = false, canRequest = false },
) {
  const { code, name, duration, preparation } = row.serviceSnapshot;
  const time = row.scheduled ?? row.requested;
  return {
    appointmentId: row.appointmentId,
    status: row.status,
    version: row.__v ?? 0,
    service: { code, name, duration, ...(detail && { preparation }) },
    requested: row.requested,
    scheduled: row.scheduled,
    preferred: Boolean(row.preferredDoctorId),
    preferredDoctor: row.preferredDoctorName,
    assignedDoctor: row.assignedDoctorName,
    pastDue:
      ['CONFIRMED', 'PENDING_APPROVAL'].includes(row.status) && time.end <= now,
    ...(detail && {
      reason: row.reason,
      publicReason: row.publicReason,
      canWithdraw: canRequest && row.status === 'PENDING_APPROVAL',
    }),
  };
}

export function bookingReads(env, clock) {
  const pilot = env.GUARDIAN_REVIEW_ENABLED === 'true';
  async function checkContext(ctx, id, session, now, originalRelationship) {
    const principal = await actor(ctx, session, false, 2000);
    if (principal.role !== 'PATIENT') fail('APPOINTMENT_DENIED', 403);
    const patient = await patientSource(id, session, false, 2000);
    const options = { session, now, pilot, maxTimeMS: 2000 };
    const authority = await patientAuthority(
      principal,
      patient,
      'VIEW_APPOINTMENTS',
      options,
      originalRelationship,
    );
    return { principal, patient, options, authority };
  }

  async function withPatient(ctx, patientId, index, work) {
    const connection = mongoose.connection;
    let session;
    try {
      if (!availabilityDatabaseAllowed(env, connection.db))
        fail('APPOINTMENTS_UNAVAILABLE', 503);
      const [inspection] = await inspectIndexPlan(
        connection.db,
        bookingAppointmentIndexPlan,
        {
          maxTimeMS: 2000,
        },
      );
      const required = inspection.planned.find(({ name }) => name === index);
      if (
        !inspection.existing.some((candidate) =>
          matchesCatalogIndex(candidate, required),
        )
      )
        fail('APPOINTMENT_INDEXES_REQUIRED', 503);
      session = await connection.startSession();
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        maxCommitTimeMS: 2000,
      });
      const context = await checkContext(
        ctx,
        patientId,
        session,
        new Date(clock()),
      );
      const result = await work(context);
      await session.commitTransaction();
      await checkContext(
        ctx,
        patientId,
        null,
        new Date(clock()),
        context.authority.guardianId,
      );
      return result;
    } catch (error) {
      if (error instanceof AppointmentError) throw error;
      fail('APPOINTMENTS_UNAVAILABLE', 503);
    } finally {
      await session?.endSession().catch(() => {});
    }
  }
  return {
    list: (ctx, { patientId, group, page, status }) =>
      withPatient(
        ctx,
        patientId,
        appointmentHistoryIndex,
        async ({ options }) => {
          const size = 20;
          const allowed = groups[group];
          const filter = status
            ? allowed.filter((state) => state === status)
            : allowed;
          const rows = await Appointment.find({
            patientId,
            status: { $in: filter },
          })
            .select(fields)
            .sort({ 'requested.start': -1, _id: -1 })
            .skip((page - 1) * size)
            .limit(size + 1)
            .session(options.session)
            .maxTimeMS(2000)
            .lean();
          return {
            page,
            size,
            hasNext: page < 50 && rows.length > size,
            capped: page === 50 && rows.length > size,
            rows: rows
              .slice(0, size)
              .map((row) => patientProjection(row, { now: options.now })),
          };
        },
      ),
    detail: (ctx, { patientId }, appointmentId) =>
      withPatient(
        ctx,
        patientId,
        'appointmentId_1',
        async ({ principal, patient, options }) => {
          const row = await Appointment.findOne({ patientId, appointmentId })
            .select(fields + ' reason publicReason')
            .session(options.session)
            .maxTimeMS(2000)
            .lean();
          if (!row) missing();
          let canRequest = false;
          if (row.status === 'PENDING_APPROVAL') {
            try {
              await patientAuthority(
                principal,
                patient,
                'REQUEST_APPOINTMENT',
                options,
              );
              canRequest = true;
            } catch (error) {
              if (!(error instanceof AppointmentError) || error.status !== 404)
                throw error;
            }
          }
          return patientProjection(row, {
            now: options.now,
            detail: true,
            canRequest,
          });
        },
      ),
  };
}
