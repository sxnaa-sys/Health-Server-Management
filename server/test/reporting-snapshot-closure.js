import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import mongoose, { Types } from 'mongoose';
import { Appointment } from '../src/appointments/models.js';
import { AuditLog } from '../src/auth/models.js';
import { ClinicalRecord } from '../src/patients/models.js';
import { historicalOutcomesPipeline } from '../src/reporting/doctor-workload.js';

const marker = 'SYNTHETIC_CLOSURE_SOURCE_PRIVATE';
const identities = () => new Types.ObjectId();

export async function exerciseCriticalSnapshots({
  read,
  result,
  render,
  signIn,
  advance,
  scope,
}) {
  const start = new Date(scope.startDate + 'T10:00:00+08:00');
  const end = new Date(+start + 30 * 60000);
  const completed = new Date(+start + 20 * 60000);
  const originalDoctor = identities();
  const nextDoctor = identities();
  const originalPlacement = { start, end };
  const nextPlacement = {
    start: new Date(+start + 60 * 60000),
    end: new Date(+end + 60 * 60000),
  };
  const cases = [
    {
      name: 'confirmation',
      before: 'PENDING_APPROVAL',
      update: { status: 'CONFIRMED', scheduled: originalPlacement },
      event: 'CONFIRMED',
    },
    {
      name: 'rejection',
      before: 'PENDING_APPROVAL',
      update: { status: 'REJECTED' },
      event: 'REJECTED',
    },
    {
      name: 'cancellation',
      before: 'CONFIRMED',
      update: { status: 'CANCELLED' },
      event: 'CANCELLED',
      format: 'csv',
    },
    {
      name: 'explicit no-show',
      before: 'CONFIRMED',
      update: { status: 'NO_SHOW' },
      event: 'NO_SHOW',
      format: 'pdf',
    },
    {
      name: 'completion',
      before: 'IN_PROGRESS',
      update: { status: 'COMPLETED', completedAt: completed },
      event: 'COMPLETED',
      format: 'print',
    },
    {
      name: 'assignment',
      before: 'CONFIRMED',
      unassigned: true,
      update: { doctorId: originalDoctor },
      event: 'RESCHEDULED',
      format: 'csv',
    },
    {
      name: 'reassignment',
      before: 'CONFIRMED',
      update: { doctorId: nextDoctor },
      event: 'RESCHEDULED',
      format: 'pdf',
    },
    {
      name: 'interval-changing rescheduling',
      before: 'CONFIRMED',
      update: { scheduled: nextPlacement, doctorId: nextDoctor },
      event: 'RESCHEDULED',
      format: 'print',
    },
    {
      name: 'consultation start',
      before: 'CONFIRMED',
      update: { status: 'IN_PROGRESS', startedAt: start },
      event: 'STARTED',
      duration: true,
    },
    {
      name: 'clinical finalization alone',
      before: 'IN_PROGRESS',
      update: {},
      clinical: true,
      duration: true,
    },
    {
      name: 'explicit completion after finalization',
      before: 'IN_PROGRESS',
      update: { status: 'COMPLETED', completedAt: completed },
      event: 'COMPLETED',
      duration: true,
      format: 'csv',
    },
    {
      name: 'contradictory duration timestamp',
      before: 'COMPLETED',
      update: { startedAt: end },
      duration: true,
      format: 'pdf',
    },
    {
      name: 'rolled-back rescheduling',
      before: 'CONFIRMED',
      update: { scheduled: nextPlacement },
      event: 'RESCHEDULED',
      rollback: true,
      format: 'print',
    },
  ];
  const evidence = [];
  let staff;
  for (const [index, scenario] of cases.entries()) {
    advance();
    if (index % 4 === 0) staff = (await signIn()).agent;
    const appointmentId = identities();
    const clinicalId = identities();
    const eventId = identities();
    const filter = { _id: appointmentId };
    const auditFilter = { targetReference: appointmentId };
    const clinicalFilter = { _id: clinicalId };
    const base = {
      ...filter,
      appointmentId: 'MH-A-19851' + String(index).padStart(2, '0'),
      status: scenario.before,
      scheduled: originalPlacement,
      createdAt: start,
      ...(!scenario.unassigned && { doctorId: originalDoctor }),
      ...(['IN_PROGRESS', 'COMPLETED'].includes(scenario.before) && {
        startedAt: start,
      }),
      ...(scenario.before === 'COMPLETED' && { completedAt: completed }),
      reason: marker,
    };
    await Appointment.collection.insertOne(base);
    await ClinicalRecord.collection.insertOne({
      ...clinicalFilter,
      kind: 'ENCOUNTER',
      status: index === 10 ? 'FINALIZED' : 'DRAFT',
      patientProfileId: identities(),
      payload: { encounter: { appointmentId }, note: marker },
    });
    const change = (action, occurredAt, from, to, _id = identities()) => ({
      _id,
      eventType: 'APPOINTMENT_' + action,
      resourceType: 'APPOINTMENT',
      targetReference: appointmentId,
      occurredAt,
      outcome: 'SUCCESS',
      appointmentChange: {
        from,
        to,
        actorKind:
          scenario.duration || action === 'COMPLETED' ? 'DOCTOR' : 'ADMIN',
        version: 1,
        previous: {
          ...originalPlacement,
          ...(!scenario.unassigned && { doctorId: originalDoctor }),
        },
        current: {
          ...(scenario.update.scheduled ?? originalPlacement),
          doctorId: scenario.update.doctorId ?? originalDoctor,
        },
        intervalChanged: Boolean(
          scenario.update.scheduled &&
          scenario.update.scheduled !== originalPlacement,
        ),
      },
    });
    if (base.startedAt)
      await AuditLog.collection.insertOne(
        change('STARTED', start, 'CONFIRMED', 'IN_PROGRESS'),
      );
    if (base.completedAt)
      await AuditLog.collection.insertOne(
        change('COMPLETED', completed, 'IN_PROGRESS', 'COMPLETED'),
      );
    const view = async (session) => {
      const options = session ? { session } : {};
      return {
        appointment: await Appointment.collection.findOne(filter, options),
        events: await AuditLog.collection
          .find(auditFilter, options)
          .sort({ _id: 1 })
          .toArray(),
        clinical: await ClinicalRecord.collection.findOne(
          clinicalFilter,
          options,
        ),
      };
    };
    const mutate = async () => {
      const session = await mongoose.connection.startSession();
      try {
        session.startTransaction();
        if (Object.keys(scenario.update).length)
          await Appointment.collection.updateOne(
            filter,
            { $set: scenario.update },
            { session },
          );
        if (scenario.clinical)
          await ClinicalRecord.collection.updateOne(
            clinicalFilter,
            { $set: { status: 'FINALIZED' } },
            { session },
          );
        if (scenario.event)
          await AuditLog.collection.insertOne(
            change(
              scenario.event,
              scenario.event === 'STARTED' ? start : completed,
              scenario.before,
              scenario.update.status ?? scenario.before,
              eventId,
            ),
            { session },
          );
        if (scenario.rollback) await session.abortTransaction();
        else await session.commitTransaction();
      } finally {
        await session.endSession();
      }
    };
    try {
      const before = await view();
      let reached = false;
      let after;
      const aggregate = Appointment.aggregate;
      try {
        Appointment.aggregate = function (...args) {
          const query = aggregate.apply(this, args);
          const exec = query.exec.bind(query);
          query.exec = async () => {
            const rows = await exec();
            if (reached) return rows;
            const session = query.options.session;
            assert(session?.inTransaction());
            reached = true;
            assert.deepEqual(await view(session), before, scenario.name);
            const durationPipeline = [
              { $match: filter },
              ...historicalOutcomesPipeline(),
            ];
            const durationBefore = scenario.duration
              ? await Appointment.collection
                  .aggregate(durationPipeline, { session })
                  .toArray()
              : undefined;
            await mutate();
            after = await view();
            assert.deepEqual(await view(session), before, scenario.name);
            if (scenario.duration) {
              const pinned = await Appointment.collection
                .aggregate(durationPipeline, { session })
                .toArray();
              assert.deepEqual(pinned, durationBefore, scenario.name);
              const later = await Appointment.collection
                .aggregate(durationPipeline)
                .toArray();
              if (scenario.clinical || scenario.event === 'STARTED')
                assert.deepEqual(later, durationBefore);
              else assert.notDeepEqual(later, durationBefore);
            }
            return rows;
          };
          return query;
        };
        const report = scenario.duration
          ? 'doctor_consultation_duration'
          : 'appointment_outcome_rates';
        const reportPath = scenario.duration
          ? '/admin/reporting/doctors/consultation-duration'
          : '/admin/reporting/appointments/outcomes';
        if (!scenario.format) {
          const data = result(
            await read(staff, reportPath).query(scope).expect(200),
          );
          assert.equal(data.availability, 'unavailable');
          assert.doesNotMatch(JSON.stringify(data), new RegExp(marker));
        } else {
          const path =
            scenario.format === 'print'
              ? '/print'
              : '/export/' + scenario.format;
          const response = await render(staff, path, {
            ...scope,
            report,
            locale: 'en',
          });
          assert.equal(
            response.status,
            200,
            response.body.subarray(0, 200).toString(),
          );
          const publicOutput =
            scenario.format === 'pdf'
              ? execFileSync('pdftotext', ['-', '-'], {
                  input: response.body,
                }).toString()
              : response.body.toString();
          assert.match(publicOutput, /withheld/i);
          assert(!publicOutput.includes(marker));
          assert(!publicOutput.includes(base.appointmentId));
        }
        assert(reached, scenario.name);
      } finally {
        Appointment.aggregate = aggregate;
      }
      if (scenario.rollback) assert.deepEqual(after, before);
      else assert.notDeepEqual(after, before);
      if (scenario.event && !scenario.rollback)
        assert(after.events.some(({ _id }) => _id.equals(eventId)));
      assert.equal(
        after.appointment.appointmentId,
        before.appointment.appointmentId,
      );
      assert.equal(
        after.appointment.createdAt.getTime(),
        before.appointment.createdAt.getTime(),
      );
      assert.deepEqual(
        await view(),
        after,
        'Reporting must not modify the committed sources',
      );
      evidence.push({
        name: scenario.name,
        output: scenario.format ?? 'JSON',
        pinned: true,
        committed: !scenario.rollback,
      });
    } finally {
      await AuditLog.collection.deleteMany(auditFilter);
      await ClinicalRecord.collection.deleteOne(clinicalFilter);
      await Appointment.collection.deleteOne(filter);
    }
  }
  return evidence;
}
