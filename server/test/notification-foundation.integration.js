import { exerciseNotificationDelivery } from './notification-delivery.js';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import mongoose from 'mongoose';
import { Appointment } from '../src/appointments/models.js';
import { installSyntheticAppointmentIndexes } from '../src/appointments/indexes.js';
import { appointmentServices } from '../src/appointments/service.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import {
  installSyntheticNotificationIndexes,
  notificationIndexesReady,
  verifySyntheticNotificationDatabase,
} from '../src/notifications/indexes.js';
import {
  Notification,
  NotificationAttempt,
  NotificationPermission,
} from '../src/notifications/models.js';
import { templates } from '../src/notifications/rules.js';
import { notificationServices } from '../src/notifications/service.js';
import { ClinicalRecord, CareGrant } from '../src/patients/models.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { weekdays } from '../src/scheduling/rules.js';
import { createSchedule } from '../src/scheduling/service.js';
import { installServiceAccessIndexes } from '../src/service-access/indexes.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![27017, 27655].includes(port),
);
const dbName = 'manito_appointment_test_' + randomUUID().replaceAll('-', '');
const env = {
  NODE_ENV: 'development',
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  MONGODB_URI:
    'mongodb://127.0.0.1:' +
    port +
    '/?directConnection=true&replicaSet=manitoTest',
  CLIENT_URL: 'http://127.0.0.1:5173',
  OTP_PROVIDER: 'simulation',
  LOGIN_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  STAFF_MFA_ENABLED: 'true',
  GUARDIAN_REVIEW_ENABLED: 'true',
  NOTIFICATION_SMS_MODE: 'simulation',
  NOTIFICATION_LIVE_SMS_ENABLED: 'false',
  SESSION_SECRET: randomBytes(32).toString('base64url'),
};
const day = '2030-05-01';
let now = Date.parse('2030-04-25T00:00:00Z');
const clock = () => now;
const booking = appointmentServices(env, { clock });
const notifications = notificationServices(env, {
  clock,
  legacyFixtures: true,
});
const expects = (code) => ({
  code,
  message: 'Notification operation unavailable.',
});
const id = (row) => String(row._id);
const newId = () => String(new mongoose.Types.ObjectId());
const ctx = (row, age = 0) => ({
  clock,
  requestId: randomUUID(),
  mfaVerifiedAt: now - age,
  principal: {
    role: row.role,
    userId: id(row),
    accountStatus: 'ACTIVE',
    mfaVerified: row.role !== 'PATIENT',
    securityVersion: row.securityVersion,
  },
});
const allow = async (patient, account, type = 'APPOINTMENT_CONFIRMED') =>
  NotificationPermission.create({
    patientId: patient._id,
    recipientId: account._id,
    type,
    channel: 'SMS',
    decision: 'GRANTED',
    provenance: 'SYNTHETIC_FIXTURE',
    recordedAt: new Date(now),
  });
let contacts = 0;
const person = (role = 'PATIENT') =>
  User.create({
    role,
    status: 'ACTIVE',
    firstName: 'Synthetic',
    lastName: role,
    passwordHash: '$argon2id$v=19$fixture',
    ...(role === 'PATIENT'
      ? {
          mobileNumber: '+6398553' + String(++contacts).padStart(5, '0'),
          mobileVerifiedAt: new Date(now - 1000),
          mobileVerificationProvider: 'simulation',
          guardianEligibilityVerifiedAt: new Date(now - 1000),
        }
      : { mfaEnabled: true }),
  });
let identities = 0;
const profile = (account, birth = '1998-01-01') =>
  PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Fixture',
    dateOfBirth: birth,
    patientId: 'MH-' + String(++identities).padStart(6, '0'),
    accountId: account?._id,
  });
const guardianAuthority = (account, ward, reminder = true) =>
  GuardianRelationship.create({
    guardianAccountId: account._id,
    dependentPatientProfileId: ward._id,
    relationshipType: 'mother',
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: [
      'REQUEST_APPOINTMENT',
      'VIEW_APPOINTMENTS',
      ...(reminder ? ['REMINDER_PREFERENCES'] : []),
    ],
  });
const notices = (record) =>
  AuditLog.find({ resourceType: 'NOTIFICATION', targetReference: record._id })
    .sort({ occurredAt: 1, _id: 1 })
    .lean();
const transport = [globalThis.fetch, http.request, https.request];
let calls = 0;
const absentNetwork = () => {
  calls++;
  throw new Error('External transport must not be used');
};
globalThis.fetch = http.request = https.request = absentNetwork;
let verified = false;
try {
  await mongoose.connect(env.MONGODB_URI, {
    dbName,
    autoCreate: false,
    autoIndex: false,
    serverSelectionTimeoutMS: 4000,
  });
  const { db } = mongoose.connection;
  assert.equal(db.databaseName, dbName);
  assert(await verifySyntheticNotificationDatabase(db));
  verified = true;
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  await installSyntheticAppointmentIndexes(db);

  const admin = await person('ADMIN');
  const deputy = await person('ADMIN');
  const clinician = await person('DOCTOR');
  const owner = await person();
  const outsider = await person();
  const originalGuardian = await person();
  const secondGuardian = await person();
  const partialGuardian = await person();
  const patient = await profile(owner);
  const other = await profile(outsider);
  const ward = await profile(undefined, '2023-01-01');
  await guardianAuthority(originalGuardian, ward);
  const currentGuardian = await guardianAuthority(secondGuardian, ward);
  await guardianAuthority(partialGuardian, ward, false);
  await guardianAuthority(outsider, await profile(undefined, '2022-10-02'));

  const specialty = await Specialty.create({
    code: 'NOTICE',
    name: 'Synthetic specialty',
    status: 'ACTIVE',
  });
  const category = await ServiceCategory.create({
    code: 'NOTICE',
    name: 'Synthetic category',
    status: 'ACTIVE',
  });
  const service = await HealthcareService.create({
    serviceId: 'MH-S-000001',
    categoryId: category._id,
    name: 'Synthetic service',
    description: 'Synthetic',
    status: 'ACTIVE',
    durationMinutes: 30,
    published: true,
    directoryRef: randomUUID(),
    publishedCategoryVersion: 0,
  });
  const doctor = await DoctorProfile.create({
    accountId: clinician._id,
    doctorId: 'MH-D-000001',
    displayName: 'Synthetic Doctor',
    professionalTitle: 'Synthetic',
    licenseNumber: 'SYNTHETIC',
    operationalStatus: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    primarySpecialtyId: specialty._id,
    published: true,
    directoryRef: randomUUID(),
    publicationSpecialtyVersions: [{ specialtyId: specialty._id, version: 0 }],
  });
  await DoctorService.create({
    doctorId: doctor._id,
    serviceId: service._id,
    assignedBy: admin._id,
    status: 'ACTIVE',
  });
  await createSchedule(ctx(admin), id(doctor), {
    revision: 0,
    from: '2030-04-27',
    days: Object.fromEntries(
      weekdays.map((name) => [
        name,
        { work: [{ start: 480, end: 1080 }], breaks: [] },
      ]),
    ),
  });
  async function seed(
    person,
    target,
    minute,
    action = 'approve',
    fixtureDate = day,
  ) {
    const input = await booking.submit(ctx(person), {
      patientId: id(target),
      serviceId: id(service),
      requested: { date: fixtureDate, startMinute: minute },
      key: randomUUID(),
      reason: 'SYNTHETIC_PRIVATE_BOOKING_REASON',
    });
    const options =
      action === 'approve'
        ? {
            doctorId: id(doctor),
            scheduled: { date: fixtureDate, startMinute: minute },
            notes: 'SYNTHETIC_PRIVATE_ADMIN_NOTE',
          }
        : { reason: 'SYNTHETIC_PRIVATE_ADMIN_REASON' };
    await booking.decide(ctx(admin), input.id, action, {
      version: 0,
      confirmed: true,
      ...options,
    });
    return Appointment.findById(input.id).lean();
  }
  const confirmed = await seed(owner, patient, 480);
  const dependent = await seed(originalGuardian, ward, 540);
  const rejected = await seed(owner, patient, 600, 'reject');
  const cancelled = await seed(owner, patient, 660, 'cancel');
  const additional = await seed(owner, patient, 720);
  const rollback = await seed(owner, patient, 780);
  const commitFailure = await seed(owner, patient, 840);
  const correlation = async (row, type) =>
    AuditLog.findOne({ targetReference: row._id, eventType: type }).lean();
  async function command(row, recipient, type = 'APPOINTMENT_CONFIRMED') {
    return {
      appointmentId: row.appointmentId,
      sourceEventId: id(await correlation(row, type)),
      patientId: String(row.patientId),
      recipientId: id(recipient),
      type,
      channel: 'SMS',
      language: 'en',
      template: templates[type],
    };
  }
  const first = await command(confirmed, owner);
  const dependentCommand = await command(dependent, originalGuardian);
  const rejection = await command(rejected, owner, 'APPOINTMENT_REJECTED');
  const cancellation = await command(cancelled, owner, 'APPOINTMENT_CANCELLED');
  const more = await command(additional, owner);
  const rollbackInput = await command(rollback, owner);
  const commitInput = await command(commitFailure, owner);
  assert.equal(
    await db.listCollections({ name: 'notifications' }).hasNext(),
    false,
  );
  await assert.rejects(
    notifications.create(ctx(admin), first),
    expects('NOTIFICATION_INDEXES_REQUIRED'),
  );
  await installSyntheticNotificationIndexes(db);
  assert(await notificationIndexesReady(db));
  assert.equal(await Notification.countDocuments(), 0);
  assert.equal(await NotificationAttempt.countDocuments(), 0);
  await assert.rejects(
    notifications.create(ctx(admin), first),
    expects('NOTIFICATION_PERMISSION_REQUIRED'),
  );
  await assert.rejects(
    notifications.create(undefined, first),
    expects('NOTIFICATION_DENIED'),
  );
  for (const account of [clinician, owner, outsider])
    await assert.rejects(
      notifications.create(ctx(account), first),
      expects('NOTIFICATION_DENIED'),
    );
  await assert.rejects(
    notifications.create(ctx(admin, 300_000), first),
    expects('NOTIFICATION_DENIED'),
  );

  const ownerPermission = await allow(patient, owner);
  await allow(patient, owner, rejection.type);
  await allow(patient, owner, cancellation.type);
  await allow(ward, originalGuardian);
  await allow(ward, secondGuardian);
  await allow(ward, partialGuardian);
  await allow(ward, outsider);
  await assert.rejects(
    notifications.create(ctx(admin), { ...first, patientId: id(other) }),
    expects('NOTIFICATION_SOURCE_UNAVAILABLE'),
  );
  await assert.rejects(
    notifications.create(ctx(admin), {
      ...first,
      sourceEventId: dependentCommand.sourceEventId,
    }),
    expects('NOTIFICATION_SOURCE_UNAVAILABLE'),
  );
  await assert.rejects(
    notifications.create(ctx(admin), { ...first, sourceEventId: newId() }),
    expects('NOTIFICATION_SOURCE_UNAVAILABLE'),
  );
  await assert.rejects(
    notifications.create(ctx(admin), {
      ...first,
      appointmentId: 'MH-A-999999',
    }),
    expects('NOTIFICATION_SOURCE_UNAVAILABLE'),
  );
  await assert.rejects(
    notifications.create(ctx(admin), { ...first, recipientId: newId() }),
    expects('NOTIFICATION_RECIPIENT_UNAVAILABLE'),
  );
  await assert.rejects(
    notifications.create(ctx(admin), {
      ...first,
      type: 'APPOINTMENT_REMINDER',
      template: templates.APPOINTMENT_REMINDER,
    }),
    expects('NOTIFICATION_SOURCE_UNAVAILABLE'),
  );
  for (const config of [
    { NOTIFICATION_SMS_MODE: 'twilio' },
    { NOTIFICATION_LIVE_SMS_ENABLED: 'true' },
    { NOTIFICATION_SMS_MODE: undefined },
    { NODE_ENV: 'production' },
  ])
    await assert.rejects(
      notificationServices({ ...env, ...config }, { clock }).create(
        ctx(admin),
        first,
      ),
      expects('NOTIFICATION_UNAVAILABLE'),
    );

  const concurrent = await Promise.all([
    notifications.create(ctx(admin), first),
    notifications.create(ctx(deputy), {
      ...first,
      recipientId: first.recipientId.toUpperCase(),
    }),
  ]);
  assert.deepEqual(concurrent.map((entry) => entry.replayed).sort(), [
    false,
    true,
  ]);
  const [entry] = concurrent;
  assert.equal(entry.reference, concurrent[1].reference);
  const persisted = await Notification.findOne({ reference: entry.reference })
    .select('+contactBinding')
    .lean();
  assert.equal(String(persisted.appointmentId), id(confirmed));
  assert.equal(persisted.appointmentVersion, 1);
  assert.equal(persisted.recipientKind, 'PATIENT');
  assert.equal(
    persisted.timing.start.toISOString(),
    '2030-05-01T00:00:00.000Z',
  );
  assert.equal(persisted.timing.end.toISOString(), '2030-05-01T00:30:00.000Z');
  const creation = await notices(persisted);
  assert.equal(creation.length, 1);
  assert([id(admin), id(deputy)].includes(String(creation[0].actorAccountId)));
  assert.equal(
    String(creation[0].notificationChange.sourceEventId),
    first.sourceEventId,
  );
  assert.equal(creation[0].notificationChange.reference, entry.reference);
  for (const safe of [
    entry,
    creation,
    Notification.hydrate(persisted).toJSON(),
  ]) {
    const text = JSON.stringify(safe);
    assert.doesNotMatch(
      text,
      /SYNTHETIC_PRIVATE|\+639|contactBinding|passwordHash|messageBody/,
    );
  }
  const competing = await Promise.allSettled([
    notifications.create(ctx(admin), rejection),
    notifications.create(ctx(deputy), { ...rejection, language: 'fil' }),
  ]);
  assert.equal(
    competing.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  assert.equal(
    competing.find(({ status }) => status === 'rejected').reason.code,
    'NOTIFICATION_IDENTITY_CONFLICT',
  );
  await assert.rejects(
    notifications.create(ctx(admin), { ...first, language: 'fil' }),
    expects('NOTIFICATION_IDENTITY_CONFLICT'),
  );

  const fresh = await Promise.all([
    notifications.create(ctx(admin), cancellation),
    notifications.create(ctx(deputy), more),
  ]);
  assert.equal(new Set(fresh.map((row) => row.reference)).size, 2);
  assert(fresh.every((row) => row.reference !== entry.reference));
  const readPersisted = await Notification.findOne({
    reference: entry.reference,
  });
  readPersisted.reference = 'MH-N-999999';
  assert.equal(readPersisted.reference, entry.reference);

  // Current authority is independent of historical requester attribution.
  const carer = await notifications.create(ctx(admin), dependentCommand);
  const guardianTwo = { ...dependentCommand, recipientId: id(secondGuardian) };
  const second = await notifications.create(ctx(admin), guardianTwo);
  assert.notEqual(second.reference, carer.reference);
  assert.equal(
    String((await Appointment.findById(dependent._id)).requesterId),
    id(originalGuardian),
  );
  for (const person of [outsider, partialGuardian])
    await assert.rejects(
      notifications.create(ctx(admin), {
        ...dependentCommand,
        recipientId: id(person),
      }),
      expects('NOTIFICATION_AUTHORITY_UNAVAILABLE'),
    );
  await GuardianRelationship.collection.updateOne(
    { guardianAccountId: originalGuardian._id },
    { $set: { status: 'REVOKED', revokedAt: new Date(now) } },
  );
  await assert.rejects(
    notifications.create(ctx(admin), dependentCommand),
    expects('NOTIFICATION_AUTHORITY_UNAVAILABLE'),
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), carer.reference), {
    eligible: false,
    reason: 'AUTHORITY_UNAVAILABLE',
  });
  const suppressed = await notifications.invalidate(ctx(admin), {
    reference: carer.reference,
    version: 0,
    outcome: 'SUPPRESSED',
  });
  assert.equal(suppressed.status, 'SUPPRESSED');
  await User.updateOne(
    { _id: secondGuardian._id },
    { $set: { status: 'SUSPENDED' } },
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), second.reference), {
    eligible: false,
    reason: 'RECIPIENT_UNAVAILABLE',
  });
  await User.updateOne(
    { _id: secondGuardian._id },
    { $set: { status: 'ACTIVE' } },
  );
  await PatientProfile.updateOne(
    { _id: ward._id },
    { $set: { status: 'ARCHIVED', archivedAt: new Date(now) } },
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), second.reference), {
    eligible: false,
    reason: 'PATIENT_UNAVAILABLE',
  });
  await PatientProfile.updateOne(
    { _id: ward._id },
    { $set: { status: 'ACTIVE' }, $unset: { archivedAt: 1 } },
  );
  await User.updateOne(
    { _id: secondGuardian._id },
    { $unset: { mobileVerifiedAt: 1 } },
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), second.reference), {
    eligible: false,
    reason: 'CONTACT_UNAVAILABLE',
  });
  await User.updateOne(
    { _id: secondGuardian._id },
    {
      $set: {
        mobileVerifiedAt: secondGuardian.mobileVerifiedAt,
        mobileNumber: '+639855399999',
      },
    },
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), second.reference), {
    eligible: false,
    reason: 'CONTACT_CHANGED',
  });
  await User.updateOne(
    { _id: secondGuardian._id },
    { $set: { mobileNumber: secondGuardian.mobileNumber } },
  );
  await GuardianRelationship.updateOne(
    { _id: currentGuardian._id },
    { $set: { expiresAt: new Date(now) } },
  );
  assert.deepEqual(await notifications.recheck(ctx(admin), second.reference), {
    eligible: false,
    reason: 'AUTHORITY_UNAVAILABLE',
  });

  await GuardianRelationship.updateOne(
    { _id: currentGuardian._id },
    { $unset: { expiresAt: 1 } },
  );
  const originalGuardianFence =
    GuardianRelationship.collection.findOneAndUpdate;
  let guardianRevoked = false;
  GuardianRelationship.collection.findOneAndUpdate = async function (
    query,
    update,
    opts,
  ) {
    if (!guardianRevoked && String(query._id) === id(currentGuardian)) {
      guardianRevoked = true;
      await GuardianRelationship.collection.updateOne(
        { _id: currentGuardian._id },
        {
          $set: { status: 'REVOKED', revokedAt: new Date(now) },
        },
      );
    }
    return originalGuardianFence.call(this, query, update, opts);
  };
  try {
    await assert.rejects(
      notifications.fixtures.claim(ctx(admin), {
        reference: second.reference,
        version: 0,
      }),
      expects('NOTIFICATION_AUTHORITY_UNAVAILABLE'),
    );
    assert(guardianRevoked);
    assert.equal(await NotificationAttempt.countDocuments(), 0);
  } finally {
    GuardianRelationship.collection.findOneAndUpdate = originalGuardianFence;
  }

  // Verify the database constraints without depending on ODM input validation.
  const { _id, ...uniqueFields } = persisted;
  void _id;
  await assert.rejects(
    Notification.collection.insertOne({
      ...uniqueFields,
      recipientId: outsider._id,
    }),
    { code: 11000 },
  );
  await assert.rejects(
    Notification.collection.insertOne({
      ...uniqueFields,
      reference: 'MH-N-999999',
    }),
    { code: 11000 },
  );
  const names = (
    await NotificationAttempt.collection.listIndexes().toArray()
  ).map((entry) => entry.name);
  assert(names.includes('notificationId_1_number_1'));
  await NotificationAttempt.collection.dropIndex('notificationId_1_number_1');
  await assert.rejects(
    notifications.fixtures.claim(ctx(admin), {
      reference: entry.reference,
      version: 0,
    }),
    expects('NOTIFICATION_INDEXES_REQUIRED'),
  );
  assert.equal(await NotificationAttempt.countDocuments(), 0);
  assert.equal((await Notification.findById(persisted._id)).status, 'PENDING');
  await NotificationAttempt.collection.createIndex({
    notificationId: 1,
    number: 1,
  });
  assert.equal(await notificationIndexesReady(db), false);
  await NotificationAttempt.collection.dropIndex('notificationId_1_number_1');
  await installSyntheticNotificationIndexes(db);

  // Interleave a real permission write before the transaction's source fence.
  const permissionFence = NotificationPermission.collection.findOneAndUpdate;
  let changed = false;
  NotificationPermission.collection.findOneAndUpdate = async function (
    query,
    update,
    opts,
  ) {
    if (!changed && String(query._id) === id(ownerPermission)) {
      changed = true;
      await NotificationPermission.collection.updateOne(
        { _id: ownerPermission._id },
        { $set: { decision: 'WITHDRAWN' } },
      );
    }
    return permissionFence.call(this, query, update, opts);
  };
  try {
    await assert.rejects(
      notifications.fixtures.claim(ctx(admin), {
        reference: entry.reference,
        version: 0,
      }),
      expects('NOTIFICATION_PERMISSION_WITHDRAWN'),
    );
    assert(changed);
    assert.equal(await NotificationAttempt.countDocuments(), 0);
  } finally {
    NotificationPermission.collection.findOneAndUpdate = permissionFence;
  }
  await assert.rejects(
    notifications.create(ctx(admin), first),
    expects('NOTIFICATION_PERMISSION_WITHDRAWN'),
  );
  await NotificationPermission.updateOne(
    { _id: ownerPermission._id },
    { $set: { decision: 'GRANTED' } },
  );

  const originalUserFence = User.collection.findOneAndUpdate;
  let contactChanged = false;
  User.collection.findOneAndUpdate = async function (query, update, opts) {
    if (!contactChanged && String(query._id) === id(owner)) {
      contactChanged = true;
      await User.collection.updateOne(
        { _id: owner._id },
        {
          $set: {
            mobileNumber: '+639855399998',
            mobileVerifiedAt: new Date(now),
          },
        },
      );
    }
    return originalUserFence.call(this, query, update, opts);
  };
  try {
    await assert.rejects(
      notifications.fixtures.claim(ctx(admin), {
        reference: entry.reference,
        version: 0,
      }),
      expects('NOTIFICATION_CONTACT_CHANGED'),
    );
    assert(contactChanged);
    assert.equal(await NotificationAttempt.countDocuments(), 0);
  } finally {
    User.collection.findOneAndUpdate = originalUserFence;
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

  await assert.rejects(
    notifications.fixtures.claim(ctx(admin), {
      reference: 'MH-N-999998',
      version: 0,
    }),
    expects('NOTIFICATION_NOT_FOUND'),
  );
  await assert.rejects(
    notifications.fixtures.claim(ctx(admin), {
      reference: entry.reference,
      version: -1,
    }),
    expects('INVALID_NOTIFICATION_INPUT'),
  );
  const originalAttempt = NotificationAttempt.create;
  NotificationAttempt.create = async () => {
    throw new Error('Injected attempt persistence failure');
  };
  try {
    await assert.rejects(
      notifications.fixtures.claim(ctx(admin), {
        reference: entry.reference,
        version: 0,
      }),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal(await NotificationAttempt.countDocuments(), 0);
    assert.equal(
      (await Notification.findById(persisted._id)).status,
      'PENDING',
    );
  } finally {
    NotificationAttempt.create = originalAttempt;
  }
  const claimInput = { reference: entry.reference, version: 0 };
  const originalAudit = AuditLog.create;
  AuditLog.create = async function (events, ...opts) {
    if (events[0]?.eventType === 'NOTIFICATION_ATTEMPT_RECORDED')
      throw new Error('Injected audit failure');
    return originalAudit.call(this, events, ...opts);
  };
  try {
    await assert.rejects(
      notifications.fixtures.claim(ctx(admin), claimInput),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal(await NotificationAttempt.countDocuments(), 0);
    assert.equal(
      (await Notification.findById(persisted._id)).status,
      'PENDING',
    );
    assert.equal((await notices(persisted)).length, 1);
  } finally {
    AuditLog.create = originalAudit;
  }
  const claim = await Promise.allSettled([
    notifications.fixtures.claim(ctx(admin), claimInput),
    notifications.fixtures.claim(ctx(admin), claimInput),
  ]);
  assert.equal(claim.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(
    claim.find(({ status }) => status === 'rejected').reason.code,
    'NOTIFICATION_STALE',
  );
  const claimed = claim.find(({ status }) => status === 'fulfilled').value;
  const attempt = await NotificationAttempt.findOne({
    notificationId: persisted._id,
  }).lean();
  assert.equal(attempt.number, 1);
  assert.equal(attempt.mode, 'simulation');
  await assert.rejects(
    NotificationAttempt.collection.insertOne({
      ...attempt,
      _id: new mongoose.Types.ObjectId(),
    }),
    { code: 11000 },
  );
  const done = {
    reference: entry.reference,
    version: 1,
    claimId: claimed.claimId,
    outcome: 'SIMULATED',
    providerReference: 'sim_' + 'a'.repeat(32),
  };
  await assert.rejects(
    notifications.fixtures.finish(ctx(deputy), done),
    expects('NOTIFICATION_CLAIM_DENIED'),
  );
  await assert.rejects(
    notifications.fixtures.finish(ctx(admin), {
      ...done,
      outcome: 'DELIVERED',
    }),
    expects('INVALID_NOTIFICATION_INPUT'),
  );
  const completed = await notifications.fixtures.finish(ctx(admin), done);
  assert.equal(completed.status, 'SIMULATED');
  assert.equal(
    await NotificationAttempt.countDocuments({
      notificationId: persisted._id,
      status: 'SIMULATED',
    }),
    1,
  );
  const terminal = await NotificationAttempt.findById(attempt._id);
  terminal.providerReference = 'sim_' + 'b'.repeat(32);
  await assert.rejects(terminal.save(), { name: 'ValidationError' });
  await assert.rejects(
    notifications.fixtures.claim(ctx(admin), {
      reference: entry.reference,
      version: 2,
    }),
    expects('NOTIFICATION_TRANSITION_DENIED'),
  );
  assert.deepEqual(
    (await notices(persisted)).map(({ eventType }) => eventType),
    [
      'NOTIFICATION_CREATED',
      'NOTIFICATION_TRANSITIONED',
      'NOTIFICATION_ATTEMPT_RECORDED',
      'NOTIFICATION_TRANSITIONED',
      'NOTIFICATION_ATTEMPT_RECORDED',
    ],
  );

  const cancellationRow = fresh[0];
  const cancellable = await notifications.fixtures.claim(ctx(admin), {
    reference: cancellationRow.reference,
    version: 0,
  });
  const cancellationPermission = await NotificationPermission.findOne({
    recipientId: owner._id,
    type: 'APPOINTMENT_CANCELLED',
  });
  await NotificationPermission.updateOne(
    { _id: cancellationPermission._id },
    { $set: { decision: 'DENIED' } },
  );
  await assert.rejects(
    notifications.fixtures.finish(ctx(admin), {
      reference: cancellable.reference,
      version: 1,
      claimId: cancellable.claimId,
      outcome: 'SIMULATED',
      providerReference: 'sim_' + 'c'.repeat(32),
    }),
    expects('NOTIFICATION_PERMISSION_WITHDRAWN'),
  );
  assert.equal(
    (
      await notifications.invalidate(ctx(admin), {
        reference: cancellable.reference,
        version: 1,
        claimId: cancellable.claimId,
        outcome: 'SUPPRESSED',
      })
    ).status,
    'SUPPRESSED',
  );
  const suppressedClaim = await Notification.findOne({
    reference: cancellable.reference,
  });
  assert.equal(
    (await NotificationAttempt.findOne({ notificationId: suppressedClaim._id }))
      .status,
    'SUPPRESSED',
  );

  // Replacement changes the source identity even when the recipient is unchanged.
  const stale = fresh[1];
  await booking.decide(ctx(admin), id(additional), 'reschedule', {
    confirmed: true,
    version: 1,
    doctorId: id(doctor),
    scheduled: { date: day, startMinute: 900 },
    reason: 'SCHEDULE_CHANGE',
  });
  assert.deepEqual(await notifications.recheck(ctx(admin), stale.reference), {
    eligible: false,
    reason: 'SOURCE_OBSOLETE',
  });
  assert.equal(
    (
      await notifications.invalidate(ctx(admin), {
        reference: stale.reference,
        version: 0,
        outcome: 'CANCELLED',
      })
    ).status,
    'CANCELLED',
  );
  await allow(patient, owner, 'APPOINTMENT_RESCHEDULED');
  const replacement = await notifications.create(
    ctx(admin),
    await command(additional, owner, 'APPOINTMENT_RESCHEDULED'),
  );
  assert.notEqual(replacement.reference, stale.reference);
  const failed = await notifications.fixtures.claim(ctx(admin), {
    reference: replacement.reference,
    version: 0,
  });
  const failedReceipt = await notifications.fixtures.finish(ctx(admin), {
    reference: replacement.reference,
    version: 1,
    claimId: failed.claimId,
    outcome: 'FAILED',
    failureCode: 'OUTCOME_UNKNOWN',
  });
  assert.equal(failedReceipt.status, 'FAILED');

  const counter = db.collection('catalog_counters');
  const currentSequence = async () =>
    (await counter.findOne({ _id: 'MH-N' })).sequence;
  const previousNumber = await currentSequence();
  AuditLog.create = async function (events, ...opts) {
    if (events[0]?.eventType === 'NOTIFICATION_CREATED')
      throw new Error('Injected create audit failure');
    return originalAudit.call(this, events, ...opts);
  };
  try {
    await assert.rejects(
      notifications.create(ctx(admin), rollbackInput),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert.equal(
      await Notification.countDocuments({ appointmentId: rollback._id }),
      0,
    );
    assert.equal(await currentSequence(), previousNumber);
  } finally {
    AuditLog.create = originalAudit;
  }
  assert.equal(
    (await notifications.create(ctx(admin), rollbackInput)).replayed,
    false,
  );
  assert.equal(
    (await notifications.create(ctx(deputy), rollbackInput)).replayed,
    true,
  );

  const nativeCommit = mongoose.mongo.ClientSession.prototype.commitTransaction;
  let commitFailed = false;
  mongoose.mongo.ClientSession.prototype.commitTransaction = async function (
    ...args
  ) {
    if (!commitFailed) {
      commitFailed = true;
      throw new Error('Injected pre-commit failure');
    }
    return nativeCommit.apply(this, args);
  };
  try {
    await assert.rejects(
      notifications.create(ctx(admin), commitInput),
      expects('NOTIFICATION_UNAVAILABLE'),
    );
    assert(commitFailed);
    assert.equal(
      await Notification.countDocuments({ appointmentId: commitFailure._id }),
      0,
    );
  } finally {
    mongoose.mongo.ClientSession.prototype.commitTransaction = nativeCommit;
  }
  assert.equal(
    (await notifications.create(ctx(admin), commitInput)).replayed,
    false,
  );
  assert.equal(
    await Notification.countDocuments({ appointmentId: commitFailure._id }),
    1,
  );
  assert.equal(await ClinicalRecord.countDocuments(), 0);
  assert.equal(await CareGrant.countDocuments(), 0);
  const preserved = await Appointment.findById(confirmed._id).lean();
  for (const field of [
    'status',
    'scheduled',
    'appointmentId',
    'requested',
    'patientId',
    '__v',
  ])
    assert.deepEqual(preserved[field], confirmed[field]);
  let fixtures = 0;
  await exerciseNotificationDelivery({
    env,
    db,
    clock,
    advance: (elapsed) => {
      now += elapsed;
    },
    ctx,
    admin,
    deputy,
    clinician,
    owner,
    patient,
    person,
    profile,
    guardianAuthority,
    allow,
    seed,
    booking,
    id,
    make: (recipient, target) => {
      fixtures++;
      const fixtureDay = new Date(
        Date.UTC(2030, 4, 2 + Math.floor(fixtures / 10)),
      )
        .toISOString()
        .slice(0, 10);
      return seed(
        recipient,
        target,
        480 + (fixtures % 10) * 45,
        'approve',
        fixtureDay,
      );
    },
    create: async (appointment, recipient, language) =>
      notifications.create(ctx(admin), {
        ...(await command(appointment, recipient)),
        language,
      }),
  });
  assert.equal(calls, 0);
  process.stdout.write(
    'Notification models, current recipient authority, idempotency, concurrency, rollback, readiness, and zero outbound HTTP passed.\n',
  );
} finally {
  try {
    if (verified) await mongoose.connection.dropDatabase();
  } finally {
    await mongoose.disconnect();
    [globalThis.fetch, http.request, https.request] = transport;
  }
}
