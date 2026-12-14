import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { AuditLog, User } from '../src/auth/models.js';
import { createRateLimiter } from '../src/auth/rate-limit.js';
import { installSyntheticDoctorAppointmentIndexes } from '../src/appointments/doctor/indexes.js';
import { AppointmentInbox } from '../src/notifications/management/inbox-model.js';
import { inboxOperations } from '../src/notifications/management/inbox.js';
import { notificationPreferences } from '../src/notifications/management/preferences.js';
import { NotificationPermission } from '../src/notifications/models.js';
import {
  adminIndexPlan,
  appointmentNotificationEventIndexPlan,
  deliveryIndexPlan,
  inboxIndexPlan,
  installSyntheticNotificationIndexes,
  notificationIndexPlan,
  reminderIndexPlan,
} from '../src/notifications/indexes.js';
import { verifyAppointmentInventory } from './appointment-index-inventory.js';

const id = (row) => String(row._id);
const reject = (code) => ({ code });
function deferred() {
  let release;
  const reached = new Promise((resolve) => {
    release = resolve;
  });
  return { release, reached };
}

async function inject(target, method, interceptor, work) {
  const original = target[method];
  target[method] = function (...args) {
    return interceptor(original.bind(this), ...args);
  };
  try {
    return await work();
  } finally {
    target[method] = original;
  }
}

export async function verifyInboxCaptureFailure(f, booking, approval) {
  const { command, find, result } = f;
  await inject(
    AppointmentInbox,
    'create',
    () => {
      throw Error('Synthetic inbox capture unavailable');
    },
    async () => {
      result(
        await command(booking.appointmentId, 'approve', approval),
        503,
        'APPOINTMENTS_UNAVAILABLE',
      );
    },
  );
  const current = await find(booking);
  assert.equal(current.status, 'PENDING_APPROVAL');
  assert.equal(
    await AuditLog.countDocuments({
      targetReference: current._id,
      eventType: 'APPOINTMENT_CONFIRMED',
    }),
    0,
  );
  assert.equal(
    await AppointmentInbox.countDocuments({ appointmentId: current._id }),
    0,
  );
}

export async function verifyNotificationSecurity(
  f,
  authorizedEntry,
  createdAppointment,
) {
  const { db, env, clock, owner, profile } = f;
  const context = () => ({
    requestId: randomUUID(),
    principal: {
      userId: id(owner),
      role: 'PATIENT',
      accountStatus: 'ACTIVE',
      securityVersion: owner.securityVersion ?? 0,
    },
  });
  const prefs = notificationPreferences(env, clock);
  const inbox = inboxOperations(env, clock);
  const scope = { recipientId: owner._id, patientId: null, type: null };
  assert.equal(await NotificationPermission.countDocuments(scope), 0);
  await inject(
    AuditLog,
    'create',
    (original, docs, options) => {
      if (docs[0]?.eventType === 'NOTIFICATION_PERMISSION_CHANGED')
        throw Error('Synthetic preference audit unavailable');
      return original(docs, options);
    },
    async () => {
      await assert.rejects(
        prefs.permission(context(), true),
        reject('NOTIFICATION_UNAVAILABLE'),
      );
    },
  );
  assert.equal(await NotificationPermission.countDocuments(scope), 0);
  assert.equal((await prefs.read(context())).permissionGranted, false);

  const granting = deferred();
  const withdrawing = deferred();
  const resume = deferred();
  let observeWithdrawal = false;
  await inject(
    User.collection,
    'findOneAndUpdate',
    (original, filter, ...args) => {
      if (observeWithdrawal && String(filter._id) === id(owner))
        withdrawing.release();
      return original(filter, ...args);
    },
    () =>
      inject(
        AuditLog,
        'create',
        async (original, docs, options) => {
          if (docs[0]?.notificationPreference?.decision === 'GRANTED') {
            granting.release();
            await resume.reached;
          }
          return original(docs, options);
        },
        async () => {
          const grant = prefs.permission(context(), true);
          await Promise.race([
            granting.reached,
            grant.then(() => assert.fail('Grant bypassed audit barrier')),
          ]);
          observeWithdrawal = true;
          const withdrawal = prefs.permission(context(), false);
          try {
            await Promise.race([
              withdrawing.reached,
              withdrawal.then(() =>
                assert.fail('Withdrawal bypassed account fence'),
              ),
            ]);
          } finally {
            resume.release();
          }
          assert.equal((await grant).permissionGranted, true);
          assert.equal((await withdrawal).permissionGranted, false);
        },
      ),
  );
  assert.equal(await NotificationPermission.countDocuments(scope), 1);
  assert.deepEqual(
    (
      await AuditLog.find({
        eventType: 'NOTIFICATION_PERMISSION_CHANGED',
        targetReference: owner._id,
      })
        .sort({ _id: 1 })
        .lean()
    ).map((entry) => entry.notificationPreference.decision),
    ['GRANTED', 'WITHDRAWN'],
  );
  await prefs.permission(context(), true);
  await inject(
    AuditLog,
    'create',
    (original, docs, options) => {
      if (docs[0]?.notificationPreference?.decision === 'WITHDRAWN')
        throw Error('Synthetic withdrawal audit unavailable');
      return original(docs, options);
    },
    async () => {
      await assert.rejects(
        prefs.permission(context(), false),
        reject('NOTIFICATION_UNAVAILABLE'),
      );
    },
  );
  assert.equal((await prefs.read(context())).permissionGranted, true);
  await NotificationPermission.collection.dropIndex(
    'notification_permission_scope',
  );
  try {
    await assert.rejects(
      prefs.permission(context(), false),
      reject('NOTIFICATION_INDEXES_REQUIRED'),
    );
  } finally {
    await installSyntheticNotificationIndexes(db);
  }
  assert.equal((await prefs.read(context())).permissionGranted, true);
  await NotificationPermission.deleteOne(scope); // Dispose of the isolated stress fixture before the end-to-end flow.

  await inject(
    AuditLog,
    'create',
    (original, docs, options) => {
      if (docs[0]?.eventType === 'NOTIFICATION_LANGUAGE_CHANGED')
        throw Error('Synthetic language audit unavailable');
      return original(docs, options);
    },
    () =>
      assert.rejects(
        prefs.language(context(), 'fil'),
        reject('NOTIFICATION_UNAVAILABLE'),
      ),
  );
  assert.equal((await prefs.read(context())).language, null);

  // Distinct disposable source markers exercise the bounded projection only.
  const source = await AppointmentInbox.findById(authorizedEntry.id).lean();
  const sample = () => ({
    sourceId: String(new mongoose.Types.ObjectId()),
    recipientId: source.recipientId,
    patientId: source.patientId,
    appointmentId: createdAppointment._id,
    appointmentReference: source.appointmentReference,
    appointmentVersion: source.appointmentVersion,
    type: source.type,
    start: source.start,
    end: source.end,
    occurredAt: source.occurredAt,
    createdAt: source.createdAt,
    readAt: null,
  });
  const seeded = await AppointmentInbox.insertMany(
    Array.from({ length: 100 }, sample),
  );
  try {
    const before = await inbox.count(context(), id(profile));
    assert.equal(before.unread, 101);
    await inject(
      AppointmentInbox,
      'updateMany',
      () => {
        throw Error('Synthetic read-state write failure');
      },
      () =>
        assert.rejects(
          inbox.markAll(context(), id(profile)),
          reject('NOTIFICATION_UNAVAILABLE'),
        ),
    );
    assert.deepEqual(await inbox.count(context(), id(profile)), before);

    const later = sample();
    let laterId;
    await inject(
      AppointmentInbox,
      'updateMany',
      async (original, ...args) => {
        // Inserting after selection exercises the bounded ID snapshot. This raw
        // synthetic writer intentionally does not participate in the account fence.
        if (!laterId)
          laterId = (await AppointmentInbox.collection.insertOne(later))
            .insertedId;
        return original(...args);
      },
      async () => {
        assert.deepEqual(await inbox.markAll(context(), id(profile)), {
          marked: 100,
          remaining: true,
        });
      },
    );
    assert.equal((await AppointmentInbox.findById(laterId)).readAt, null);
    assert.equal((await inbox.count(context(), id(profile))).unread, 2);
    await AppointmentInbox.deleteOne({ _id: laterId });
  } finally {
    await AppointmentInbox.deleteMany({
      _id: { $in: seeded.map((row) => row._id) },
    });
    await AppointmentInbox.updateOne(
      { _id: source._id },
      { $set: { readAt: null } },
    );
  }

  // Reconstruct the pre-7.5 scope assignment at the generic limiter boundary.
  // No booking endpoint traffic or changes to deployed quotas are needed.
  const limiter = createRateLimiter({
    secret: env.SESSION_SECRET,
    clock,
    accountLimit: 3,
  });
  const shared = randomUUID();
  for (let index = 0; index < 3; index += 1)
    assert.equal(
      (await limiter.forBinding('appointmentBooking', shared)).allowed,
      true,
    );
  assert.equal(
    (await limiter.forBinding('appointmentBooking', shared)).allowed,
    false,
  );
  const separate = randomUUID();
  for (let index = 0; index < 3; index += 1)
    assert.equal(
      (await limiter.forBinding('notificationInbox', separate)).allowed,
      true,
    );
  assert.equal(
    (await limiter.forBinding('notificationInbox', separate)).allowed,
    false,
  );
  assert.equal(
    (await limiter.forBinding('appointmentBooking', separate)).allowed,
    true,
  );

  await installSyntheticDoctorAppointmentIndexes(db);
  await verifyAppointmentInventory(
    db,
    [
      ['7.1 notification foundation', notificationIndexPlan],
      ['7.2 simulation delivery', deliveryIndexPlan],
      ['7.3 event integration', appointmentNotificationEventIndexPlan],
      ['7.4 reminder scheduling', reminderIndexPlan],
      ['7.5 scoped inbox', inboxIndexPlan],
      ['7.5 operational directory', adminIndexPlan],
    ],
    49,
  );
  return 'Permission rollback and ordering, bounded read-all with concurrent arrival, independent rate buckets, and 49 verified definitions';
}
