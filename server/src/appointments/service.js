import { managementEnabled } from '../notifications/management/config.js';
import { captureInbox } from '../notifications/management/inbox.js';
import { requireInboxCapture } from '../notifications/management/store.js';
import { requireReminderPlanning } from '../notifications/reminder-processing.js';
import { adminDecisions, commandDigest } from './admin/rules.js';
import { managementIndexesReady } from './admin/indexes.js';
import { doctorDecisions } from './doctor/rules.js';
import { doctorAppointmentIndexesReady } from './doctor/indexes.js';
import {
  beginConsultation,
  clinicalAccess,
  linkedConsultation,
} from './doctor/consultation.js';
import mongoose from 'mongoose';
import { kickAppointmentEvent } from '../notifications/appointment-events.js';
import {
  appointmentEventProcessing,
  appointmentEventsEnabled,
  captureAppointmentEvent,
  capturesEvent,
  intervalChanged,
} from '../notifications/appointment-events.js';
import { availabilityDatabaseAllowed } from './availability/service.js';
import { availabilityIndexesReady } from './availability/indexes.js';
import {
  bookingSubmission,
  bookingDigest,
  reference,
} from './booking/rules.js';
import { validateBookingPlacement } from './booking/placement.js';
import { patientProjection } from './booking/reads.js';
import { AuditLog, DoctorProfile, User } from '../auth/models.js';
import { staffWorkflowEnvironment } from '../auth/staff/local-admin.js';
import { objectId } from '../auth/validation.js';
import { catalogReadiness } from '../catalog/indexes.js';
import { allocateCatalogId } from '../catalog/service.js';
import { scheduleReadiness } from '../scheduling/indexes.js';
import { directoryReadiness } from '../service-access/indexes.js';
import {
  access,
  actor,
  missing,
  patientAuthority,
  patientIsActive,
  patientSource,
  source,
} from './access.js';
import {
  appointmentReadiness,
  syntheticAppointmentDatabase,
} from './indexes.js';
import { Appointment } from './models.js';
import {
  assessReview,
  preferredDoctor,
  publishedService,
  reserve,
  serviceSource,
} from './reservations.js';
import {
  AppointmentError,
  actions,
  decisions,
  digest,
  fail,
  future,
  interval,
  submission,
  timezone,
} from './rules.js';

const requestScope = 'REQUEST_APPOINTMENT';
const viewScope = 'VIEW_APPOINTMENTS';
const versionOf = (row) => row.__v ?? 0;
const submissionReceipt = (row) => ({
  id: String(row._id),
  appointmentId: row.appointmentId,
  requested: row.requested.toObject(),
});
const placement = (row) =>
  row.scheduled && {
    doctorId: row.doctorId,
    start: row.scheduled.start,
    end: row.scheduled.end,
  };

function audit(ctx, row, eventType, session, now, change, command) {
  return AuditLog.create(
    [
      {
        eventType,
        resourceType: 'APPOINTMENT',
        actorAccountId: ctx.principal.userId,
        targetReference: row._id,
        metadata: { role: ctx.principal.role },
        outcome: 'SUCCESS',
        requestId: ctx.requestId,
        occurredAt: now,
        appointmentChange: change,
        ...command,
      },
    ],
    { session },
  );
}

const receipt = (row) => ({
  id: String(row._id),
  appointmentId: row.appointmentId,
  status: row.status,
  version: versionOf(row),
});

function projection(row, kind, review) {
  const admin = kind === 'ADMIN';
  const { code, name, duration, version } = row.serviceSnapshot;
  return {
    ...receipt(row),
    service: { code, name, duration, ...(admin && { version }) },
    timezone: row.timezone,
    requested: row.requested.toObject(),
    scheduled: row.scheduled?.toObject(),
    reviewRequired: Boolean(review),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    reason: row.reason,
    ...(kind === 'DOCTOR' && { patientId: String(row.patientId) }),
    ...(admin && {
      patientId: String(row.patientId),
      serviceId: String(row.serviceId),
      assignedDoctorId: row.doctorId?.toString(),
      preferredDoctorId: row.preferredDoctorId?.toString(),
      requesterId: String(row.requesterId),
      requesterKind: row.requesterKind,
      guardianId: row.guardianId?.toString(),
      notes: row.notes,
      decision: row.decision?.toObject(),
      reviewReason: review?.reason,
      reviewSources: review?.sources,
      observedRevisions: review?.observed,
      review: row.review?.toObject(),
      baseline: row.baseline?.toObject(),
    }),
  };
}

export async function activeRequester(row, patient, options) {
  if (!patientIsActive(patient)) fail('APPOINTMENT_PATIENT_UNAVAILABLE');
  const account = await source(
    User,
    row.requesterId,
    'role status',
    options.session,
    options.lock,
  );
  if (account?.role !== 'PATIENT' || account.status !== 'ACTIVE')
    fail('APPOINTMENT_REQUESTER_UNAVAILABLE');
  try {
    const authority = await patientAuthority(
      {
        role: 'PATIENT',
        accountStatus: 'ACTIVE',
        userId: String(row.requesterId),
      },
      patient,
      requestScope,
      options,
      row.guardianId,
    );
    if (authority.kind === row.requesterKind) return;
  } catch (error) {
    if (!(error instanceof AppointmentError)) throw error;
  }
  fail('APPOINTMENT_REQUESTER_UNAVAILABLE');
}

function allowedDatabase(env, db) {
  if (env.STAFF_MFA_ENABLED !== 'true' || !db) return false;
  if (env.NODE_ENV === 'test') return syntheticAppointmentDatabase(db);
  if (!staffWorkflowEnvironment(env)) return false;
  return availabilityDatabaseAllowed(env, db);
}

const checked = (schema, value) => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail('INVALID_APPOINTMENT_REQUEST', 400);
  return parsed.data;
};

// ctx must come from authenticated server context, never from request input.
export function appointmentServices(
  env,
  { clock = Date.now, testEventHandoff } = {},
) {
  const handoff =
    process.env.NODE_ENV === 'test' && testEventHandoff
      ? testEventHandoff
      : kickAppointmentEvent;
  const events = appointmentEventProcessing(env, { clock });
  const pilot = env.GUARDIAN_REVIEW_ENABLED === 'true';
  async function use(
    work,
    {
      write = false,
      directory = false,
      schedule = false,
      portal = false,
      management = false,
      doctorCommand = false,
    } = {},
  ) {
    const connection = mongoose.connection;
    try {
      if (!allowedDatabase(env, connection.db))
        fail('APPOINTMENTS_UNAVAILABLE', 503);
      if (
        write &&
        (!(await appointmentReadiness(connection.db)).ready ||
          ((directory || schedule) &&
            !(await catalogReadiness(connection.db)).ready) ||
          (directory && !(await directoryReadiness(connection.db)).ready) ||
          (schedule && !(await scheduleReadiness(connection.db)).ready) ||
          ((management || doctorCommand) &&
            !(await managementIndexesReady(connection.db, true))) ||
          (doctorCommand &&
            !(await doctorAppointmentIndexesReady(
              connection.db,
              'consultation',
            ))) ||
          (portal && !(await availabilityIndexesReady(connection.db, 2000))))
      )
        fail('APPOINTMENT_INDEXES_REQUIRED', 503);
      const transaction = () =>
        connection.transaction(
          (session) =>
            work({ session, pilot, lock: write, now: new Date(clock()) }),
          {
            readConcern: { level: 'snapshot' },
            writeConcern: { w: 'majority' },
            maxCommitTimeMS: 10000,
          },
        );
      try {
        return await transaction();
      } catch (error) {
        // MongoDB can return a duplicate key when two transactions first
        // upsert the named counter. Replay that specific aborted transaction once.
        if (directory && error.code === 11000 && error.keyValue?._id === 'MH-A')
          return await transaction();
        throw error;
      }
    } catch (error) {
      if (error instanceof AppointmentError) throw error;
      if (error.name === 'VersionError' || error.code === 11000)
        fail('APPOINTMENT_CONFLICT');
      fail('APPOINTMENTS_UNAVAILABLE', 503);
    }
  }

  const submit = (ctx, input, portal = false) =>
    use(
      async (options) => {
        const data = checked(portal ? bookingSubmission : submission, input);
        const { session, now } = options;
        const principal = await actor(ctx, session, true);
        if (principal.role !== 'PATIENT') fail('APPOINTMENT_DENIED', 403);
        const patient = await patientSource(data.patientId, session, true);
        const { kind, guardianId } = await patientAuthority(
          principal,
          patient,
          requestScope,
          options,
        );
        const scope = {
          requesterId: principal.userId,
          patientId: patient._id,
          key: data.key,
        };
        const hash = portal ? bookingDigest(data) : digest(data);
        const prior = await Appointment.findOne(scope)
          .select('+digest')
          .session(session);
        if (prior) {
          if (prior.digest !== hash) fail('APPOINTMENT_IDEMPOTENCY_CONFLICT');
          if (portal) return patientProjection(prior, { now, detail: true });
          return kind === 'GUARDIAN'
            ? submissionReceipt(prior)
            : projection(prior, kind, await assessReview(prior, session));
        }

        let service;
        let preferred;
        if (portal) {
          ({ service, preferred } = await validateBookingPlacement(
            env,
            data,
            session,
            now,
          ));
        } else {
          service = await serviceSource(data.serviceId, session, true);
          await publishedService(service, session);
          if (data.preferredDoctorId)
            await preferredDoctor(
              data.preferredDoctorId,
              data.serviceId,
              session,
            );
        }
        const requested = interval(data.requested, service.durationMinutes);
        future(requested, now);
        const [row] = await Appointment.create(
          [
            {
              ...scope,
              appointmentId: await allocateCatalogId('MH-A', session),
              requesterKind: kind,
              guardianId,
              serviceId: service._id,
              serviceSnapshot: {
                code: service.serviceId,
                name: service.name,
                preparation: service.preparation,
                duration: service.durationMinutes,
                version: service.__v ?? 0,
              },
              preferredDoctorId: preferred?._id ?? data.preferredDoctorId,
              preferredDoctorName: preferred?.displayName,
              status: 'PENDING_APPROVAL',
              timezone,
              requested,
              reason: data.reason,
              digest: hash,
            },
          ],
          { session },
        );
        await audit(ctx, row, 'APPOINTMENT_REQUESTED', session, now, {
          to: row.status,
          version: versionOf(row),
          actorKind: kind,
        });
        if (portal) return patientProjection(row, { now, detail: true });
        return kind === 'GUARDIAN'
          ? submissionReceipt(row)
          : projection(row, kind);
      },
      { write: true, directory: true, portal },
    );

  const decide = async (ctx, appointment, action, input, mode) => {
    const management = mode === 'admin';
    const doctorCommand = mode === 'doctor';
    const keyed = management || doctorCommand;
    const schemas = management
      ? adminDecisions
      : doctorCommand
        ? doctorDecisions
        : decisions;
    if (!Object.hasOwn(schemas, action))
      fail('INVALID_APPOINTMENT_REQUEST', 400);
    const smsEvents = appointmentEventsEnabled(env);
    const inboxEvents = managementEnabled(env);
    const eventId =
      smsEvents || inboxEvents ? new mongoose.Types.ObjectId() : undefined;
    let committedEvent;
    const result = await use(
      async (options) => {
        committedEvent = undefined;
        const id = checked(
          action === 'withdraw' || keyed ? reference : objectId,
          appointment,
        );
        const data = checked(schemas[action], input);
        const { session, now } = options;
        const principal = await actor(ctx, session, true);
        if (
          (management && principal.role !== 'ADMIN') ||
          (doctorCommand && principal.role !== 'DOCTOR')
        )
          fail('APPOINTMENT_DENIED', 403);
        const rule = actions[action];
        if (
          !rule.roles.some(
            (role) =>
              role === principal.role ||
              (role === 'GUARDIAN' && principal.role === 'PATIENT'),
          )
        )
          fail('APPOINTMENT_DENIED', 403);
        const row = await (
          action === 'withdraw'
            ? Appointment.findOne({
                appointmentId: id,
                patientId: ctx.patientId,
              })
            : keyed
              ? Appointment.findOne({ appointmentId: id })
              : Appointment.findById(id)
        )
          .select(principal.role === 'ADMIN' ? '+notes' : '')
          .session(session);
        if (!row) missing();
        const { kind } = await access(
          principal,
          row,
          requestScope,
          options,
          ctx.patientId,
        );
        if (!rule.roles.includes(kind)) fail('APPOINTMENT_DENIED', 403);
        let command;
        let consultation;
        if (keyed) {
          const hash = commandDigest(action, data);
          const previousCommand = await AuditLog.findOne({
            resourceType: 'APPOINTMENT',
            actorAccountId: principal.userId,
            targetReference: row._id,
            appointmentCommandKey: data.key,
          })
            .select('+appointmentCommandDigest appointmentChange')
            .session(session)
            .lean();
          if (previousCommand) {
            if (doctorCommand && action !== 'noShow') {
              if (!(await clinicalAccess(principal, row, session, true)))
                fail('APPOINTMENT_CLINICAL_ACCESS_REQUIRED', 403);
              consultation = await linkedConsultation(row, session);
              if (
                !consultation ||
                String(consultation._id) !==
                  String(previousCommand.appointmentChange.consultationId)
              )
                fail('APPOINTMENT_CONSULTATION_CONFLICT');
            }
            if (previousCommand.appointmentCommandDigest !== hash)
              fail('APPOINTMENT_IDEMPOTENCY_CONFLICT');
            return {
              ...receipt(row),
              replayed: true,
              committedVersion: previousCommand.appointmentChange.version,
              ...(consultation && { consultationId: String(consultation._id) }),
            };
          }
          command = {
            appointmentCommandKey: data.key,
            appointmentCommandDigest: hash,
          };
        }
        if (versionOf(row) !== data.version) fail('APPOINTMENT_STALE');
        if (!rule.from.includes(row.status))
          fail('INVALID_APPOINTMENT_TRANSITION');

        const from = row.status;
        const previous = placement(row);
        let reason;
        let reviewResolved;
        if (action === 'approve' || action === 'reschedule') {
          const patient = await patientSource(row.patientId, session, true);
          if (!patientIsActive(patient))
            fail('APPOINTMENT_PATIENT_UNAVAILABLE');
          if (action === 'approve')
            await activeRequester(row, patient, options);
          const minutes = row.serviceSnapshot.duration;
          const range =
            management && action === 'approve'
              ? row.requested
              : interval(data.scheduled, minutes);
          if (
            management &&
            row.preferredDoctorId &&
            String(row.preferredDoctorId) !== data.doctorId &&
            (action === 'approve' || String(row.doctorId) !== data.doctorId) &&
            !data.alternative
          )
            fail('APPOINTMENT_ALTERNATIVE_REQUIRED', 400);
          future(range, now);
          if (action === 'reschedule') {
            reviewResolved = Boolean(await assessReview(row, session));
            reason = data.reason;
          }
          row.baseline = await reserve(row, data.doctorId, range, minutes, {
            session,
            approval: action === 'approve',
          });
          row.doctorId = data.doctorId;
          row.assignedDoctorName = (
            await source(
              DoctorProfile,
              row.doctorId,
              'displayName',
              session,
              false,
            )
          )?.displayName;
          row.scheduled = range;
          row.review = undefined;
        }
        if (action === 'cancel' && row.scheduled) {
          future(row.scheduled, now);
          if (management)
            reviewResolved = Boolean(await assessReview(row, session));
        }
        if (action === 'resolve') {
          if (!(await assessReview(row, session)))
            fail('APPOINTMENT_REVIEW_UNAVAILABLE');
          const patient = await patientSource(row.patientId, session, true);
          if (!patientIsActive(patient))
            fail('APPOINTMENT_PATIENT_UNAVAILABLE');
          row.baseline = await reserve(
            row,
            String(row.doctorId),
            row.scheduled,
            row.serviceSnapshot.duration,
            { session },
          );
          row.review = undefined;
          reviewResolved = true;
          reason = data.reason;
        }
        if (
          action === 'complete' ||
          (action === 'noShow' && kind === 'DOCTOR')
        ) {
          await source(DoctorProfile, row.doctorId, '_id', session, true);
        }
        if (action === 'begin') {
          if (now < row.scheduled.start || now >= row.scheduled.end)
            fail('APPOINTMENT_OUTSIDE_INTERVAL');
          if (await assessReview(row, session, true))
            fail('APPOINTMENT_REVIEW_REQUIRED');
        }
        if (action === 'noShow' && now < row.scheduled.end)
          fail('APPOINTMENT_OUTSIDE_INTERVAL');
        if (doctorCommand) {
          if (action === 'noShow') {
            if (row.startedAt || (await linkedConsultation(row, session)))
              fail('APPOINTMENT_CONSULTATION_CONFLICT');
          } else {
            if (!(await clinicalAccess(principal, row, session, true)))
              fail('APPOINTMENT_CLINICAL_ACCESS_REQUIRED', 403);
            if (action === 'begin') {
              consultation = await beginConsultation(ctx, row, session, now);
              row.startedAt = now;
            } else {
              consultation = await linkedConsultation(row, session);
              if (consultation?.status !== 'FINALIZED')
                fail('APPOINTMENT_CONSULTATION_NOT_FINALIZED');
              const detected = await assessReview(row, session, true, true);
              if (detected && !row.review) {
                reason = detected.reason;
                row.review = {
                  ...detected,
                  detectedAt: now,
                  detectedBy: principal.userId,
                };
              }
              row.completedAt = now;
            }
          }
        }
        if (action === 'review') {
          const detected = await assessReview(row, session, true);
          if (!detected || row.review) fail('APPOINTMENT_REVIEW_UNAVAILABLE');
          reason = detected.reason;
          row.review = {
            ...detected,
            detectedAt: now,
            detectedBy: principal.userId,
          };
        }
        if (data.notes !== undefined) row.notes = data.notes;
        if (data.publicReason) row.publicReason = data.publicReason;
        row.status = rule.to;
        row.decision = {
          action,
          actor: principal.userId,
          relationship: kind,
          at: now,
          reason: data.reason ?? data.publicReason,
        };
        const inboxChange = {
          from,
          to: row.status,
          actorKind: kind,
          previous,
          current: placement(row),
        };
        const capture = eventId && capturesEvent(rule.event, inboxChange);
        if (capture && inboxEvents) await requireInboxCapture(env);
        if (capture && smsEvents && ['approve', 'reschedule'].includes(action))
          await requireReminderPlanning(env);
        await row.save({ session });
        const change = {
          from,
          to: row.status,
          version: versionOf(row),
          previous,
          current: placement(row),
          reason: reason ?? (data.reason && 'OTHER'),
          actorKind: kind,
          reviewResolved,
          alternativeReason: data.alternative?.reason,
          publicReason: data.publicReason,
          resolutionReason: action === 'resolve' ? data.reason : undefined,
          consultationId: consultation?._id,
          ...(action === 'reschedule' && {
            intervalChanged: intervalChanged(previous, placement(row)),
          }),
        };
        if (capture && smsEvents) change.notificationCaptured = true;
        const [log] = await audit(
          ctx,
          row,
          rule.event,
          session,
          now,
          change,
          capture ? { ...command, _id: eventId } : command,
        );
        if (capture && inboxEvents) {
          await captureInbox(
            row,
            {
              id: log._id,
              type: rule.event,
              version: change.version,
              placement: change.current,
              occurredAt: now,
            },
            options,
          );
        }
        if (capture && smsEvents) {
          await captureAppointmentEvent(env, ctx, row, log, session);
          committedEvent = String(log._id);
        }
        if (keyed)
          return {
            ...receipt(row),
            replayed: false,
            committedVersion: versionOf(row),
            ...(consultation && { consultationId: String(consultation._id) }),
          };
        if (action === 'withdraw') return patientProjection(row, { now });
        return kind === 'GUARDIAN'
          ? receipt(row)
          : projection(row, kind, await assessReview(row, session));
      },
      {
        write: true,
        management,
        doctorCommand,
        schedule:
          ['approve', 'reschedule', 'begin', 'review', 'resolve'].includes(
            action,
          ) ||
          (doctorCommand && action === 'complete'),
      },
    );
    if (committedEvent) handoff(events, committedEvent);
    return result;
  };

  const read = (ctx, appointment) =>
    use(async (options) => {
      const id = checked(objectId, appointment);
      const { session, now } = options;
      const principal = await actor(ctx, session, false);
      const row = await Appointment.findById(id)
        .select(principal.role === 'ADMIN' ? '+notes' : '')
        .session(session);
      if (!row) missing();
      const { kind } = await access(
        principal,
        row,
        viewScope,
        options,
        ctx.patientId,
      );
      if (kind === 'ADMIN')
        await audit(ctx, row, 'APPOINTMENT_ADMIN_READ', session, now);
      return projection(row, kind, await assessReview(row, session));
    });

  return {
    submit,
    submitBooking: (ctx, input) => submit(ctx, input, true),
    decide,
    decideAdmin: (ctx, appointment, action, input) =>
      decide(ctx, appointment, action, input, 'admin'),
    decideDoctor: (ctx, appointment, action, input) =>
      decide(ctx, appointment, action, input, 'doctor'),
    read,
  };
}
