import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { permits } from '../src/auth/guardian/permissions.js';
import {
  appointmentReadiness,
  installSyntheticAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { Appointment } from '../src/appointments/models.js';
import { appointmentServices } from '../src/appointments/service.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import { setOperationalStatus } from '../src/catalog/service.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { weekdays } from '../src/scheduling/rules.js';
import { createException, createSchedule } from '../src/scheduling/service.js';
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
  NODE_ENV: 'test',
  STAFF_MFA_ENABLED: 'true',
  GUARDIAN_REVIEW_ENABLED: 'true',
};
const day = '2030-05-01';
let now = Date.parse('2030-04-25T00:00:00Z');
const clock = () => now;
const booking = appointmentServices(env, { clock });
const str = (row) => String(row._id);
const expects = (code) => ({
  code,
  message: 'Appointment operation unavailable.',
});
const confirm = { confirmed: true, version: 0 };
const id = () => new mongoose.Types.ObjectId();
const differentAdmin = async () => as(await user('ADMIN'));
const as = (row, mfaVerified = true) => ({
  clock,
  requestId: randomUUID(),
  principal: {
    role: row.role,
    userId: str(row),
    accountStatus: 'ACTIVE',
    mfaVerified,
    securityVersion: row.securityVersion,
  },
});
let contacts = 0;
const user = (role) =>
  User.create({
    role,
    status: 'ACTIVE',
    firstName: 'Synthetic',
    lastName: role,
    passwordHash: '$argon2id$v=19$fixture',
    ...(role === 'PATIENT'
      ? {
          mobileNumber: '+6398550' + String(++contacts).padStart(5, '0'),
          mobileVerifiedAt: new Date(),
        }
      : { mfaEnabled: true }),
  });
const patient = (account, birth = '1999-01-01') =>
  PatientProfile.create({
    accountId: account?._id,
    firstName: 'Test',
    lastName: 'Patient',
    dateOfBirth: birth,
  });
const outcome = (row, eventType) =>
  AuditLog.countDocuments({
    targetReference: row.id,
    resourceType: 'APPOINTMENT',
    eventType,
    outcome: 'SUCCESS',
  });

await mongoose.connect(`mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  serverSelectionTimeoutMS: 4000,
});
try {
  const { db } = mongoose.connection;
  assert(syntheticAppointmentDatabase(db));
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  const adminAccount = await user('ADMIN');
  const admin = as(adminAccount);
  const admin2 = await differentAdmin();
  const adult = await user('PATIENT');
  const other = await user('PATIENT');
  const guardian = await user('PATIENT');
  const owner = as(adult, false);
  const outsider = as(other, false);
  const guardianActor = as(guardian, false);
  const profile = await patient(adult);
  const otherProfile = await patient(other);
  const dependent = await patient(undefined, '2018-03-31');
  owner.patientId = str(profile);
  outsider.patientId = str(otherProfile);
  guardianActor.patientId = str(dependent);
  const relation = await GuardianRelationship.create({
    guardianAccountId: guardian._id,
    dependentPatientProfileId: dependent._id,
    relationshipType: 'mother',
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: ['REQUEST_APPOINTMENT', 'VIEW_APPOINTMENTS'],
    expiresAt: new Date('2034-01-01T00:00:00Z'),
  });
  const specialty = await Specialty.create({
    code: 'TEST',
    name: 'Test specialty',
    status: 'ACTIVE',
  });
  const category = await ServiceCategory.create({
    code: 'TEST',
    name: 'Test category',
    status: 'ACTIVE',
  });
  const service = await HealthcareService.create({
    serviceId: 'MH-S-000001',
    categoryId: category._id,
    name: 'Original service',
    description: 'Synthetic service',
    durationMinutes: 30,
    status: 'ACTIVE',
    published: true,
    directoryRef: randomUUID(),
    publishedCategoryVersion: 0,
  });
  async function doctor(sequence, published = true) {
    const account = await user('DOCTOR');
    const row = await DoctorProfile.create({
      accountId: account._id,
      doctorId: 'MH-D-00000' + sequence,
      displayName: 'Test Doctor',
      professionalTitle: 'Test physician',
      primarySpecialtyId: specialty._id,
      licenseNumber: 'TEST-' + sequence,
      verificationStatus: 'VERIFIED',
      operationalStatus: 'ACTIVE',
      published,
      directoryRef: randomUUID(),
      publicationSpecialtyVersions: [
        { specialtyId: specialty._id, version: 0 },
      ],
    });
    await DoctorService.create({
      doctorId: row._id,
      serviceId: service._id,
      assignedBy: adminAccount._id,
      status: 'ACTIVE',
    });
    await createSchedule(admin, str(row), {
      revision: 0,
      from: '2030-04-27',
      days: Object.fromEntries(
        weekdays.map((key) => [
          key,
          {
            work: [
              { start: 480, end: 720 },
              { start: 780, end: 1020 },
            ],
            breaks: [{ start: 600, end: 615 }],
          },
        ]),
      ),
    });
    return { id: str(row), actor: as(account) };
  }
  const first = await doctor(1);
  const second = await doctor(2, false);
  const input = (patientRow = profile, minute = 480, overrides = {}) => ({
    patientId: str(patientRow),
    serviceId: str(service),
    requested: { date: day, startMinute: minute },
    key: randomUUID(),
    reason: 'PRIVATE synthetic reason',
    ...overrides,
  });
  const approve = (
    row,
    doctor = first,
    startMinute = 480,
    ctx = admin,
    date = day,
  ) =>
    booking.decide(ctx, row.id, 'approve', {
      ...confirm,
      doctorId: doctor.id,
      scheduled: { date, startMinute },
      notes: 'RESTRICTED synthetic note',
    });
  const persisted = (row) => Appointment.findById(row.id).lean();
  const baseline = input();
  const indexesRequired = expects('APPOINTMENT_INDEXES_REQUIRED');

  assert.equal((await appointmentReadiness(db)).issues.length, 4);
  await assert.rejects(booking.submit(owner, baseline), indexesRequired);
  await Appointment.collection.createIndex({ appointmentId: 1 });
  assert.equal(
    (await appointmentReadiness(db)).issues.find(
      ({ index }) => index === 'appointmentId_1',
    ).issue,
    'CONFLICT',
  );
  await assert.rejects(booking.submit(owner, baseline), indexesRequired);
  assert.equal(await Appointment.countDocuments(), 0);
  assert.equal(
    await AuditLog.countDocuments({ resourceType: 'APPOINTMENT' }),
    0,
  );
  await Appointment.collection.dropIndex('appointmentId_1');
  await installSyntheticAppointmentIndexes(db);
  assert.deepEqual(await appointmentReadiness(db), { ready: true, issues: [] });

  await assert.rejects(
    appointmentServices({ ...env, STAFF_MFA_ENABLED: 'false' }).submit(
      owner,
      baseline,
    ),
    expects('APPOINTMENTS_UNAVAILABLE'),
  );
  await assert.rejects(
    booking.submit(admin, baseline),
    expects('APPOINTMENT_DENIED'),
  );
  await assert.rejects(
    booking.submit(owner, input(otherProfile)),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.submit(owner, input(profile, 480, { patientId: String(id()) })),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.submit(owner, input(profile, 480, { serviceId: String(id()) })),
    expects('APPOINTMENT_SERVICE_UNAVAILABLE'),
  );
  await assert.rejects(
    booking.submit(
      owner,
      input(profile, 480, { preferredDoctorId: second.id }),
    ),
    expects('APPOINTMENT_DOCTOR_UNAVAILABLE'),
  );
  await assert.rejects(
    booking.submit(
      owner,
      input(profile, 480, {
        requested: { date: '2030-04-22', startMinute: 480 },
      }),
    ),
    expects('APPOINTMENT_TIME_ELAPSED'),
  );

  const submitted = { ...baseline, preferredDoctorId: first.id };
  const secondService = await HealthcareService.create({
    serviceId: 'MH-S-000002',
    categoryId: category._id,
    name: 'Second service',
    description: 'Synthetic service',
    durationMinutes: 30,
    status: 'ACTIVE',
    published: true,
    directoryRef: randomUUID(),
    publishedCategoryVersion: 0,
  });
  await DoctorService.create({
    doctorId: first.id,
    serviceId: secondService._id,
    assignedBy: adminAccount._id,
    status: 'ACTIVE',
  });
  const [a, retry, different] = await Promise.all([
    booking.submit(owner, submitted),
    booking.submit(owner, submitted),
    booking.submit(
      outsider,
      input(otherProfile, 480, { serviceId: str(secondService) }),
    ),
  ]);
  assert.equal(a.id, retry.id);
  assert.deepEqual([a.appointmentId, different.appointmentId].sort(), [
    'MH-A-000001',
    'MH-A-000002',
  ]);
  assert.equal((await persisted(a)).doctorId, undefined);
  assert.equal(await outcome(a, 'APPOINTMENT_REQUESTED'), 1);
  await assert.rejects(
    booking.submit(owner, { ...submitted, reason: 'Different' }),
    expects('APPOINTMENT_IDEMPOTENCY_CONFLICT'),
  );
  await assert.rejects(
    booking.read(first.actor, a.id),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.read(outsider, a.id),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.read(as(adminAccount, false), a.id),
    expects('APPOINTMENT_DENIED'),
  );
  await assert.rejects(
    booking.decide(admin, a.id, 'approve', {
      ...confirm,
      scheduled: baseline.requested,
    }),
    expects('INVALID_APPOINTMENT_REQUEST'),
  );
  await assert.rejects(
    approve(a, { id: String(id()) }),
    expects('APPOINTMENT_DOCTOR_UNAVAILABLE'),
  );
  await assert.rejects(
    approve(a, first, 590),
    expects('APPOINTMENT_SCHEDULE_CONFLICT'),
  );
  await assert.rejects(
    approve(a, first, 700),
    expects('APPOINTMENT_SCHEDULE_CONFLICT'),
  );
  await assert.rejects(
    approve(a, first, 720),
    expects('APPOINTMENT_SCHEDULE_CONFLICT'),
  );
  await assert.rejects(
    approve(a, first, 480, admin, '2030-04-22'),
    expects('APPOINTMENT_TIME_ELAPSED'),
  );

  await HealthcareService.updateOne(
    { _id: service._id },
    { $set: { durationMinutes: 45 }, $inc: { __v: 1 } },
  );
  await assert.rejects(
    approve(a),
    expects('APPOINTMENT_SERVICE_DURATION_CHANGED'),
  );
  assert.equal((await persisted(a)).serviceSnapshot.duration, 30);
  await HealthcareService.updateOne(
    { _id: service._id },
    { $set: { durationMinutes: 30 }, $inc: { __v: 1 } },
  );
  const confirmed = await approve(a, second);
  assert.equal(confirmed.assignedDoctorId, second.id);
  assert.equal(confirmed.preferredDoctorId, first.id);
  assert.equal(confirmed.notes, 'RESTRICTED synthetic note');
  assert.equal(
    confirmed.scheduled.start.toISOString(),
    '2030-05-01T00:00:00.000Z',
  );
  assert.equal(await outcome(a, 'APPOINTMENT_CONFIRMED'), 1);
  assert.equal((await booking.read(owner, a.id)).notes, undefined);
  const doctorView = await booking.read(second.actor, a.id);
  assert.equal(doctorView.notes, undefined);
  assert.equal(doctorView.patientId, str(profile));
  assert.equal(doctorView.reason, baseline.reason);
  assert.equal(doctorView.requesterId, undefined);
  await assert.rejects(
    booking.read(first.actor, a.id),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  assert.equal((await booking.read(admin, a.id)).notes, confirmed.notes);
  assert.equal(await outcome(a, 'APPOINTMENT_ADMIN_READ'), 1);
  assert.equal(permits(admin.principal, 'patient:clinical'), false);
  assert.equal(await db.collection('patient_care_grants').countDocuments(), 0);
  await assert.rejects(approve(a), expects('APPOINTMENT_STALE'));

  const b = await booking.submit(outsider, input(otherProfile, 495));
  const crossService = await booking.submit(
    outsider,
    input(otherProfile, 495, { serviceId: str(secondService) }),
  );

  const c = await booking.submit(owner, input(profile, 495));
  await DoctorService.create({
    doctorId: second.id,
    serviceId: secondService._id,
    assignedBy: adminAccount._id,
    status: 'ACTIVE',
  });
  await assert.rejects(
    approve(crossService, second, 495),
    expects('DOCTOR_APPOINTMENT_CONFLICT'),
  );
  await assert.rejects(
    approve(b, second, 495),
    expects('DOCTOR_APPOINTMENT_CONFLICT'),
  );
  await assert.rejects(
    approve(c, first, 495),
    expects('PATIENT_APPOINTMENT_CONFLICT'),
  );
  const adjacent = await approve(c, second, 510);
  const original = await persisted(a);
  const replacement = {
    confirmed: true,
    version: confirmed.version,
    doctorId: second.id,
    scheduled: { date: day, startMinute: 520 },
    reason: 'STAFFING_CHANGE',
  };
  await assert.rejects(
    booking.decide(admin, a.id, 'reschedule', replacement),
    expects('DOCTOR_APPOINTMENT_CONFLICT'),
  );
  assert.deepEqual(await persisted(a), original);
  await assert.rejects(
    booking.decide(owner, a.id, 'cancel', { ...confirm, version: 1 }),
    expects('INVALID_APPOINTMENT_REQUEST'),
  );
  const cancelled = await booking.decide(owner, c.id, 'cancel', {
    confirmed: true,
    version: adjacent.version,
    reason: 'Synthetic cancellation',
  });
  assert.equal(cancelled.status, 'CANCELLED');
  const cancelledRow = await persisted(c);
  assert.equal(cancelledRow.decision.relationship, 'PATIENT');
  assert.equal(cancelledRow.decision.reason, 'Synthetic cancellation');
  const cancelAudit = await AuditLog.findOne({
    targetReference: c.id,
    eventType: 'APPOINTMENT_CANCELLED',
  });
  assert.equal(cancelAudit.appointmentChange.from, 'CONFIRMED');
  assert.equal(cancelAudit.appointmentChange.to, 'CANCELLED');
  assert.equal(cancelAudit.appointmentChange.version, cancelled.version);
  assert.equal(cancelAudit.appointmentChange.reason, 'OTHER');
  const rescheduled = await booking.decide(admin, a.id, 'reschedule', {
    ...replacement,
    scheduled: { date: day, startMinute: 530 },
  });
  assert.equal(rescheduled.appointmentId, a.appointmentId);
  assert.deepEqual(rescheduled.requested, a.requested);
  const moved = await AuditLog.findOne({
    targetReference: a.id,
    eventType: 'APPOINTMENT_RESCHEDULED',
  });
  assert.equal(
    +moved.appointmentChange.previous.start,
    +original.scheduled.start,
  );
  assert.equal(
    +moved.appointmentChange.current.start,
    +rescheduled.scheduled.start,
  );
  assert.equal(moved.appointmentChange.reason, replacement.reason);
  assert.equal((await approve(b, second, 495)).status, 'CONFIRMED');
  await assert.rejects(
    booking.decide(owner, c.id, 'cancel', {
      confirmed: true,
      version: cancelled.version,
      reason: 'Terminal',
    }),
    expects('INVALID_APPOINTMENT_TRANSITION'),
  );

  const wardInput = input(dependent);
  const ward = await booking.submit(guardianActor, wardInput);
  assert.deepEqual(await booking.submit(guardianActor, wardInput), ward);
  assert.equal(String((await persisted(ward)).guardianId), str(relation));
  await assert.rejects(
    booking.read({ ...guardianActor, patientId: str(otherProfile) }, ward.id),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  assert.equal((await booking.read(guardianActor, ward.id)).notes, undefined);
  await GuardianRelationship.updateOne(
    { _id: relation._id },
    { $set: { status: 'REVOKED', revokedAt: new Date(now) } },
  );
  await assert.rejects(
    booking.read(guardianActor, ward.id),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.submit(guardianActor, wardInput),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await GuardianRelationship.create({
    guardianAccountId: guardian._id,
    dependentPatientProfileId: dependent._id,
    relationshipType: 'mother',
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: ['VIEW_APPOINTMENTS'],
  });
  assert.equal(
    (await booking.read(guardianActor, ward.id)).status,
    'PENDING_APPROVAL',
  );
  await assert.rejects(
    approve(ward),
    expects('APPOINTMENT_REQUESTER_UNAVAILABLE'),
  );
  await assert.rejects(
    booking.decide(guardianActor, ward.id, 'cancel', {
      ...confirm,
      reason: 'No write scope',
    }),
    expects('APPOINTMENT_NOT_FOUND'),
  );
  await assert.rejects(
    booking.decide(admin, ward.id, 'reject', confirm),
    expects('INVALID_APPOINTMENT_REQUEST'),
  );
  assert.equal(
    (
      await booking.decide(admin, ward.id, 'reject', {
        ...confirm,
        reason: 'Authorization withdrawn',
      })
    ).status,
    'REJECTED',
  );

  async function race(patients, doctors, outcomes) {
    const requests = await Promise.all(
      patients.map(([actor, profileRow]) =>
        booking.submit(actor, input(profileRow, 800)),
      ),
    );
    assert.equal(new Set(requests.map((row) => row.appointmentId)).size, 2);
    const coordinated = [
      [DoctorProfile.collection, doctors.map(({ id }) => id)],
      [PatientProfile.collection, patients.map(([, row]) => str(row))],
    ];
    const fences = () =>
      Promise.all(
        coordinated.map(async ([collection, ids]) => {
          const rows = await collection
            .find(
              {
                _id: {
                  $in: [...new Set(ids)].map(
                    (value) => new mongoose.Types.ObjectId(value),
                  ),
                },
              },
              { projection: { appointmentFence: 1 } },
            )
            .toArray();
          return rows.reduce(
            (sum, row) => sum + (row.appointmentFence ?? 0),
            0,
          );
        }),
      );
    const priorFences = await fences();
    const attempt = await Promise.allSettled(
      requests.map((row, index) =>
        approve(row, doctors[index], 800, index === 0 ? admin : admin2),
      ),
    );
    assert.equal(
      attempt.filter(({ status }) => status === 'fulfilled').length,
      1,
    );
    assert.equal(
      attempt.find(({ status }) => status === 'rejected').reason.code,
      outcomes,
    );
    assert.deepEqual(
      await fences(),
      priorFences.map((value) => value + 1),
    );
    for (const row of requests) {
      const stored = await persisted(row);
      assert.equal(
        await outcome(row, 'APPOINTMENT_CONFIRMED'),
        Number(stored.status === 'CONFIRMED'),
      );
      if (stored.status === 'CONFIRMED')
        await booking.decide(admin, row.id, 'cancel', {
          confirmed: true,
          version: stored.__v,
          reason: 'Test release',
        });
    }
  }
  await race(
    [
      [owner, profile],
      [outsider, otherProfile],
    ],
    [first, first],
    'DOCTOR_APPOINTMENT_CONFLICT',
  );
  await race(
    [
      [owner, profile],
      [owner, profile],
    ],
    [first, second],
    'PATIENT_APPOINTMENT_CONFLICT',
  );

  const draft = await booking.submit(owner, input(profile, 870));
  const oldCreate = AuditLog.create;
  AuditLog.create = async function (events, ...options) {
    if (events[0].eventType === 'APPOINTMENT_CONFIRMED')
      throw new Error('Internal failure marker');
    return oldCreate.call(this, events, ...options);
  };
  try {
    await assert.rejects(
      approve(draft, first, 870),
      expects('APPOINTMENTS_UNAVAILABLE'),
    );
  } finally {
    AuditLog.create = oldCreate;
  }
  assert.equal((await persisted(draft)).status, 'PENDING_APPROVAL');
  assert.equal(await outcome(draft, 'APPOINTMENT_CONFIRMED'), 0);
  assert.equal((await approve(draft, first, 870)).status, 'CONFIRMED');

  async function changeDuringConfirmation(
    event,
    confirmFirst,
    change,
    expectedCode,
  ) {
    let reached;
    let release;
    const entered = new Promise((resolve) => {
      reached = resolve;
    });
    const continueTransaction = new Promise((resolve) => {
      release = resolve;
    });
    AuditLog.create = async function (events, ...options) {
      if (events[0].eventType === event) {
        reached();
        await continueTransaction;
      }
      return oldCreate.call(this, events, ...options);
    };
    const row = await booking.submit(owner, input(profile, 910));
    const confirmFallback = () => approve(row, first, 910, admin2);
    const collection = DoctorProfile.collection;
    const originalWrite = collection.findOneAndUpdate;
    let observeSecondWrite;
    const attemptedWrite = new Promise((resolve) => {
      observeSecondWrite = resolve;
    });
    let timeout;
    try {
      const firstOperation = (confirmFirst ? confirmFallback : change)();
      const deadline = new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Transaction coordination timeout')),
          5000,
        );
      });
      await Promise.race([
        entered,
        firstOperation.then(() => {
          throw new Error('First operation skipped its audit insert');
        }),
        deadline,
      ]);
      collection.findOneAndUpdate = function (query, update, ...options) {
        if (
          String(query._id) === first.id &&
          (confirmFirst
            ? update.$inc?.scheduleRevision
            : update.$inc?.appointmentFence)
        )
          observeSecondWrite();
        return originalWrite.call(this, query, update, ...options);
      };
      const secondOperation = (confirmFirst ? change : confirmFallback)();
      const secondOutcome = confirmFirst
        ? secondOperation
        : assert.rejects(secondOperation, expects(expectedCode));
      await Promise.race([
        attemptedWrite,
        secondOutcome.then(() => {
          throw new Error('Second operation skipped its coordination write');
        }),
        deadline,
      ]);
      release();
      await Promise.all([firstOperation, secondOutcome]);
    } finally {
      clearTimeout(timeout);
      release();
      collection.findOneAndUpdate = originalWrite;
      AuditLog.create = oldCreate;
    }
    assert.equal(
      (await persisted(row)).status,
      confirmFirst ? 'CONFIRMED' : 'PENDING_APPROVAL',
    );
    assert.equal(
      await outcome(row, 'APPOINTMENT_CONFIRMED'),
      Number(confirmFirst),
    );
    return row;
  }
  const exception = () =>
    createException(admin, first.id, {
      revision: 1,
      from: day,
      type: 'PARTIAL_DAY',
      interval: { start: 905, end: 945 },
      reason: 'LEAVE',
    });
  const needsAvailabilityReview = await changeDuringConfirmation(
    'APPOINTMENT_CONFIRMED',
    true,
    exception,
  );
  const reviewed = await booking.read(admin, needsAvailabilityReview.id);
  assert.equal(reviewed.reviewReason, 'AVAILABILITY_INVALID');
  assert.equal(
    (await booking.read(admin, draft.id)).reviewReason,
    'SOURCE_CHANGED',
  );
  const flag = await booking.decide(
    admin,
    needsAvailabilityReview.id,
    'review',
    { confirmed: true, version: reviewed.version },
  );
  assert.equal(
    await outcome(needsAvailabilityReview, 'APPOINTMENT_REVIEW_REQUIRED'),
    1,
  );
  assert.equal(flag.review.reason, 'AVAILABILITY_INVALID');
  const refreshed = await booking.decide(
    admin,
    needsAvailabilityReview.id,
    'reschedule',
    {
      confirmed: true,
      version: flag.version,
      doctorId: second.id,
      scheduled: { date: day, startMinute: 950 },
      reason: 'SCHEDULE_CHANGE',
    },
  );
  assert.equal(refreshed.reviewRequired, false);
  const ineligible = () => setOperationalStatus(admin, first.id, 'INACTIVE');
  await changeDuringConfirmation(
    'CATALOG_OPERATIONAL_STATUS_CHANGED',
    false,
    ineligible,
    'APPOINTMENT_DOCTOR_UNAVAILABLE',
  );
  await setOperationalStatus(admin, first.id, 'ACTIVE');
  assert.equal((await booking.read(admin, draft.id)).reviewRequired, true);
  assert.equal((await persisted(draft)).status, 'CONFIRMED');

  const before = +rescheduled.scheduled.start;
  await assert.rejects(
    booking.decide(second.actor, a.id, 'begin', {
      confirmed: true,
      version: rescheduled.version,
    }),
    expects('APPOINTMENT_OUTSIDE_INTERVAL'),
  );
  await assert.rejects(
    booking.decide(second.actor, b.id, 'noShow', {
      confirmed: true,
      version: 1,
      reason: 'Absent',
    }),
    expects('APPOINTMENT_OUTSIDE_INTERVAL'),
  );
  now = before;
  await assert.rejects(
    booking.decide(second.actor, a.id, 'complete', {
      confirmed: true,
      version: rescheduled.version,
    }),
    expects('INVALID_APPOINTMENT_TRANSITION'),
  );
  const started = await booking.decide(second.actor, a.id, 'begin', {
    confirmed: true,
    version: rescheduled.version,
  });
  assert.equal(started.status, 'IN_PROGRESS');
  const completed = await booking.decide(second.actor, a.id, 'complete', {
    confirmed: true,
    version: started.version,
  });
  assert.equal(completed.status, 'COMPLETED');
  assert.equal((await persisted(b)).status, 'CONFIRMED');
  assert.equal(
    (
      await booking.decide(second.actor, b.id, 'noShow', {
        confirmed: true,
        version: 1,
        reason: 'Absent',
      })
    ).status,
    'NO_SHOW',
  );
  await HealthcareService.updateOne(
    { _id: service._id },
    { $set: { name: 'Changed service', status: 'INACTIVE' }, $inc: { __v: 1 } },
  );
  const history = await booking.read(admin, a.id);
  assert.equal(history.service.name, 'Original service');
  assert.equal(history.service.duration, 30);
  assert.equal(history.serviceId, str(service));
  assert.equal(history.requesterId, str(adult));
  assert.equal(history.preferredDoctorId, first.id);
  const allAudit = await AuditLog.find({ resourceType: 'APPOINTMENT' }).lean();
  assert.doesNotMatch(
    JSON.stringify(allAudit),
    /PRIVATE synthetic reason|RESTRICTED synthetic note|Synthetic cancellation|Internal failure marker/,
  );
  assert.deepEqual(await appointmentReadiness(db), { ready: true, issues: [] });
  process.stdout.write(
    'Appointment lifecycle, access, index gating, revision drift, and transaction races passed.\n',
  );
} finally {
  if (
    mongoose.connection.db &&
    syntheticAppointmentDatabase(mongoose.connection.db)
  )
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
