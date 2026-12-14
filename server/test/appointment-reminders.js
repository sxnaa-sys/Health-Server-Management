import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { reminderProcessing } from '../src/notifications/reminder-processing.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import mongoose from 'mongoose';
import { appointmentServices } from '../src/appointments/service.js';
import { Appointment } from '../src/appointments/models.js';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { notificationDelivery } from '../src/notifications/delivery.js';
import { installSyntheticNotificationIndexes } from '../src/notifications/indexes.js';
import {
  deliveryQueueIndex,
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from '../src/notifications/models.js';
import { AppointmentReminder } from '../src/notifications/reminder-model.js';
import { notificationScheduler } from '../src/notifications/scheduler.js';
import { eventSystemContext } from '../src/notifications/store.js';
import { reminderType } from '../src/notifications/rules.js';
import { shiftDay } from '../src/scheduling/rules.js';

const min = 60_000;
const id = (row) => String(row._id);
const input = (row) => ({ reference: row.reference, version: row.__v });
const allPlans = (booking) =>
  AppointmentReminder.find({ appointmentReference: booking.appointmentId })
    .sort({ dueAt: 1 })
    .lean();
const stored = (plan) => AppointmentReminder.findById(plan._id).lean();
const notice = async (plan) =>
  Notification.findById((await stored(plan)).notificationId).lean();
const attempts = (row) =>
  NotificationAttempt.find({ notificationId: row._id })
    .sort({ number: 1 })
    .lean();

async function verifyWorkerProcess(env, databaseName) {
  const script = fileURLToPath(
    new URL('../../scripts/notification-scheduler.mjs', import.meta.url),
  );
  const child = spawn(process.execPath, [script, databaseName], {
    env: {
      NODE_ENV: 'test',
      MANITO_TEST_MONGO_PORT: process.env.MANITO_TEST_MONGO_PORT,
      SESSION_SECRET: env.SESSION_SECRET,
      GUARDIAN_REVIEW_ENABLED: 'true',
      NOTIFICATION_SMS_MODE: 'simulation',
      APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED: 'true',
      NOTIFICATION_SCHEDULER_ENABLED: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = once(child, 'exit');
  const deadline = setTimeout(() => child.kill('SIGKILL'), 10_000);
  try {
    const report = await Promise.race([
      once(child.stdout, 'data').then(([chunk]) =>
        JSON.parse(String(chunk).trim()),
      ),
      exited.then(() =>
        assert.fail('Isolated worker exited before its first cycle'),
      ),
    ]);
    assert.equal(report.mode, 'simulation');
    assert(report.counts.reminderPlans);
    child.kill('SIGTERM');
    assert.deepEqual(await exited, [0, null]);
  } finally {
    clearTimeout(deadline);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
  }
}

export async function exerciseAppointmentReminders(fixture) {
  const {
    env,
    db,
    clock,
    adminContext,
    find,
    submit,
    owner,
    other,
    guardian,
    profile,
    unrelated,
    dependent,
    relationship,
    ownerAgent,
    otherAgent,
    guardianAgent,
    doctorOne,
    doctorTwo,
    day,
    idempotent,
    setClock,
  } = fixture;
  const ctx = () => ({
    ...adminContext,
    requestId: randomUUID(),
    mfaVerifiedAt: clock(),
  });
  const service = appointmentServices(env, { clock });
  const legacy = appointmentServices(
    { ...env, NOTIFICATION_SCHEDULER_ENABLED: 'false' },
    { clock },
  );
  const delivery = notificationDelivery(env, { clock });
  const flaky = notificationDelivery(env, {
    clock,
    scenario: 'temporary-once',
  });
  const cases = [];
  async function grant(
    account,
    patient,
    type = reminderType,
    decision = 'GRANTED',
  ) {
    await NotificationPermission.findOneAndUpdate(
      {
        patientId: patient._id,
        recipientId: account._id,
        type,
        channel: 'SMS',
      },
      {
        $set: {
          decision,
          provenance: 'SYNTHETIC_FIXTURE',
          recordedAt: new Date(clock()),
        },
      },
      { upsert: true, runValidators: true },
    );
  }
  const submitAt = (
    index,
    minute = 480,
    session = ownerAgent,
    patient = profile,
  ) =>
    submit(session, patient, minute, {
      requested: { date: shiftDay(day, index), startMinute: minute },
    });
  const apply = async (appt, action, extra = {}, implementation = service) =>
    implementation.decideAdmin(ctx(), appt.appointmentId, action, {
      ...idempotent((await find(appt)).__v),
      ...(action === 'approve' && { doctorId: id(doctorOne) }),
      ...(action === 'cancel' && { publicReason: 'OTHER' }),
      ...extra,
    });
  const approve = (row) => apply(row, 'approve');
  const schedulers = [];
  const makeWorker = ({ interval = '60', ...options } = {}) => {
    const worker = notificationScheduler(
      { ...env, NOTIFICATION_SCHEDULER_INTERVAL_SECONDS: interval },
      { clock, ...options },
    );
    schedulers.push(worker);
    return worker;
  };
  const worker = makeWorker();
  const standby = makeWorker();
  const queue = db.collection(AppointmentReminder.collection.name);
  const install = () =>
    installSyntheticNotificationIndexes(db, {
      delivery: true,
      events: true,
      reminders: true,
    });
  let outbound = 0;
  const fetch = globalThis.fetch;
  const secure = https.request;
  const request = http.request;
  const deny = () => {
    outbound += 1;
    throw new Error('Disabled external transport');
  };
  globalThis.fetch = https.request = deny;
  http.request = function (first, ...args) {
    const host =
      typeof first === 'string' || first instanceof URL
        ? new URL(first).hostname
        : (first?.hostname ?? first?.host);
    if (!['127.0.0.1', 'localhost'].includes(host)) return deny();
    return request.call(this, first, ...args);
  };
  const started = performance.now();
  let commands = 0;
  const listener = () => {
    commands += 1;
  };
  const client = mongoose.connection.getClient();
  client.on('commandStarted', listener);
  try {
    const initial = await submitAt(0);
    const late = await submitAt(2);
    const exact = await submitAt(3);
    const moved = await submitAt(4);
    const cancelled = await submitAt(5);
    const review = await submitAt(6);
    const guardianBooking = await submitAt(7, 480, guardianAgent, dependent);
    const contact = await submitAt(8);
    const downtime = await submitAt(9);
    const archive = await submitAt(10, 480, otherAgent, unrelated);
    const bound = await submitAt(11);
    const cancelRace = await submitAt(12);
    const historic = await submitAt(0, 645);
    const eventRetry = await submitAt(0, 660, otherAgent, unrelated);
    assert.equal(await AppointmentReminder.countDocuments(), 0);
    await verifyWorkerProcess(env, db.databaseName);
    cases.push('Standalone worker initial cycle and SIGTERM shutdown');

    await grant(owner, profile);
    await grant(other, unrelated);
    await queue.dropIndex('reminder_schedule_identity');
    await assert.rejects(approve(initial), {
      code: 'APPOINTMENT_INDEXES_REQUIRED',
    });
    assert.equal((await find(initial)).status, 'PENDING_APPROVAL');
    assert.equal(await AppointmentReminder.countDocuments(), 0);
    await install();

    const originalAudit = AuditLog.create;
    AuditLog.create = async function (rows, options) {
      if (rows[0]?.eventType === 'NOTIFICATION_REMINDER_PLANNED')
        throw new Error('Synthetic planning audit fault');
      return originalAudit.call(this, rows, options);
    };
    try {
      await assert.rejects(approve(initial), {
        code: 'APPOINTMENTS_UNAVAILABLE',
      });
    } finally {
      AuditLog.create = originalAudit;
    }
    assert.equal((await find(initial)).status, 'PENDING_APPROVAL');
    assert.equal(await AppointmentReminder.countDocuments(), 0);
    await approve(initial);
    await apply(historic, 'approve', {}, legacy);
    const initialPlans = await allPlans(initial);
    assert.deepEqual(
      initialPlans.map((p) => p.offset),
      [1440, 120],
    );
    assert.equal(+initialPlans[0].start - +initialPlans[0].dueAt, 1440 * min);
    assert.equal((await allPlans(historic)).length, 0);

    await grant(other, unrelated, 'APPOINTMENT_REJECTED');
    await db
      .collection(Notification.collection.name)
      .dropIndex(deliveryQueueIndex.name);
    await apply(eventRetry, 'reject', { publicReason: 'OTHER' });
    assert.deepEqual((await worker.start()).reminderPlans, {});
    await install();
    const eventRow = await Notification.findOne({
      type: 'APPOINTMENT_REJECTED',
      appointmentReference: eventRetry.appointmentId,
    }).lean();
    assert(eventRow);
    const localEventRetry = await flaky.process(ctx(), input(eventRow));
    assert.equal(localEventRetry.status, 'FAILED');
    setClock(localEventRetry.nextAttemptAt);
    await worker.runCycle();
    assert.equal(
      (await Notification.findById(eventRow._id)).status,
      'SIMULATED',
    );
    cases.push('Existing event retry and historical appointment exclusion');

    const timerWorker = makeWorker({
      interval: '1',
      onCycle: ({ reminders }) => {
        if (reminders?.SIMULATED) observedTimer?.();
      },
    });
    let observedTimer;
    setClock(+initialPlans[0].dueAt - 1);
    await worker.runCycle();
    assert.equal((await stored(initialPlans[0])).status, 'SCHEDULED');
    await timerWorker.start();
    try {
      const timerTick = new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Automatic scheduler tick did not deliver')),
          7000,
        );
        observedTimer = () => {
          clearTimeout(timeout);
          resolve();
        };
      });
      setClock(initialPlans[0].dueAt);
      await timerTick;
    } finally {
      await timerWorker.stop();
    }
    assert.equal((await notice(initialPlans[0])).status, 'SIMULATED');
    setClock(initialPlans[1].dueAt);
    const processing = worker.runCycle();
    assert.equal(worker.runCycle(), processing);
    await Promise.all([processing, standby.start()]);
    const second = await notice(initialPlans[1]);
    assert.equal(second.status, 'SIMULATED');
    assert.equal((await attempts(second)).length, 1);
    const english = await delivery.preview(ctx(), {
      reference: second.reference,
    });
    assert.match(english.message, /Reminder for your appointment/);
    cases.push(
      'Automatic 24-hour and 2-hour reminders and competing scheduler workers',
    );

    const lateStart = +(await find(late)).requested.start;
    setClock(lateStart - 12 * 60 * min);
    await approve(late);
    const [only] = await allPlans(late);
    assert.equal((await allPlans(late)).length, 1);
    assert.equal(only.offset, 120);
    setClock(+only.expiresAt - 1);
    await worker.runCycle();
    assert.equal((await notice(only)).status, 'SIMULATED');
    cases.push(
      'Late confirmation skips elapsed offset and short downtime delivers inside window',
    );

    const exactStart = +(await find(exact)).requested.start;
    setClock(exactStart - 120 * min);
    await approve(exact);
    const [exactPlan] = await allPlans(exact);
    assert.equal(+exactPlan.dueAt, clock());
    setClock(exactPlan.expiresAt);
    await worker.runCycle();
    assert.equal((await stored(exactPlan)).status, 'EXPIRED');
    assert.equal(await notice(exactPlan), null);
    cases.push('Exact planning and expiry boundaries');

    await approve(moved);
    const originals = await allPlans(moved);
    const movedDate = shiftDay(day, 4);
    await apply(moved, 'reschedule', {
      doctorId: id(doctorTwo),
      scheduled: { date: movedDate, startMinute: 480 },
      reason: 'STAFFING_CHANGE',
    });
    assert.deepEqual(
      (await allPlans(moved)).map((row) => row._id),
      originals.map((row) => row._id),
    );
    await apply(moved, 'reschedule', {
      doctorId: id(doctorTwo),
      scheduled: { date: movedDate, startMinute: 510 },
      reason: 'SCHEDULE_CHANGE',
    });
    await apply(moved, 'reschedule', {
      doctorId: id(doctorTwo),
      scheduled: { date: movedDate, startMinute: 480 },
      reason: 'SCHEDULE_CHANGE',
    });
    const movedPlans = await allPlans(moved);
    assert.equal(movedPlans.length, 6);
    assert.equal(
      new Set(movedPlans.map((p) => String(p.sourceEventId))).size,
      3,
    );
    setClock(originals[0].dueAt);
    await worker.runCycle();
    assert.equal((await stored(originals[0])).status, 'CANCELLED');
    cases.push(
      'Rescheduling supersedes prior identity and reassignment retains it',
    );

    await approve(cancelled);
    const cancelPlans = await allPlans(cancelled);
    await apply(cancelled, 'cancel');
    setClock(cancelPlans[0].dueAt);
    await worker.runCycle();
    assert.equal((await stored(cancelPlans[0])).status, 'CANCELLED');
    cases.push('Cancellation makes undelivered work ineligible');

    await approve(review);
    const [reviewPlan, reviewLater] = await allPlans(review);
    await Appointment.collection.updateOne(
      { _id: (await find(review))._id },
      { $set: { review: { reason: 'SOURCE_CHANGED' } } },
    );
    setClock(reviewPlan.dueAt);
    await worker.runCycle();
    assert.equal((await stored(reviewPlan)).status, 'BLOCKED');
    assert.equal(await notice(reviewPlan), null);
    await apply(review, 'resolve', { reason: 'ADMINISTRATIVE_CORRECTION' });
    setClock(clock() + min);
    await worker.runCycle();
    assert.equal((await notice(reviewPlan)).status, 'SIMULATED');

    const flakyWorker = makeWorker({ scenario: 'temporary-once' });
    setClock(reviewLater.dueAt);
    await flakyWorker.start();
    const retry = await notice(reviewLater);
    assert.equal(retry.status, 'FAILED');
    assert.equal(+retry.nextAttemptAt, clock() + min);
    setClock(+retry.nextAttemptAt - 1);
    await flakyWorker.runCycle();
    assert.equal((await attempts(retry)).length, 1);
    setClock(retry.nextAttemptAt);
    await flakyWorker.runCycle();
    assert.equal((await attempts(retry)).length, 2);
    assert.equal((await notice(reviewLater)).status, 'SIMULATED');
    await flakyWorker.stop();
    cases.push(
      'Administrative review blocks without attempt and due retry runs automatically',
    );

    await User.updateOne(
      { _id: guardian._id },
      {
        $set: {
          languagePreference: 'fil',
          guardianEligibilityVerifiedAt: new Date(clock()),
        },
      },
    );
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $addToSet: { approvedScopes: 'REMINDER_PREFERENCES' } },
    );
    await grant(guardian, dependent);
    await approve(guardianBooking);
    const [guardianFirst, guardianLater] = await allPlans(guardianBooking);
    const guardianFailureWorker = makeWorker({ scenario: 'temporary-once' });
    setClock(+guardianFirst.expiresAt - 1);
    await guardianFailureWorker.start();
    const guardianFailed = await notice(guardianFirst);
    assert.equal(guardianFailed.language, 'fil');
    assert.equal(guardianFailed.reason, 'REMINDER_EXPIRED');
    assert.equal((await attempts(guardianFailed)).length, 1);
    const filipino = await delivery.preview(ctx(), {
      reference: guardianFailed.reference,
    });
    assert.match(filipino.message, /Paalala sa iyong appointment/);
    await guardianFailureWorker.stop();
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $set: { status: 'REVOKED', revokedAt: new Date(clock()) } },
    );
    setClock(guardianLater.dueAt);
    await worker.runCycle();
    assert.equal((await stored(guardianLater)).reason, 'AUTHORITY_UNAVAILABLE');
    cases.push(
      'Filipino Guardian reminder, retry expiry, and revocation without fallback',
    );

    await approve(contact);
    const contactPlans = await allPlans(contact);
    const firstContact = contactPlans[0];
    setClock(firstContact.dueAt);
    const originalCreate = Notification.create;
    Notification.create = async function (rows, options) {
      if (rows[0]?.sourceId === firstContact._id)
        throw new Error('Synthetic materialization interruption');
      return originalCreate.call(this, rows, options);
    };
    try {
      await worker.runCycle();
    } finally {
      Notification.create = originalCreate;
    }
    assert.equal((await stored(firstContact)).status, 'SCHEDULED');
    assert.equal(
      await Notification.countDocuments({ sourceId: firstContact._id }),
      0,
    );
    await worker.runCycle();
    assert.equal((await notice(firstContact)).status, 'SIMULATED');
    await grant(owner, profile, reminderType, 'WITHDRAWN');
    setClock(contactPlans[1].dueAt);
    await worker.runCycle();
    assert.equal(
      (await stored(contactPlans[1])).reason,
      'PERMISSION_WITHDRAWN',
    );
    await grant(owner, profile);
    cases.push(
      'Interrupted materialization recovers once and withdrawn permission suppresses',
    );

    await approve(downtime);
    const downtimePlans = await allPlans(downtime);
    setClock(downtimePlans[0].dueAt);
    const system = eventSystemContext();
    const planning = reminderProcessing(env, { clock });
    await planning.materialize(system, downtimePlans[0]._id);
    const pending = await notice(downtimePlans[0]);
    const claim = await delivery.claim(system, input(pending));
    const execution = {
      reference: claim.reference,
      version: claim.version,
      claimId: claim.claimId,
      attempt: claim.attempt,
    };
    const executed = await delivery.execute(system, execution);
    assert.equal(executed.outcome, 'SIMULATED');
    setClock(+downtimePlans[1].expiresAt + 1);
    const restarted = makeWorker();
    await restarted.start();
    await restarted.stop();
    assert.equal((await notice(downtimePlans[0])).status, 'SIMULATED');
    assert.equal((await attempts(pending)).length, 1);
    assert.equal((await stored(downtimePlans[1])).status, 'EXPIRED');
    cases.push(
      'Prolonged downtime expires missed work and reconciles a receipt after expiry',
    );

    await approve(archive);
    const archivePlans = await allPlans(archive);
    await User.updateOne({ _id: other._id }, { $set: { status: 'SUSPENDED' } });
    setClock(archivePlans[0].dueAt);
    await worker.runCycle();
    assert.equal(
      (await stored(archivePlans[0])).reason,
      'RECIPIENT_UNAVAILABLE',
    );
    await User.updateOne({ _id: other._id }, { $set: { status: 'ACTIVE' } });
    await PatientProfile.updateOne(
      { _id: unrelated._id },
      { $set: { status: 'ARCHIVED' } },
    );
    setClock(archivePlans[1].dueAt);
    await worker.runCycle();
    assert.equal((await stored(archivePlans[1])).reason, 'PATIENT_UNAVAILABLE');
    await approve(bound);
    const boundPlans = await allPlans(bound);
    setClock(boundPlans[0].dueAt);
    await planning.materialize(system, boundPlans[0]._id);
    const boundFirst = await notice(boundPlans[0]);
    await Appointment.collection.updateOne(
      { _id: (await find(bound))._id },
      { $set: { review: { reason: 'SOURCE_CHANGED' } } },
    );
    await worker.runCycle();
    assert.equal((await notice(boundPlans[0])).status, 'PENDING');
    assert.equal((await attempts(boundFirst)).length, 0);
    await apply(bound, 'resolve', { reason: 'ADMINISTRATIVE_CORRECTION' });
    await User.updateOne(
      { _id: owner._id },
      { $set: { mobileVerifiedAt: new Date(clock()) } },
    );
    setClock(clock() + min);
    await worker.runCycle();
    assert.equal((await notice(boundPlans[0])).reason, 'CONTACT_CHANGED');
    assert.equal((await attempts(boundFirst)).length, 0);
    cases.push(
      'Materialized review blocking and bound destination replacement',
    );

    await approve(cancelRace);
    const [racePlan] = await allPlans(cancelRace);
    setClock(racePlan.dueAt);
    await planning.materialize(system, racePlan._id);
    const raceNotice = await notice(racePlan);
    const staleClaim = await delivery.claim(system, input(raceNotice));
    const rawAppointment = (await find(cancelRace))._id;
    const fence = Appointment.collection.findOneAndUpdate;
    let entered;
    const atFence = new Promise((resolve) => {
      entered = resolve;
    });
    let unblock;
    const release = new Promise((resolve) => {
      unblock = resolve;
    });
    let intercept = true;
    Appointment.collection.findOneAndUpdate = async function (
      filter,
      update,
      options,
    ) {
      if (intercept && String(filter._id) === String(rawAppointment)) {
        intercept = false;
        entered();
        await release;
      }
      return fence.call(this, filter, update, options);
    };
    try {
      const attempt = delivery.execute(system, {
        reference: staleClaim.reference,
        version: staleClaim.version,
        claimId: staleClaim.claimId,
        attempt: staleClaim.attempt,
      });
      try {
        await Promise.race([
          atFence,
          attempt.then(() =>
            assert.fail('Execution bypassed the controlled fence'),
          ),
        ]);
        await apply(cancelRace, 'cancel');
      } finally {
        unblock();
      }
      assert.equal((await attempt).reason, 'SOURCE_OBSOLETE');
    } finally {
      Appointment.collection.findOneAndUpdate = fence;
    }
    assert.equal((await attempts(raceNotice))[0].simulationReceipt, undefined);
    cases.push(
      'Cancellation wins the appointment fence before a claimed reminder executes',
    );
    assert.equal(outbound, 0);
    assert.equal(
      notificationScheduler({
        ...env,
        NOTIFICATION_SCHEDULER_ENABLED: 'false',
      }),
      null,
    );
    cases.push('Suspended and archived recipients fail closed');
    const expiryQuery = await queue
      .find({
        availableAt: { $type: 'date' },
        expiresAt: { $lte: new Date(clock()) },
      })
      .sort({ expiresAt: 1, _id: 1 })
      .limit(25)
      .explain('queryPlanner');
    const dueQuery = await queue
      .find({
        availableAt: {
          $type: 'date',
          $gt: new Date(clock() - 1440 * min),
          $lte: new Date(clock()),
        },
        expiresAt: { $gt: new Date(clock()) },
      })
      .sort({ availableAt: 1, _id: 1 })
      .limit(25)
      .explain('queryPlanner');
    assert.match(
      JSON.stringify(expiryQuery.queryPlanner.winningPlan),
      /reminder_schedule_expiry/,
    );
    assert.match(
      JSON.stringify(dueQuery.queryPlanner.winningPlan),
      /reminder_schedule_queue/,
    );
    process.stdout.write(
      JSON.stringify({
        mode: 'simulation',
        cases,
        commands,
        outboundSmsApiCalls: outbound,
        plans: await AppointmentReminder.aggregate([
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ]),
        elapsedMs: Math.round(performance.now() - started),
      }) + '\n',
    );
  } finally {
    await Promise.all(schedulers.map((worker) => worker.stop()));
    globalThis.fetch = fetch;
    https.request = secure;
    http.request = request;
    client.off('commandStarted', listener);
  }
}
