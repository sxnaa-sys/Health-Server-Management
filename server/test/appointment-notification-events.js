import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { appointmentServices } from '../src/appointments/service.js';
import { Appointment } from '../src/appointments/models.js';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { appointmentEventProcessing } from '../src/notifications/appointment-events.js';
import { notificationDelivery } from '../src/notifications/delivery.js';
import { eventSystemContext } from '../src/notifications/store.js';
import {
  appointmentNotificationEventIndexPlan,
  installSyntheticNotificationIndexes,
  notificationIndexesReady,
} from '../src/notifications/indexes.js';
import {
  AppointmentNotificationEvent as Event,
  Notification,
  NotificationAttempt,
  NotificationPermission,
  deliveryQueueIndex,
} from '../src/notifications/models.js';
import { notificationServices } from '../src/notifications/service.js';
import { eventTypes, templates } from '../src/notifications/rules.js';

const [confirmation, rejection, cancellation, rescheduling] = eventTypes;
const typeFor = {
  approve: confirmation,
  reject: rejection,
  cancel: cancellation,
  reschedule: rescheduling,
};
const ref = (row) => String(row._id);
const input = (row) => ({ reference: row.reference, version: row.__v });
const byAppointment = (row, type) =>
  Event.findOne({ appointmentReference: row.appointmentId, type })
    .sort({ appointmentVersion: -1 })
    .lean();
const corresponding = (event) =>
  Notification.findById(event.notificationId).lean();
async function observe(read, description) {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    const value = await read();
    if (value) return value;
    await wait(15);
  }
  assert.fail('Timed out waiting for ' + description);
}

async function substitute(target, method, replacement, work) {
  const original = target[method];
  target[method] = replacement(original);
  try {
    return await work();
  } finally {
    target[method] = original;
  }
}

export async function exerciseAppointmentEvents(fixture) {
  const {
    db,
    env,
    clock,
    adminContext,
    command,
    result,
    find,
    submit,
    post,
    patientPath,
    owner,
    other,
    guardian,
    relationship,
    profile,
    unrelated,
    dependent,
    ownerAgent,
    otherAgent,
    guardianAgent,
    doctorOne,
    doctorTwo,
    idempotent,
    day,
    marker,
    advance,
  } = fixture;
  const context = () => ({
    ...adminContext,
    requestId: randomUUID(),
    mfaVerifiedAt: clock(),
  });
  const service = appointmentServices(env, { clock });
  const explicit = appointmentServices(env, {
    clock,
    testEventHandoff: () => {},
  });
  let explicitDelivery = false;
  const processing = appointmentEventProcessing(env, { clock });
  const delivery = notificationDelivery(env, { clock });
  const manual = notificationServices(env, { clock });
  const views = [];
  const caseNames = [];
  const grant = (person, patient, type, decision = 'GRANTED') =>
    NotificationPermission.findOneAndUpdate(
      { recipientId: person._id, patientId: patient._id, type, channel: 'SMS' },
      {
        $set: {
          decision,
          provenance: 'SYNTHETIC_FIXTURE',
          recordedAt: new Date(clock()),
        },
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
  const decision = (action, version, extra = {}) => ({
    ...idempotent(version),
    ...(action === 'approve' && { doctorId: ref(doctorOne) }),
    ...(action === 'reject' && { publicReason: 'OTHER', notes: marker }),
    ...(action === 'cancel' && { publicReason: 'OTHER', notes: marker }),
    ...(action === 'reschedule' && {
      doctorId: ref(doctorOne),
      scheduled: { date: day, startMinute: 540 },
      reason: 'OTHER',
    }),
    ...extra,
  });
  const apply = async (row, action, extra = {}) =>
    (explicitDelivery ? explicit : service).decideAdmin(
      context(),
      row.appointmentId,
      action,
      decision(action, (await find(row)).__v, extra),
    );
  const eventFor = async (row, action) => {
    const event = await byAppointment(row, typeFor[action]);
    assert(event, 'Appointment event was persisted for ' + action);
    return event;
  };
  async function completed(row, action, status = 'SIMULATED') {
    const committed = await eventFor(row, action);
    const notification = await observe(
      async () => {
        const event = await Event.findById(committed._id).lean();
        const value = event.notificationId && (await corresponding(event));
        return value?.status === status && value;
      },
      action + ' ' + status,
    );
    const audit = await AuditLog.findById(committed._id).lean();
    assert.equal(audit.eventType, typeFor[action]);
    assert.equal(audit.appointmentChange.notificationCaptured, true);
    assert.equal(ref(audit), notification.sourceId);
    const materialized = await AuditLog.findOne({
      targetReference: notification._id,
      eventType: 'NOTIFICATION_CREATED',
    }).lean();
    assert.equal(materialized.actorAccountId, undefined);
    assert.equal(materialized.metadata.system, true);
    assert.equal(
      materialized.notificationChange.template,
      templates[notification.type],
    );
    return notification;
  }
  async function record(label, row) {
    const view = await delivery.preview(context(), {
      reference: row.reference,
    });
    assert.doesNotMatch(
      JSON.stringify(view),
      /\+63|SYNTHETIC_PRIVATE|fixture_[a-f0-9]{32}|Doctor Fixture|Synthetic appointment service/i,
    );
    views.push({ label, ...view });
  }
  const resultFor = (row, action) =>
    processing.recoverEvent(context(), ref(row)).then((outcome) => {
      assert(outcome);
      if (outcome.status === 'MATERIALIZED') assert(outcome.notification);
      return { action, ...outcome };
    });
  const inventory = appointmentNotificationEventIndexPlan;
  const queueName = inventory[0][1][0].name;
  const queue = db.collection(Event.collection.name);
  const disableDelivery = async () => {
    explicitDelivery = true;
    await db
      .collection(Notification.collection.name)
      .dropIndex(deliveryQueueIndex.name);
  };
  const install = async () => {
    await installSyntheticNotificationIndexes(db, {
      events: true,
      delivery: true,
    });
    explicitDelivery = false;
  };
  const started = performance.now();
  let outbound = 0;
  const fetch = globalThis.fetch;
  const secure = https.request;
  const request = http.request;
  const deny = () => {
    outbound += 1;
    throw new Error('Disabled external transport');
  };
  globalThis.fetch = deny;
  https.request = deny;
  http.request = function (first, ...args) {
    const host =
      typeof first === 'string' || first instanceof URL
        ? new URL(first).hostname
        : (first?.hostname ?? first?.host);
    if (host !== '127.0.0.1' && host !== 'localhost') return deny();
    return request.call(this, first, ...args);
  };

  try {
    // Index readiness applies to capture, separately from later delivery.
    const initial = await submit(ownerAgent, profile);
    assert.equal(await Event.countDocuments(), 0);
    caseNames.push('Patient submission has no SMS event');
    await grant(owner, profile, confirmation);
    await queue.dropIndex(queueName);
    const approval = decision('approve', 0);
    result(
      await command(initial.appointmentId, 'approve', approval),
      503,
      'APPOINTMENT_INDEXES_REQUIRED',
    );
    assert.equal((await find(initial)).status, 'PENDING_APPROVAL');
    const index = inventory[0][1][0];
    await queue.createIndex(
      { _id: 1, availableAt: 1 },
      {
        name: queueName,
        partialFilterExpression: index.partialFilterExpression,
      },
    );
    result(
      await command(initial.appointmentId, 'approve', approval),
      503,
      'APPOINTMENT_INDEXES_REQUIRED',
    );
    await queue.dropIndex(queueName);
    await install();
    assert(await notificationIndexesReady(db, { delivery: true }));

    const failure = (original) => async (rows, options) => {
      if (rows[0]?.type === confirmation)
        throw new Error('Synthetic event capture failure');
      return original.call(Event, rows, options);
    };
    await substitute(Event, 'create', failure, async () => {
      result(
        await command(initial.appointmentId, 'approve', approval),
        503,
        'APPOINTMENTS_UNAVAILABLE',
      );
    });
    assert.equal((await find(initial)).status, 'PENDING_APPROVAL');
    assert.equal(await Event.countDocuments(), 0);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: (await find(initial))._id,
        eventType: confirmation,
      }),
      0,
    );
    caseNames.push(
      'Failed appointment operation rolls back capture and appointment audit',
    );
    const [first, replay] = await Promise.all([
      command(initial.appointmentId, 'approve', approval),
      command(initial.appointmentId, 'approve', approval),
    ]);
    assert.deepEqual([result(first).replayed, result(replay).replayed].sort(), [
      false,
      true,
    ]);
    const confirmed = await completed(initial, 'approve');
    assert.equal(
      await Event.countDocuments({
        appointmentId: confirmed.appointmentId,
        type: confirmation,
      }),
      1,
    );
    await record('Administrator confirmation', confirmed);
    caseNames.push(
      'Administrator confirmation',
      'Duplicate request replays one event',
    );
    const managed = await eventFor(initial, 'approve');
    await assert.rejects(
      manual.create(context(), {
        appointmentId: initial.appointmentId,
        patientId: ref(profile),
        recipientId: ref(other),
        sourceEventId: ref(managed),
        type: confirmation,
        channel: 'SMS',
        language: 'en',
        template: templates[confirmation],
      }),
      { code: 'NOTIFICATION_EVENT_MANAGED' },
    );

    await grant(owner, profile, rescheduling);
    const conflict = await submit(otherAgent, unrelated, 510);
    await apply(conflict, 'approve');
    await assert.rejects(
      apply(initial, 'reschedule', {
        scheduled: { date: day, startMinute: 510 },
      }),
      { code: 'DOCTOR_APPOINTMENT_CONFLICT' },
    );
    assert.equal(
      +(await find(initial)).scheduled.start,
      +confirmed.timing.start,
    );
    assert.equal(await byAppointment(initial, rescheduling), null);
    await apply(initial, 'reschedule');
    await record(
      'Administrator interval rescheduling',
      await completed(initial, 'reschedule'),
    );
    caseNames.push('Administrator interval rescheduling');

    await grant(owner, profile, cancellation);
    await apply(initial, 'cancel');
    await record(
      'Administrator cancels confirmed appointment',
      await completed(initial, 'cancel'),
    );
    assert.equal(
      (await Notification.findById(confirmed._id)).status,
      'SIMULATED',
    );
    caseNames.push('Administrator cancellation of confirmed appointment');

    await grant(owner, profile, rejection);
    const denied = await submit(ownerAgent, profile, 570);
    await apply(denied, 'reject');
    await record('Administrator rejection', await completed(denied, 'reject'));
    caseNames.push('Administrator rejection');
    const pending = await submit(ownerAgent, profile, 570);
    await apply(pending, 'cancel');
    await record(
      'Administrator cancels pending appointment',
      await completed(pending, 'cancel'),
    );

    for (const [agent, patient] of [
      [ownerAgent, profile],
      [guardianAgent, dependent],
    ]) {
      const withdrawn = await submit(agent, patient, 630);
      result(
        await post(
          agent,
          patientPath + '/' + withdrawn.appointmentId + '/withdraw',
          {
            patientId: ref(patient),
            version: (await find(withdrawn)).__v,
            confirmed: true,
            reason: marker,
          },
        ),
      );
      assert.equal(
        await Event.countDocuments({
          appointmentReference: withdrawn.appointmentId,
        }),
        0,
      );
    }
    caseNames.push('Patient and Guardian withdrawal excluded');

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
    await grant(guardian, dependent, confirmation);
    const ward = await submit(guardianAgent, dependent, 630);
    await apply(ward, 'approve');
    const guardianNotice = await completed(ward, 'approve');
    const guardianEvent = await eventFor(ward, 'approve');
    assert.equal(ref(guardian), String(guardianNotice.recipientId));
    assert.equal(ref(relationship), String(guardianEvent.guardianId));
    assert.equal(guardianNotice.language, 'fil');
    assert.equal(confirmed.language, 'en');
    await record('Guardian receives Filipino notification', guardianNotice);
    caseNames.push(
      'Original authorized Guardian selected',
      'English and Filipino',
    );

    await disableDelivery();
    const revoked = await submit(guardianAgent, dependent, 660);
    await apply(revoked, 'approve');
    await resultFor(await eventFor(revoked, 'approve'), 'approve');
    const waiting = await completed(revoked, 'approve', 'PENDING');
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $set: { status: 'REVOKED', revokedAt: new Date(clock()) } },
    );
    await install();
    assert.equal(
      (await delivery.process(context(), input(waiting))).reason,
      'AUTHORITY_UNAVAILABLE',
    );
    caseNames.push('Revoked Guardian delivery suppressed without fallback');

    const deniedPermission = await submit(otherAgent, unrelated, 660);
    await apply(deniedPermission, 'reject');
    let event = await eventFor(deniedPermission, 'reject');
    assert.equal(
      (await resultFor(event, 'reject')).reason,
      'PERMISSION_REQUIRED',
    );
    await grant(other, unrelated, rejection);
    assert.equal(
      (await resultFor(event, 'reject')).reason,
      'PERMISSION_REQUIRED',
    );
    assert.equal(
      await Notification.countDocuments({ sourceId: ref(event) }),
      0,
    );
    for (const [mutate, reason] of [
      [
        () => grant(other, unrelated, rejection, 'WITHDRAWN'),
        'PERMISSION_WITHDRAWN',
      ],
      [
        () =>
          User.updateOne({ _id: other._id }, { $set: { status: 'SUSPENDED' } }),
        'RECIPIENT_UNAVAILABLE',
      ],
      [
        () =>
          PatientProfile.updateOne(
            { _id: unrelated._id },
            { $set: { status: 'ARCHIVED' } },
          ),
        'PATIENT_UNAVAILABLE',
      ],
    ]) {
      await grant(other, unrelated, rejection);
      const item = await submit(otherAgent, unrelated, 645);
      await mutate();
      await apply(item, 'reject');
      event = await eventFor(item, 'reject');
      assert.equal((await resultFor(event, 'reject')).reason, reason);
      await User.updateOne({ _id: other._id }, { $set: { status: 'ACTIVE' } });
    }
    caseNames.push('Missing and withdrawn permission permanently suppress');

    await PatientProfile.collection.updateOne(
      { _id: unrelated._id },
      { $unset: { status: '' } },
    );
    await grant(other, unrelated, rejection);
    const interrupted = await submit(otherAgent, unrelated, 645);
    let entered;
    const creating = new Promise((resolve) => {
      entered = resolve;
    });
    let unblock;
    const release = new Promise((resolve) => {
      unblock = resolve;
    });
    await substitute(
      Notification,
      'create',
      (original) =>
        async function (rows, options) {
          if (rows[0]?.appointmentReference === interrupted.appointmentId) {
            entered();
            await release;
            throw new Error('Synthetic logical creation failure');
          }
          return original.call(this, rows, options);
        },
      async () => {
        try {
          result(
            await command(
              interrupted.appointmentId,
              'reject',
              decision('reject', 0),
            ),
          );
          await creating;
          assert.equal((await find(interrupted)).status, 'REJECTED');
          const persisted = await eventFor(interrupted, 'reject');
          assert.equal(persisted.status, 'PENDING');
        } finally {
          unblock();
        }
        await observe(
          async () =>
            (await eventFor(interrupted, 'reject')).status === 'FAILED',
          'recoverable materialization failure',
        );
      },
    );
    event = await eventFor(interrupted, 'reject');
    assert.equal(
      await Notification.countDocuments({ sourceId: ref(event) }),
      0,
    );
    await assert.rejects(
      processing.recoverEvent({ ...context(), mfaVerifiedAt: 0 }, ref(event)),
      { code: 'NOTIFICATION_DENIED' },
    );
    await substitute(
      AuditLog,
      'create',
      (original) =>
        async function (rows, options) {
          if (rows[0].notificationEventOutcome === 'MATERIALIZED')
            throw new Error('Synthetic event completion audit failure');
          return original.call(this, rows, options);
        },
      async () => {
        await assert.rejects(processing.recoverEvent(context(), ref(event)), {
          code: 'NOTIFICATION_UNAVAILABLE',
        });
        assert.equal(
          await Notification.countDocuments({ sourceId: ref(event) }),
          0,
        );
        assert.equal((await Event.findById(event._id)).status, 'FAILED');
      },
    );
    advance(60_000);
    const [a, b] = await Promise.all([
      processing.recover(context(), { limit: 1 }),
      resultFor(event, 'reject'),
    ]);
    assert.equal(b.status, 'MATERIALIZED');
    assert(a.length <= 1);
    assert.equal(
      await Notification.countDocuments({ sourceId: ref(event) }),
      1,
    );
    const recovered = await corresponding(await Event.findById(event._id));
    assert.equal(
      await NotificationAttempt.countDocuments({
        notificationId: recovered._id,
      }),
      0,
    );
    assert.equal(
      (await resultFor(event, 'reject')).notification.replayed,
      true,
    );
    await Event.collection.updateOne(
      { _id: event._id },
      { $set: { notificationId: confirmed._id } },
    );
    try {
      await assert.rejects(resultFor(event, 'reject'), {
        code: 'NOTIFICATION_IDENTITY_CONFLICT',
      });
    } finally {
      await Event.collection.updateOne(
        { _id: event._id },
        { $set: { notificationId: recovered._id } },
      );
    }
    await assert.rejects(processing.recover(context(), { limit: 26 }), {
      code: 'INVALID_NOTIFICATION_INPUT',
    });
    caseNames.push(
      'Interrupted materialization and concurrent recovery commit once',
    );

    const flaky = notificationDelivery(env, {
      clock,
      scenario: 'temporary-once',
    });
    const failed = await flaky.process(context(), input(recovered));
    assert.equal(failed.status, 'FAILED');
    assert.equal(+failed.nextAttemptAt - clock(), 60_000);
    await assert.rejects(
      flaky.process(context(), {
        reference: failed.reference,
        version: failed.version,
      }),
      { code: 'NOTIFICATION_RETRY_NOT_DUE' },
    );
    advance(60_000);
    const retry = await flaky.process(context(), {
      reference: failed.reference,
      version: failed.version,
    });
    assert.equal(retry.status, 'SIMULATED');
    assert.equal(
      await NotificationAttempt.countDocuments({
        notificationId: recovered._id,
      }),
      2,
    );
    await record('Explicit due retry', recovered);
    caseNames.push('Simulated failure and explicit due retry');

    await disableDelivery();
    const plan = await submit(ownerAgent, profile, 480);
    await apply(plan, 'approve');
    const planEvent = await eventFor(plan, 'approve');
    await resultFor(planEvent, 'approve');
    let planNotice = await corresponding(await Event.findById(planEvent._id));
    await apply(plan, 'reschedule', {
      doctorId: ref(doctorTwo),
      scheduled: { date: day, startMinute: 480 },
    });
    assert.equal(await byAppointment(plan, rescheduling), null);
    await install();
    // An unchanged interval stays valid despite Doctor reassignment.
    const unchanged = await delivery.claim(context(), input(planNotice));
    assert(unchanged.claimId);
    await disableDelivery();
    const replacement = async (startMinute) => {
      await apply(plan, 'reschedule', {
        doctorId: ref(doctorTwo),
        scheduled: { date: day, startMinute },
      });
      const committed = await eventFor(plan, 'reschedule');
      await resultFor(committed, 'reschedule');
      return corresponding(await Event.findById(committed._id));
    };
    const oldInterval = await replacement(540);
    const newInterval = await replacement(480);
    assert.notEqual(oldInterval.sourceId, newInterval.sourceId);
    assert.equal(+newInterval.timing.start, +planNotice.timing.start);
    await install();
    const execute = (claim) => ({
      reference: claim.reference,
      version: claim.version,
      claimId: claim.claimId,
      attempt: claim.attempt,
    });
    assert.equal(
      (await delivery.execute(context(), execute(unchanged))).reason,
      'SOURCE_OBSOLETE',
    );
    assert.equal(
      (await delivery.process(context(), input(oldInterval))).reason,
      'SOURCE_OBSOLETE',
    );
    caseNames.push(
      'Repeated rescheduling and return to original interval invalidate older schedule events',
    );

    const claim = await delivery.claim(context(), input(newInterval));
    const receipt = await delivery.execute(context(), execute(claim));
    const beforeCancel = await NotificationAttempt.findOne({
      notificationId: newInterval._id,
    }).lean();
    assert(beforeCancel.simulationReceipt);
    await disableDelivery();
    await apply(plan, 'cancel');
    const cancelEvent = await eventFor(plan, 'cancel');
    await resultFor(cancelEvent, 'cancel');
    await install();
    advance(60_000);
    assert.equal(
      (
        await delivery.recover(context(), {
          reference: claim.reference,
          version: claim.version,
        })
      ).status,
      'SIMULATED',
    );
    const afterCancel = await NotificationAttempt.findById(
      beforeCancel._id,
    ).lean();
    assert.deepEqual(
      afterCancel.simulationReceipt,
      beforeCancel.simulationReceipt,
    );
    assert.equal(
      afterCancel.simulationReceipt.reference,
      receipt.simulatedReference,
    );
    await assert.rejects(delivery.execute(context(), execute(claim)), {
      code: 'NOTIFICATION_CLAIM_DENIED',
    });
    caseNames.push(
      'Committed receipt reconciled after cancellation without duplicate execution',
    );

    await disableDelivery();
    const cancelRace = await submit(ownerAgent, profile, 480);
    await apply(cancelRace, 'approve');
    const before = await eventFor(cancelRace, 'approve');
    await resultFor(before, 'approve');
    planNotice = await corresponding(await Event.findById(before._id));
    await install();
    const automatic = eventSystemContext();
    const stale = await delivery.claim(automatic, input(planNotice));
    let atFence;
    const executing = new Promise((resolve) => {
      atFence = resolve;
    });
    let continueExecution;
    const cancelCommitted = new Promise((resolve) => {
      continueExecution = resolve;
    });
    const appointmentId = (await find(cancelRace))._id;
    let intercept = true;
    await substitute(
      Appointment.collection,
      'findOneAndUpdate',
      (original) =>
        async function (filter, update, options) {
          if (intercept && String(filter._id) === String(appointmentId)) {
            intercept = false;
            atFence();
            await cancelCommitted;
          }
          return original.call(this, filter, update, options);
        },
      async () => {
        const execution = delivery.execute(automatic, execute(stale));
        try {
          await executing;
          await apply(cancelRace, 'cancel');
        } finally {
          continueExecution();
        }
        assert.equal((await execution).reason, 'SOURCE_OBSOLETE');
      },
    );
    const staleAttempt = await NotificationAttempt.findOne({
      notificationId: planNotice._id,
    }).lean();
    assert.equal(staleAttempt.simulationReceipt, undefined);
    caseNames.push(
      'Cancellation before execution suppresses an obsolete claim',
    );

    const contactChange = await submit(ownerAgent, profile, 645);
    await disableDelivery();
    await apply(contactChange, 'reject');
    const contactEvent = await eventFor(contactChange, 'reject');
    await resultFor(contactEvent, 'reject');
    const staleContact = await corresponding(
      await Event.findById(contactEvent._id),
    );
    await User.updateOne(
      { _id: owner._id },
      { $set: { mobileVerifiedAt: new Date(clock()) } },
    );
    await install();
    assert.equal(
      (await delivery.process(context(), input(staleContact))).reason,
      'CONTACT_CHANGED',
    );

    const historical = await submit(ownerAgent, profile, 645);
    const legacy = appointmentServices(
      { ...env, NOTIFICATION_SMS_MODE: undefined },
      { clock },
    );
    await legacy.decideAdmin(
      context(),
      historical.appointmentId,
      'reject',
      decision('reject', 0),
    );
    assert.equal(await byAppointment(historical, rejection), null);

    const batchPlan = await queue
      .find({ availableAt: { $type: 'date', $lte: new Date(clock()) } })
      .sort({ availableAt: 1, _id: 1 })
      .limit(1)
      .explain('queryPlanner');
    assert.match(
      JSON.stringify(batchPlan.queryPlanner.winningPlan),
      new RegExp(queueName),
    );
    const sourceBefore = await AuditLog.countDocuments({
      resourceType: 'APPOINTMENT',
      eventType: confirmation,
    });
    const outboxBefore = await Event.countDocuments();
    await appointmentEventProcessing(env, { clock }).recover(context());
    assert.equal(
      await AuditLog.countDocuments({
        resourceType: 'APPOINTMENT',
        eventType: confirmation,
      }),
      sourceBefore,
    );
    assert.equal(await Event.countDocuments(), outboxBefore);
    assert.equal(await byAppointment(historical, rejection), null);
    await assert.rejects(
      appointmentEventProcessing(
        { ...env, NOTIFICATION_SMS_MODE: 'twilio' },
        { clock },
      ).recoverEvent(context(), ref(contactEvent)),
      { code: 'NOTIFICATION_UNAVAILABLE' },
    );
    assert.equal(outbound, 0);
    process.stdout.write(
      JSON.stringify({
        mode: 'simulation',
        scenarios: caseNames,
        previews: views,
        outboundSmsRequests: outbound,
        recoveryQueryIndex: queueName,
        elapsedMs: Math.round(performance.now() - started),
      }) + '\n',
    );
  } finally {
    globalThis.fetch = fetch;
    https.request = secure;
    http.request = request;
  }
}
