import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { Appointment } from '../src/appointments/models.js';
import { notificationDelivery } from '../src/notifications/delivery.js';
import {
  installSyntheticNotificationIndexes,
  notificationIndexesReady,
} from '../src/notifications/indexes.js';
import {
  deliveryQueueIndex,
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from '../src/notifications/models.js';
import { ClinicalRecord, CareGrant } from '../src/patients/models.js';

const expects = (code) => ({
  code,
  message: 'Notification operation unavailable.',
});
const input = (row) => ({ reference: row.reference, version: row.version });
const execution = (row) => ({
  ...input(row),
  claimId: row.claimId,
  attempt: row.attempt,
});
const minute = 60_000;
const maskedOnly = (result) =>
  assert.doesNotMatch(
    JSON.stringify(result),
    /\+639|contactBinding|fixture_[a-f0-9]{32}|SYNTHETIC_PRIVATE|password|otp/i,
  );

export async function exerciseNotificationDelivery({
  env,
  db,
  clock,
  advance,
  create,
  ctx,
  admin,
  deputy,
  clinician,
  owner,
  patient,
  person,
  profile,
  guardianAuthority,
  make,
  allow,
  booking,
  id,
}) {
  const construct = (scenario, settings) =>
    notificationDelivery({ ...env, ...settings }, { clock, scenario });
  const delivery = construct('success');
  const temporary = construct('temporary');
  const flaky = construct('temporary-once');
  const permanent = construct('permanent');
  const uncertain = construct('unknown');
  const notices = [];
  async function fixture({
    recipient = owner,
    target = patient,
    language = 'en',
  } = {}) {
    const appointment = await make(recipient, target);
    const prepared = await create(appointment, recipient, language);
    notices.push(prepared);
    return { appointment, notification: prepared };
  }
  const stored = (row) =>
    Notification.findOne({ reference: row.reference }).lean();
  async function attempts(row) {
    const notification = await stored(row);
    return NotificationAttempt.find({ notificationId: notification._id })
      .sort({ number: 1 })
      .lean();
  }
  async function audits(row, type) {
    const notification = await stored(row);
    return AuditLog.find({
      targetReference: notification._id,
      eventType: type,
    }).lean();
  }
  const demo = [];
  async function preview(label, row, source = delivery) {
    const view = await source.preview(ctx(admin), { reference: row.reference });
    maskedOnly(view);
    demo.push({ scenario: label, ...view });
    return view;
  }

  const first = (await fixture({ language: 'fil' })).notification;
  const failedReadiness = async () => {
    await assert.rejects(
      delivery.claim(ctx(admin), input(first)),
      expects('NOTIFICATION_INDEXES_REQUIRED'),
    );
    await assert.rejects(
      delivery.processBatch(ctx(admin)),
      expects('NOTIFICATION_INDEXES_REQUIRED'),
    );
    await assert.rejects(
      delivery.recover(ctx(admin), input(first)),
      expects('NOTIFICATION_INDEXES_REQUIRED'),
    );
    const unavailableClaim = {
      ...input(first),
      claimId: randomUUID(),
      attempt: 1,
    };
    await assert.rejects(
      delivery.execute(ctx(admin), unavailableClaim),
      expects('NOTIFICATION_INDEXES_REQUIRED'),
    );
    await assert.rejects(
      delivery.settle(ctx(admin), unavailableClaim),
      expects('NOTIFICATION_INDEXES_REQUIRED'),
    );
    assert.equal((await attempts(first)).length, 0);
  };
  await failedReadiness();
  await Notification.collection.createIndex(deliveryQueueIndex.key, {
    name: deliveryQueueIndex.name,
    sparse: true,
  });
  await failedReadiness();
  await Notification.collection.dropIndex(deliveryQueueIndex.name);
  await installSyntheticNotificationIndexes(db, { delivery: true });
  assert(await notificationIndexesReady(db, { delivery: true }));
  const explain = await Notification.collection
    .find({ status: 'PENDING' })
    .sort({ nextAttemptAt: 1, reference: 1 })
    .limit(25)
    .explain('queryPlanner');
  assert.match(
    JSON.stringify(explain.queryPlanner.winningPlan),
    /notification_processing_queue/,
  );
  assert.throws(
    () => construct('success', { NOTIFICATION_LIVE_SMS_ENABLED: 'true' }),
    expects('NOTIFICATION_SIMULATION_CONFIGURATION'),
  );
  await assert.rejects(
    delivery.claim(ctx(clinician), input(first)),
    expects('NOTIFICATION_DENIED'),
  );
  await assert.rejects(
    delivery.claim(undefined, input(first)),
    expects('NOTIFICATION_DENIED'),
  );
  await assert.rejects(
    delivery.claim(ctx(admin), { ...input(first), outcome: 'SIMULATED' }),
    expects('INVALID_NOTIFICATION_INPUT'),
  );
  await assert.rejects(
    delivery.preview(ctx(owner), { reference: first.reference }),
    expects('NOTIFICATION_DENIED'),
  );

  const nativeAuditCreate = AuditLog.create;
  AuditLog.create = async function (events, ...rest) {
    if (events[0]?.eventType === 'NOTIFICATION_ATTEMPT_RECORDED')
      throw new Error('Synthetic claim audit failure');
    return nativeAuditCreate.call(this, events, ...rest);
  };
  try {
    await assert.rejects(
      delivery.claim(ctx(admin), input(first)),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal((await attempts(first)).length, 0);
    assert.equal((await stored(first)).status, 'PENDING');
  } finally {
    AuditLog.create = nativeAuditCreate;
  }

  const competing = await Promise.allSettled([
    delivery.claim(ctx(admin), input(first)),
    delivery.claim(ctx(deputy), input(first)),
  ]);
  assert.equal(
    competing.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  const [winner] = competing
    .map((result, index) => (result.status === 'fulfilled' ? index : -1))
    .filter((index) => index >= 0);
  const own = winner === 0 ? admin : deputy;
  const other = winner === 0 ? deputy : admin;
  const active = execution(competing[winner].value);
  await assert.rejects(
    delivery.execute(ctx(other), active),
    expects('NOTIFICATION_CLAIM_DENIED'),
  );
  await assert.rejects(
    delivery.settle(ctx(own), active),
    expects('NOTIFICATION_RECEIPT_REQUIRED'),
  );

  AuditLog.create = async function (events, ...rest) {
    if (events[0]?.eventType === 'NOTIFICATION_SIMULATION_RECORDED')
      throw new Error('Synthetic receipt audit failure');
    return nativeAuditCreate.call(this, events, ...rest);
  };
  try {
    await assert.rejects(
      delivery.execute(ctx(own), active),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal((await attempts(first))[0].simulationReceipt, undefined);
  } finally {
    AuditLog.create = nativeAuditCreate;
  }

  const receipts = await Promise.all([
    delivery.execute(ctx(own), active),
    delivery.execute(ctx(own), active),
  ]);
  assert.deepEqual(receipts.map(({ replayed }) => replayed).sort(), [
    false,
    true,
  ]);
  assert.equal(receipts[0].simulatedReference, receipts[1].simulatedReference);
  assert.equal(
    (await audits(first, 'NOTIFICATION_SIMULATION_RECORDED')).length,
    1,
  );
  await assert.rejects(
    permanent.execute(ctx(own), active),
    expects('NOTIFICATION_RECEIPT_CONFLICT'),
  );
  await assert.rejects(
    delivery.cancelClaim(ctx(own), active),
    expects('NOTIFICATION_RECEIPT_REQUIRES_RECONCILIATION'),
  );
  const settlementRace = await Promise.allSettled([
    delivery.settle(ctx(own), active),
    delivery.settle(ctx(own), active),
  ]);
  assert.equal(
    settlementRace.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  assert.equal(
    settlementRace.find(({ status }) => status === 'fulfilled').value.status,
    'SIMULATED',
  );
  const simulatedAudits = await audits(
    first,
    'NOTIFICATION_SIMULATION_RECORDED',
  );
  assert.equal(String(simulatedAudits[0].actorAccountId), id(own));
  maskedOnly(simulatedAudits);
  const terminalAudits = await audits(first, 'NOTIFICATION_TRANSITIONED');
  assert.equal(
    terminalAudits.filter(
      (event) => event.notificationChange.to === 'SIMULATED',
    ).length,
    1,
  );
  assert.equal((await delivery.process(ctx(own), input(first))).replayed, true);
  assert.equal((await attempts(first)).length, 1);
  const loadedAttempt = await NotificationAttempt.findById(
    (await attempts(first))[0]._id,
  );
  loadedAttempt.simulationReceipt.digest = 'f'.repeat(64);
  await assert.rejects(loadedAttempt.save(), { name: 'ValidationError' });
  assert.match((await preview('A. Successful simulation', first)).message, /—/);

  const lostResponse = (await fixture()).notification;
  await assert.rejects(async () => {
    await delivery.process(ctx(admin), input(lostResponse));
    throw new Error('Synthetic response lost after commit');
  }, /Synthetic response lost/);
  assert.equal(
    (await delivery.process(ctx(admin), input(lostResponse))).replayed,
    true,
  );
  assert.equal((await attempts(lostResponse)).length, 1);
  assert.equal(
    (await audits(lostResponse, 'NOTIFICATION_SIMULATION_RECORDED')).length,
    1,
  );

  const retry = (await fixture()).notification;
  const initial = await flaky.process(ctx(admin), input(retry));
  assert.equal(initial.status, 'FAILED');
  assert.equal(+initial.nextAttemptAt, clock() + minute);
  await assert.rejects(
    flaky.process(ctx(admin), input(initial)),
    expects('NOTIFICATION_RETRY_NOT_DUE'),
  );
  advance(minute - 1);
  await assert.rejects(
    flaky.process(ctx(admin), input(initial)),
    expects('NOTIFICATION_RETRY_NOT_DUE'),
  );
  advance(1);
  const retryRace = await Promise.allSettled([
    flaky.claim(ctx(admin), input(initial)),
    flaky.claim(ctx(deputy), input(initial)),
  ]);
  const retried = retryRace.find(({ status }) => status === 'fulfilled').value;
  const retryOwner = retryRace[0].status === 'fulfilled' ? admin : deputy;
  assert.equal(
    retryRace.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  await flaky.execute(ctx(retryOwner), execution(retried));
  assert.equal(
    (await flaky.settle(ctx(retryOwner), execution(retried))).status,
    'SIMULATED',
  );
  assert.deepEqual(
    (await attempts(retry)).map(({ number, status }) => [number, status]),
    [
      [1, 'FAILED'],
      [2, 'SIMULATED'],
    ],
  );
  await preview('B. Temporary failure followed by success', retry, flaky);

  const fail = (await fixture()).notification;
  const permanentResult = await permanent.process(ctx(admin), input(fail));
  assert.equal(permanentResult.reason, 'SIMULATION_PERMANENT');
  assert.equal(permanentResult.nextAttemptAt, undefined);
  await assert.rejects(
    permanent.claim(ctx(admin), input(permanentResult)),
    expects('NOTIFICATION_TRANSITION_DENIED'),
  );
  await preview('C. Permanent failure', fail, permanent);
  const ambiguous = (await fixture()).notification;
  const unknown = await uncertain.process(ctx(admin), input(ambiguous));
  assert.equal(unknown.outcome, 'UNKNOWN');
  assert.equal(unknown.nextAttemptAt, undefined);
  await assert.rejects(
    uncertain.claim(ctx(admin), input(unknown)),
    expects('NOTIFICATION_TRANSITION_DENIED'),
  );

  const exhaust = (await fixture()).notification;
  const failOne = await temporary.process(ctx(admin), input(exhaust));
  assert.equal(+failOne.nextAttemptAt, clock() + minute);
  advance(minute);
  const failTwo = await temporary.process(ctx(admin), input(failOne));
  assert.equal(+failTwo.nextAttemptAt, clock() + 5 * minute);
  advance(5 * minute);
  const failThree = await temporary.process(ctx(admin), input(failTwo));
  assert.equal(failThree.nextAttemptAt, undefined);
  await assert.rejects(
    temporary.claim(ctx(admin), input(failThree)),
    expects('NOTIFICATION_TRANSITION_DENIED'),
  );
  assert.deepEqual(
    (await attempts(exhaust)).map(({ number }) => number),
    [1, 2, 3],
  );
  await preview('D. Retry exhaustion', exhaust, temporary);

  const guardian = await person();
  const ward = await profile(undefined, '2024-01-01');
  const relationship = await guardianAuthority(guardian, ward);
  await allow(ward, guardian);
  const validGuardian = (await fixture({ recipient: guardian, target: ward }))
    .notification;
  assert.equal(
    (await delivery.process(ctx(admin), input(validGuardian))).status,
    'SIMULATED',
  );
  const guarded = (await fixture({ recipient: guardian, target: ward }))
    .notification;
  await GuardianRelationship.collection.updateOne(
    { _id: relationship._id },
    { $set: { status: 'REVOKED', revokedAt: new Date(clock()) } },
  );
  const revoked = await delivery.process(ctx(admin), input(guarded));
  assert.deepEqual(
    [revoked.status, revoked.reason, (await attempts(guarded)).length],
    ['SUPPRESSED', 'AUTHORITY_UNAVAILABLE', 0],
  );
  await preview('E. Guardian revocation', guarded);

  const contact = (await fixture()).notification;
  const claimedContact = await delivery.claim(ctx(admin), input(contact));
  // Change authoritative contact after the claim, while the execution fence is acquired.
  const originalFind = User.collection.findOneAndUpdate;
  let changed = false;
  User.collection.findOneAndUpdate = async function (filter, update, options) {
    if (!changed && String(filter._id) === id(owner)) {
      changed = true;
      await User.collection.updateOne(
        { _id: owner._id },
        {
          $set: {
            mobileNumber: '+639855399997',
            mobileVerifiedAt: new Date(clock()),
          },
        },
      );
    }
    return originalFind.call(this, filter, update, options);
  };
  try {
    const suppressed = await delivery.execute(
      ctx(admin),
      execution(claimedContact),
    );
    assert(changed);
    assert.deepEqual(
      [suppressed.status, suppressed.reason],
      ['SUPPRESSED', 'CONTACT_CHANGED'],
    );
    assert.equal((await attempts(contact))[0].simulationReceipt, undefined);
  } finally {
    User.collection.findOneAndUpdate = originalFind;
    await User.collection.updateOne(
      { _id: owner._id },
      {
        $set: {
          mobileNumber: owner.mobileNumber,
          mobileVerifiedAt: owner.mobileVerifiedAt,
        },
      },
    );
  }
  await preview('F. Contact replacement', contact);

  const interrupted = (await fixture()).notification;
  const former = await delivery.claim(ctx(admin), input(interrupted));
  advance(minute - 1);
  await assert.rejects(
    delivery.recover(ctx(deputy), input(former)),
    expects('NOTIFICATION_RECOVERY_UNAVAILABLE'),
  );
  advance(1);
  const recoveries = await Promise.allSettled([
    delivery.recover(ctx(admin), input(former)),
    delivery.recover(ctx(deputy), input(former)),
  ]);
  assert.equal(
    recoveries.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  const moved = recoveries.find(({ status }) => status === 'fulfilled').value;
  const newOwner = recoveries[0].status === 'fulfilled' ? admin : deputy;
  assert.notEqual(moved.claimId, former.claimId);
  assert.equal(moved.attempt, former.attempt);
  await assert.rejects(
    delivery.execute(ctx(admin), execution(former)),
    expects('NOTIFICATION_CLAIM_DENIED'),
  );
  await assert.rejects(
    delivery.settle(ctx(admin), execution(former)),
    expects('NOTIFICATION_CLAIM_DENIED'),
  );
  await delivery.execute(ctx(newOwner), execution(moved));
  await delivery.settle(ctx(newOwner), execution(moved));
  assert.equal((await attempts(interrupted)).length, 1);
  assert.equal(
    (await audits(interrupted, 'NOTIFICATION_CLAIM_RECOVERED')).length,
    1,
  );
  await preview('G. Interrupted processing', interrupted);

  const durable = (await fixture()).notification;
  const firstOwner = await delivery.claim(ctx(admin), input(durable));
  const realReceipt = await delivery.execute(ctx(admin), execution(firstOwner));
  const nativeAudit = AuditLog.create;
  AuditLog.create = async function (events, ...rest) {
    if (
      events[0]?.eventType === 'NOTIFICATION_TRANSITIONED' &&
      events[0].notificationChange.to === 'SIMULATED'
    )
      throw new Error('Synthetic settlement audit failure');
    return nativeAudit.call(this, events, ...rest);
  };
  try {
    await assert.rejects(
      delivery.settle(ctx(admin), execution(firstOwner)),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal((await stored(durable)).status, 'PROCESSING');
    assert.equal(
      (await attempts(durable))[0].simulationReceipt.reference,
      realReceipt.simulatedReference,
    );
  } finally {
    AuditLog.create = nativeAudit;
  }
  await User.collection.updateOne(
    { _id: owner._id },
    { $set: { status: 'SUSPENDED' } },
  );
  advance(minute);
  AuditLog.create = async function (events, ...rest) {
    if (events[0]?.eventType === 'NOTIFICATION_CLAIM_RECOVERED')
      throw new Error('Synthetic takeover audit failure');
    return nativeAuditCreate.call(this, events, ...rest);
  };
  try {
    await assert.rejects(
      delivery.recover(ctx(deputy), input(firstOwner)),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal((await stored(durable)).processing.id, firstOwner.claimId);
    assert.equal(
      (await attempts(durable))[0].simulationReceipt.reference,
      realReceipt.simulatedReference,
    );
  } finally {
    AuditLog.create = nativeAuditCreate;
  }
  const reconciled = await delivery.recover(ctx(deputy), input(firstOwner));
  assert.equal(reconciled.status, 'SIMULATED');
  await assert.rejects(
    delivery.execute(ctx(admin), execution(firstOwner)),
    expects('NOTIFICATION_CLAIM_DENIED'),
  );
  assert.equal(
    (await audits(durable, 'NOTIFICATION_SIMULATION_RECORDED')).length,
    1,
  );
  await User.collection.updateOne(
    { _id: owner._id },
    { $set: { status: 'ACTIVE' } },
  );
  await preview('H. Durable receipt recovery', durable);

  const retryPermission = (await fixture()).notification;
  const due = await flaky.process(ctx(admin), input(retryPermission));
  const permission = await NotificationPermission.findOne({
    recipientId: owner._id,
    patientId: patient._id,
    type: 'APPOINTMENT_CONFIRMED',
  });
  await NotificationPermission.updateOne(
    { _id: permission._id },
    { $set: { decision: 'WITHDRAWN' } },
  );
  advance(minute);
  const rejected = await flaky.process(ctx(admin), input(due));
  assert.equal(rejected.reason, 'PERMISSION_WITHDRAWN');
  assert.equal((await attempts(retryPermission)).length, 1);
  await NotificationPermission.updateOne(
    { _id: permission._id },
    { $set: { decision: 'GRANTED' } },
  );

  const obsolete = await fixture();
  await booking.decide(ctx(admin), id(obsolete.appointment), 'cancel', {
    confirmed: true,
    version: obsolete.appointment.__v,
    reason: 'Synthetic cancellation',
  });
  assert.equal(
    (await delivery.process(ctx(admin), input(obsolete.notification))).reason,
    'SOURCE_OBSOLETE',
  );
  assert.equal((await attempts(obsolete.notification)).length, 0);
  const replaced = await fixture();
  const activeReplacement = await delivery.claim(
    ctx(admin),
    input(replaced.notification),
  );
  const { date, start } = replaced.appointment.scheduled;
  const originalMinute =
    (+start - Date.parse(date + 'T00:00:00+08:00')) / minute;
  const change = (version, startMinute) =>
    booking.decide(ctx(deputy), id(replaced.appointment), 'reschedule', {
      confirmed: true,
      version,
      doctorId: String(replaced.appointment.doctorId),
      scheduled: { date, startMinute },
      reason: 'SCHEDULE_CHANGE',
    });
  await change(replaced.appointment.__v, 1000);
  await change(replaced.appointment.__v + 1, originalMinute);
  const staleInterval = await delivery.execute(
    ctx(admin),
    execution(activeReplacement),
  );
  assert.equal(staleInterval.reason, 'SOURCE_OBSOLETE');
  assert.equal(
    (await attempts(replaced.notification))[0].simulationReceipt,
    undefined,
  );

  const changedConsent = (await fixture()).notification;
  const held = await delivery.claim(ctx(admin), input(changedConsent));
  await NotificationPermission.updateOne(
    { _id: permission._id },
    { $set: { decision: 'DENIED' } },
  );
  advance(minute);
  assert.equal(
    (await delivery.recover(ctx(deputy), input(held))).reason,
    'PERMISSION_WITHDRAWN',
  );
  await NotificationPermission.updateOne(
    { _id: permission._id },
    { $set: { decision: 'GRANTED' } },
  );

  const lostPermission = (await fixture()).notification;
  await NotificationPermission.deleteOne({ _id: permission._id });
  assert.equal(
    (await delivery.process(ctx(admin), input(lostPermission))).reason,
    'PERMISSION_REQUIRED',
  );
  await allow(patient, owner);
  const noVerifiedContact = (await fixture()).notification;
  await User.collection.updateOne(
    { _id: owner._id },
    { $unset: { mobileVerifiedAt: 1 } },
  );
  assert.equal(
    (await delivery.process(ctx(admin), input(noVerifiedContact))).reason,
    'CONTACT_UNAVAILABLE',
  );
  await User.collection.updateOne(
    { _id: owner._id },
    { $set: { mobileVerifiedAt: owner.mobileVerifiedAt } },
  );

  const revised = await fixture();
  await Appointment.collection.updateOne(
    { _id: revised.appointment._id },
    { $inc: { __v: 1 } },
  );
  assert.equal(
    (await delivery.process(ctx(admin), input(revised.notification))).status,
    'SIMULATED',
  );

  const queued = (await fixture()).notification;
  assert.equal(
    (await delivery.cancel(ctx(admin), input(queued))).status,
    'CANCELLED',
  );
  const cancellable = (await fixture()).notification;
  const cancellableClaim = await delivery.claim(ctx(admin), input(cancellable));
  assert.equal(
    (await delivery.cancelClaim(ctx(admin), execution(cancellableClaim)))
      .status,
    'CANCELLED',
  );
  assert.equal((await attempts(cancellable))[0].status, 'CANCELLED');

  const timeout = (await fixture()).notification;
  const timeLimited = construct('timeout', {
    NOTIFICATION_MAX_ATTEMPTS: '1',
    NOTIFICATION_PROCESSING_LEASE_SECONDS: '1',
  });
  const timedClaim = await timeLimited.claim(ctx(admin), input(timeout));
  assert.equal(+timedClaim.leaseUntil, clock() + 1000);
  assert.equal(
    (await timeLimited.execute(ctx(admin), execution(timedClaim))).outcome,
    'FAILED',
  );
  assert.equal(
    (await timeLimited.settle(ctx(admin), execution(timedClaim))).nextAttemptAt,
    undefined,
  );
  assert.equal((await stored(timeout)).reason, 'SIMULATION_TIMEOUT');

  const small = construct('success', {
    NOTIFICATION_PROCESSING_BATCH_SIZE: '1',
  });
  const batchA = (await fixture()).notification;
  const batchB = (await fixture()).notification;
  const futureRetry = (await fixture()).notification;
  await temporary.process(ctx(admin), input(futureRetry));
  const expectedFirst = await Notification.findOne({ status: 'PENDING' })
    .sort({ nextAttemptAt: 1, reference: 1 })
    .lean();
  await assert.rejects(
    small.processBatch(ctx(admin), { limit: 2 }),
    expects('INVALID_NOTIFICATION_INPUT'),
  );
  const one = await small.processBatch(ctx(admin));
  assert.deepEqual(
    one.map(({ reference }) => reference),
    [expectedFirst.reference],
  );
  if (one[0].reference === batchA.reference)
    assert.equal((await stored(batchB)).status, 'PENDING');
  assert.equal((await attempts(futureRetry)).length, 1);

  await PatientProfile.updateOne(
    { _id: patient._id },
    { $set: { status: 'ARCHIVED', archivedAt: new Date(clock()) } },
  );
  assert.equal(
    (await delivery.process(ctx(admin), input(batchB))).reason,
    'PATIENT_UNAVAILABLE',
  );
  await PatientProfile.updateOne(
    { _id: patient._id },
    { $set: { status: 'ACTIVE' }, $unset: { archivedAt: 1 } },
  );
  await fixture();
  const long = (await fixture({ language: 'fil' })).notification;
  const boundedResults = await construct('success', {
    NOTIFICATION_SIMULATED_MESSAGE_MAX_LENGTH: '55',
  }).processBatch(ctx(admin));
  assert(boundedResults.some((entry) => entry.status === 'SIMULATED'));
  assert(
    boundedResults.some(
      (entry) =>
        entry.reference === long.reference &&
        entry.code === 'INVALID_NOTIFICATION_INPUT',
    ),
  );
  assert.equal((await attempts(long)).length, 0);

  assert.equal(await ClinicalRecord.countDocuments(), 0);
  assert.equal(await CareGrant.countDocuments(), 0);
  const persisted = await Appointment.findById(revised.appointment._id).lean();
  assert.deepEqual(persisted.scheduled, revised.appointment.scheduled);
  assert.equal(persisted.status, 'CONFIRMED');
  assert.equal(persisted.__v, revised.appointment.__v + 1);
  assert.equal(notices.length >= 8, true);
  if (process.argv.includes('--delivery-demo'))
    for (const entry of demo)
      process.stdout.write(JSON.stringify(entry) + '\n');
  process.stdout.write(
    'Simulation-only delivery verified claims, retries, suppression, leases, durable receipt recovery, bounded selection, and audit rollback.\n',
  );
}
