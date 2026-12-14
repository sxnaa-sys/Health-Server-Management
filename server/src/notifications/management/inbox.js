import {
  patientAuthority,
  patientSource,
  same,
  source,
} from '../../appointments/access.js';
import { Appointment } from '../../appointments/models.js';
import { AuditLog, User } from '../../auth/models.js';
import { eventRules, fail, reminderType } from '../rules.js';
import { AppointmentInbox } from './inbox-model.js';
import { notificationManagementStore } from './store.js';

const viewScope = 'VIEW_APPOINTMENTS';
const projection = {
  appointmentId: 1,
  appointmentReference: 1,
  appointmentVersion: 1,
  type: 1,
  occurredAt: 1,
  start: 1,
  end: 1,
  readAt: 1,
};
const maxMark = 100;

export async function captureInbox(row, event, options) {
  const { session, now, lock, pilot } = options;
  const requester = await source(
    User,
    row.requesterId,
    'status role',
    session,
    lock,
    2000,
  );
  if (requester?.status !== 'ACTIVE' || requester.role !== 'PATIENT') return;
  try {
    const authority = await patientAuthority(
      {
        role: 'PATIENT',
        userId: String(requester._id),
        accountStatus: requester.status,
      },
      await patientSource(row.patientId, session, lock, 2000),
      viewScope,
      { session, now, lock, pilot, maxTimeMS: 2000 },
      row.guardianId,
    );
    if (
      authority.kind !== row.requesterKind ||
      !same(authority.guardianId, row.guardianId)
    )
      return;
  } catch (error) {
    if (error.code === 'APPOINTMENT_NOT_FOUND') return;
    throw error;
  }
  // The source audit or reminder identity already exists in the calling transaction.
  await AppointmentInbox.create(
    [
      {
        sourceId: String(event.id),
        type: event.type,
        appointmentId: row._id,
        appointmentReference: row.appointmentId,
        appointmentVersion: event.version,
        patientId: row.patientId,
        recipientId: row.requesterId,
        guardianId: row.guardianId,
        start: event.placement?.start,
        end: event.placement?.end,
        occurredAt: event.occurredAt,
        createdAt: now,
      },
    ],
    { session },
  );
}

export function inboxOperations(env, clock) {
  const transact = notificationManagementStore(env, clock);
  const use = (ctx, patientId, work, lock = false) =>
    transact(
      'PATIENT',
      ctx,
      async (options) => {
        const { principal, session } = options;
        const patient = await patientSource(patientId, session, lock, 2000);
        const authority = await patientAuthority(
          principal,
          patient,
          viewScope,
          options,
        );
        return work(
          {
            recipientId: principal.userId,
            patientId,
            guardianId: authority.guardianId ?? null,
          },
          options,
        );
      },
      { lock, readiness: 'inbox' },
    );

  async function project(rows, session) {
    const ids = rows.map((row) => row.appointmentId);
    const appointments = await Appointment.find(
      { _id: { $in: ids } },
      'appointmentId patientId status scheduled',
    )
      .session(session)
      .maxTimeMS(2000)
      .lean();
    const changes = ids.length
      ? await AuditLog.aggregate([
          {
            $match: {
              resourceType: 'APPOINTMENT',
              eventType: 'APPOINTMENT_RESCHEDULED',
              outcome: 'SUCCESS',
              targetReference: { $in: ids },
              'appointmentChange.intervalChanged': true,
            },
          },
          {
            $group: {
              _id: '$targetReference',
              version: { $max: '$appointmentChange.version' },
            },
          },
        ])
          .session(session)
          .option({ maxTimeMS: 2000 })
      : [];
    const current = new Map(appointments.map((row) => [String(row._id), row]));
    const schedules = new Map(
      changes.map((row) => [String(row._id), row.version]),
    );
    return rows.map((row) => {
      const appointment = current.get(String(row.appointmentId));
      const expected =
        row.type === reminderType ? 'CONFIRMED' : eventRules[row.type].to;
      const replaced =
        expected === 'CONFIRMED' &&
        (+appointment?.scheduled?.start !== +row.start ||
          +appointment?.scheduled?.end !== +row.end ||
          (schedules.get(String(row.appointmentId)) ?? 0) >
            row.appointmentVersion);
      return {
        id: String(row._id),
        type: row.type,
        appointmentReference: row.appointmentReference,
        occurredAt: row.occurredAt,
        readAt: row.readAt,
        start: row.start,
        historical: !appointment || appointment.status !== expected || replaced,
        canViewAppointment: Boolean(appointment),
      };
    });
  }

  return {
    list: (ctx, { patientId, filter, page, limit }) =>
      use(ctx, patientId, async (scope, { session }) => {
        const found = await AppointmentInbox.find(
          { ...scope, ...(filter === 'unread' && { readAt: null }) },
          projection,
        )
          .sort({ occurredAt: -1, _id: -1 })
          .skip((page - 1) * limit)
          .limit(limit + 1)
          .session(session)
          .maxTimeMS(2000)
          .lean();
        return {
          rows: await project(found.slice(0, limit), session),
          hasMore: found.length > limit,
        };
      }),
    count: (ctx, patientId) =>
      use(ctx, patientId, async (scope, { session }) => ({
        unread: await AppointmentInbox.countDocuments({
          ...scope,
          readAt: null,
        })
          .session(session)
          .maxTimeMS(2000),
      })),
    detail: (ctx, patientId, id) =>
      use(ctx, patientId, async (scope, { session }) => {
        const row = await AppointmentInbox.findOne(
          { ...scope, _id: id },
          projection,
        )
          .session(session)
          .maxTimeMS(2000)
          .lean();
        if (!row) fail('NOTIFICATION_NOT_FOUND', 404);
        return (await project([row], session))[0];
      }),
    mark: (ctx, patientId, id, read) =>
      use(
        ctx,
        patientId,
        async (scope, { session, now }) => {
          const row = await AppointmentInbox.findOne(
            { ...scope, _id: id },
            'readAt',
          )
            .session(session)
            .maxTimeMS(2000);
          if (!row) fail('NOTIFICATION_NOT_FOUND', 404);
          if (Boolean(row.readAt) !== read) {
            row.readAt = read ? now : null;
            await row.save({ session });
          }
          return { readAt: row.readAt };
        },
        true,
      ),
    markAll(ctx, patientId) {
      let selected;
      return use(
        ctx,
        patientId,
        async (scope, { session, now }) => {
          selected ??= (
            await AppointmentInbox.find({ ...scope, readAt: null }, '_id')
              .sort({ occurredAt: -1, _id: -1 })
              .limit(maxMark)
              .session(session)
              .maxTimeMS(2000)
              .lean()
          ).map((row) => row._id);
          const result = await AppointmentInbox.updateMany(
            { ...scope, readAt: null, _id: { $in: selected } },
            { $set: { readAt: now } },
            { session, maxTimeMS: 2000 },
          );
          return {
            marked: result.modifiedCount,
            remaining: Boolean(
              await AppointmentInbox.exists({ ...scope, readAt: null })
                .session(session)
                .maxTimeMS(2000),
            ),
          };
        },
        true,
      );
    },
  };
}
