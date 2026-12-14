import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import http from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLoginRoutes } from '../src/auth/login.js';
import { hashPassword } from '../src/auth/password.js';
import {
  createMongoSessionStore,
  establishSession,
  sessionMiddleware,
} from '../src/auth/session.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import {
  installSyntheticAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { inspectAvailabilityIndexes } from '../src/appointments/availability/indexes.js';
import { appointmentAvailability } from '../src/appointments/availability/service.js';
import { Appointment } from '../src/appointments/models.js';
import { appointmentServices } from '../src/appointments/service.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { ScheduleException, WeeklySchedule } from '../src/scheduling/models.js';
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
const uri = `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest&directConnection=true`;
const dbName = 'manito_appointment_test_' + randomUUID().replaceAll('-', '');
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: uri,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  LOGIN_ENABLED: 'true',
  STAFF_MFA_ENABLED: 'true',
  REGISTRATION_ENABLED: 'true',
  GUARDIAN_REVIEW_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  STAFF_MFA_ENCRYPTION_KEY: key(),
  STAFF_RECOVERY_KEY: key(),
  STAFF_INVITATION_KEY: key(),
  AUTH_ACCOUNT_RATE_LIMIT: '200',
  AUTH_IP_RATE_LIMIT: '500',
});
const date = '2032-05-04';
let now = Date.parse('2032-04-25T00:00:00Z');
const clock = () => now;
const booking = appointmentServices({ ...env, NODE_ENV: 'test' }, { clock });
const availability = appointmentAvailability(env, { clock });
const raw = (row) => String(row._id);
const pin = (row) => ({
  clock,
  requestId: randomUUID(),
  principal: {
    userId: raw(row),
    role: row.role,
    accountStatus: 'ACTIVE',
    securityVersion: 0,
    mfaVerified: row.role !== 'PATIENT',
  },
});
const secretText = 'fixture-only-restricted';
const password = 'Synthetic appointment availability fixture only';
const path = '/api/auth/patient/appointments/availability/';
const stages = { fromDate: '2032-05-01', toDate: '2032-05-31' };

await mongoose.connect(uri, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 4000,
  monitorCommands: true,
});
try {
  const { db } = mongoose.connection;
  assert(syntheticAppointmentDatabase(db));
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  const passwordHash = await hashPassword(password);
  let phone = 0;
  const user = (role) =>
    User.create({
      role,
      status: 'ACTIVE',
      firstName: 'Synthetic',
      lastName: role,
      passwordHash,
      activatedAt: new Date(now),
      ...(role === 'PATIENT'
        ? {
            mobileNumber: '+63984321' + String(++phone).padStart(4, '0'),
            mobileVerifiedAt: new Date(now),
            mobileVerificationProvider: 'simulation',
          }
        : { mfaEnabled: true, staffSetupProvenance: 'simulation' }),
    });
  const patient = (account, birth = '1998-01-01') =>
    PatientProfile.create({
      accountId: account?._id,
      firstName: 'Fixture',
      lastName: secretText,
      dateOfBirth: birth,
    });
  const [owner, other, guardian, staff] = await Promise.all(
    ['PATIENT', 'PATIENT', 'PATIENT', 'ADMIN'].map(user),
  );
  const [profile, otherProfile, child, unapproved] = await Promise.all([
    patient(owner),
    patient(other),
    patient(undefined, '2020-02-29'),
    patient(undefined, '2021-01-01'),
  ]);
  const relation = await GuardianRelationship.create({
    guardianAccountId: guardian._id,
    dependentPatientProfileId: child._id,
    relationshipType: 'mother',
    reviewMode: 'simulation',
    status: 'APPROVED',
    approvedScopes: ['REQUEST_APPOINTMENT'],
    expiresAt: new Date('2034-01-01Z'),
  });
  const admin = pin(staff);
  const specialty = await Specialty.create({
    code: 'SYNTH',
    name: 'Fixture specialty',
    status: 'ACTIVE',
  });
  const category = await ServiceCategory.create({
    code: 'SYNTH',
    name: 'Fixture category',
    status: 'ACTIVE',
  });
  async function service(number, durationMinutes, published = true) {
    return HealthcareService.create({
      serviceId: 'MH-S-' + String(number).padStart(6, '0'),
      name: 'Fixture service',
      description: 'Fixture',
      categoryId: category._id,
      durationMinutes,
      status: 'ACTIVE',
      published,
      directoryRef: randomUUID(),
      publishedCategoryVersion: 0,
    });
  }
  const [standard, secondService, hiddenService, emptyService] =
    await Promise.all([
      service(1, 35),
      service(2, 20),
      service(3, 35, false),
      service(4, 45),
    ]);
  const work = (first = 490, last = 1020) => ({
    work: [
      { start: first, end: 720 },
      { start: 780, end: last },
    ],
    breaks: [{ start: 600, end: 615 }],
  });
  const week = (hours) =>
    Object.fromEntries(weekdays.map((day) => [day, hours]));
  const assign = (doctor, selected = standard) =>
    DoctorService.create({
      doctorId: doctor._id,
      serviceId: selected._id,
      assignedBy: staff._id,
      status: 'ACTIVE',
    });
  async function doctor(number, published = true, schedule = true) {
    const account = await user('DOCTOR');
    const row = await DoctorProfile.create({
      accountId: account._id,
      doctorId: 'MH-D-' + String(number).padStart(6, '0'),
      displayName: 'Fixture Doctor',
      primarySpecialtyId: specialty._id,
      professionalTitle: 'Fixture clinician',
      licenseNumber: secretText,
      verificationStatus: 'VERIFIED',
      operationalStatus: 'ACTIVE',
      published,
      directoryRef: randomUUID(),
      publicationSpecialtyVersions: [
        { specialtyId: specialty._id, version: 0 },
      ],
    });
    await assign(row);
    if (schedule)
      await createSchedule(admin, raw(row), {
        revision: 0,
        from: '2032-04-27',
        days: week(work()),
      });
    return { account, row };
  }
  const [first, second, hidden, noSchedule] = await Promise.all([
    doctor(1),
    doctor(2),
    doctor(3, false),
    doctor(4, true, false),
  ]);
  await assign(first.row, secondService);
  await assign(second.row, secondService);
  await assign(hidden.row, emptyService);
  const makeApp = async (config = env) => {
    const sessions = sessionMiddleware(
      config,
      createMongoSessionStore(mongoose.connection, config),
    );
    const app = express();
    app.post('/fixture-staff', sessions, async (req, res) => {
      const account = req.get('Fixture-Doctor') ? first.account : staff;
      await establishSession(req, account, env, {
        clock,
        mfaVerifiedAt: clock(),
      });
      res.sendStatus(204);
    });
    app.use(
      createApp({
        auth: {
          sessions,
          origin: config.CLIENT_URL,
          login: await createLoginRoutes({ env: config, clock }),
        },
      }),
    );
    return app;
  };
  const app = await makeApp();
  const csrf = async (agent) =>
    (await agent.get('/api/auth/csrf').expect(200)).body.data.csrfToken;
  const signIn = async (account, target = app) => {
    const agent = http.agent(target);
    const token = await csrf(agent);
    await agent
      .post('/api/auth/login')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', token)
      .send({ identifier: account.mobileNumber, password })
      .expect(200);
    return agent;
  };
  const ownerAgent = await signIn(owner);
  const otherAgent = await signIn(other);
  const guardianAgent = await signIn(guardian);
  const adminAgent = http.agent(app);
  await adminAgent.post('/fixture-staff').expect(204);
  const doctorAgent = http.agent(app);
  await doctorAgent
    .post('/fixture-staff')
    .set('Fixture-Doctor', 'yes')
    .expect(204);
  const query = {
    patientProfileId: raw(profile),
    serviceRef: standard.directoryRef,
    date,
  };
  const preferred = (doctor, data = query) => ({
    ...data,
    preferredDoctorRef: doctor.row.directoryRef,
  });
  const dates = ({
    patientProfileId,
    serviceRef,
    preferredDoctorRef,
  } = query) => ({
    patientProfileId,
    serviceRef,
    ...(preferredDoctorRef && { preferredDoctorRef }),
    ...stages,
  });
  const request = (agent = ownerAgent, input = query, mode = 'daily') =>
    agent.get(path + mode).query(input);
  const result = async (agent, input, mode) => {
    const response = await request(agent, input, mode).expect(200);
    assert.equal(response.headers['cache-control'], 'no-store');
    return response.body.data;
  };
  const rejected = async (status, code, agent, input, mode) => {
    const response = await request(agent, input, mode).expect(status);
    assert.equal(response.body.error.code, code);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert(!response.text.includes(secretText));
    return response;
  };
  const times = (data) => data.slots.map(({ localStart }) => localStart);
  await request(http(app)).expect(401);
  await request(http(app)).set('Cookie', 'manito.sid=invalid').expect(401);
  await rejected(403, 'APPOINTMENT_DENIED', adminAgent);
  await rejected(403, 'APPOINTMENT_DENIED', doctorAgent);
  await rejected(503, 'AVAILABILITY_INDEXES_REQUIRED');
  assert.equal(await Appointment.countDocuments(), 0);
  await Appointment.collection.createIndex({
    doctorId: 1,
    'scheduled.start': 1,
    'scheduled.end': 1,
  });
  await rejected(503, 'AVAILABILITY_INDEXES_REQUIRED');
  assert.equal(
    await AuditLog.countDocuments({ resourceType: 'APPOINTMENT' }),
    0,
  );
  await Appointment.collection.dropIndex(
    'doctorId_1_scheduled.start_1_scheduled.end_1',
  );
  await installSyntheticAppointmentIndexes(db);
  const plans = await inspectAvailabilityIndexes(db, 2000);
  assert(
    plans.every(({ existing, planned }) =>
      planned.every((entry) =>
        existing.some(({ name }) => name === entry.name),
      ),
    ),
  );
  const initial = await result();
  assert(initial.slots.length > 10);
  assert.deepEqual(
    times(await result(ownerAgent, preferred(first))),
    times(initial),
  );
  assert.deepEqual(
    times(await result(ownerAgent, preferred(second))),
    times(initial),
  );
  assert.equal(initial.slots[0].localStart, '08:15');
  assert.equal(initial.slots[0].start, '2032-05-04T00:15:00.000Z');
  assert.equal(initial.slots[0].localEnd, '08:50');
  assert(!times(initial).includes('09:45'));
  assert(!times(initial).includes('12:00'));
  assert.equal(new Set(times(initial)).size, initial.slots.length);
  assert.deepEqual(
    Object.keys(initial).sort(),
    [
      'date',
      'durationMinutes',
      'evaluatedAt',
      'outcome',
      'requiresApproval',
      'reservesCapacity',
      'selectionMode',
      'slotIntervalMinutes',
      'slots',
      'timezone',
    ].sort(),
  );
  assert.deepEqual(
    Object.keys(initial.slots[0]).sort(),
    ['date', 'start', 'end', 'localStart', 'localEnd'].sort(),
  );
  assert.doesNotMatch(
    JSON.stringify(initial),
    new RegExp(
      [
        raw(profile),
        raw(otherProfile),
        raw(first.row),
        raw(hidden.row),
        secretText,
      ].join('|'),
    ),
  );
  assert.equal(await Appointment.countDocuments(), 0);

  await rejected(404, 'APPOINTMENT_NOT_FOUND', ownerAgent, {
    ...query,
    patientProfileId: raw(otherProfile),
  });
  await rejected(
    404,
    'AVAILABILITY_DOCTOR_UNAVAILABLE',
    ownerAgent,
    preferred(hidden),
  );
  const unknownDoctor = await rejected(
    404,
    'AVAILABILITY_DOCTOR_UNAVAILABLE',
    ownerAgent,
    { ...query, preferredDoctorRef: randomUUID() },
  );
  const unpublishedDoctor = await rejected(
    404,
    'AVAILABILITY_DOCTOR_UNAVAILABLE',
    ownerAgent,
    preferred(hidden),
  );
  assert.equal(
    unknownDoctor.body.error.message,
    unpublishedDoctor.body.error.message,
  );
  const unknownService = await rejected(
    404,
    'AVAILABILITY_SERVICE_UNAVAILABLE',
    ownerAgent,
    { ...query, serviceRef: randomUUID() },
  );
  const unpublishedService = await rejected(
    404,
    'AVAILABILITY_SERVICE_UNAVAILABLE',
    ownerAgent,
    { ...query, serviceRef: hiddenService.directoryRef },
  );
  assert.equal(
    unknownService.body.error.message,
    unpublishedService.body.error.message,
  );
  assert.equal(
    (
      await result(ownerAgent, {
        ...query,
        serviceRef: emptyService.directoryRef,
      })
    ).outcome,
    'NO_ELIGIBLE_DOCTOR',
  );
  assert.equal(
    (await result(ownerAgent, preferred(noSchedule))).outcome,
    'NO_USABLE_AVAILABILITY',
  );
  await rejected(400, 'INVALID_REQUEST', ownerAgent, {
    ...query,
    date: '2031-02-29',
  });
  await rejected(400, 'INVALID_REQUEST', ownerAgent, {
    ...query,
    position: 'staff',
  });
  await rejected(400, 'INVALID_REQUEST', ownerAgent, {
    ...query,
    preferredDoctorRef: raw(first.row),
  });
  await rejected(
    422,
    'AVAILABILITY_QUERY_LIMIT',
    ownerAgent,
    { ...dates(), toDate: '2032-06-01' },
    'dates',
  );
  await rejected(
    400,
    'INVALID_AVAILABILITY_RANGE',
    ownerAgent,
    { ...dates(), toDate: '2032-04-28' },
    'dates',
  );
  assert.equal(
    (await result(ownerAgent, { ...query, date: '2032-04-24' })).outcome,
    'ELAPSED_DATE',
  );
  assert(
    (
      await result(
        ownerAgent,
        { ...dates(), fromDate: '2033-05-01', toDate: '2033-05-02' },
        'dates',
      )
    ).availableDates.length,
  );
  const practiceCsrf = await csrf(ownerAgent);
  await ownerAgent
    .post(path + 'daily')
    .set('Origin', env.CLIENT_URL)
    .set('X-CSRF-Token', practiceCsrf)
    .send(query)
    .expect(404);

  const childQuery = { ...query, patientProfileId: raw(child) };
  await result(guardianAgent, childQuery);
  await rejected(404, 'APPOINTMENT_NOT_FOUND', guardianAgent, {
    ...childQuery,
    patientProfileId: raw(unapproved),
  });
  await GuardianRelationship.updateOne(
    { _id: relation._id },
    { $set: { approvedScopes: ['VIEW_APPOINTMENTS'] } },
  );
  await rejected(404, 'APPOINTMENT_NOT_FOUND', guardianAgent, childQuery);
  await GuardianRelationship.updateOne(
    { _id: relation._id },
    { $set: { approvedScopes: ['REQUEST_APPOINTMENT'] } },
  );
  const oldFind = GuardianRelationship.collection.findOne;
  GuardianRelationship.collection.findOne = async function (filter, options) {
    if (!options?.session && raw(relation) === String(filter._id))
      await GuardianRelationship.updateOne(
        { _id: relation._id },
        { $set: { status: 'REVOKED', revokedAt: new Date(now) } },
      );
    return oldFind.call(this, filter, options);
  };
  try {
    await rejected(404, 'APPOINTMENT_NOT_FOUND', guardianAgent, childQuery);
  } finally {
    GuardianRelationship.collection.findOne = oldFind;
  }
  await rejected(404, 'APPOINTMENT_NOT_FOUND', guardianAgent, childQuery);
  assert(
    await AuditLog.exists({
      eventType: 'AUTHORIZATION_DENIED',
      actorAccountId: guardian._id,
    }),
  );
  await User.updateOne(
    { _id: guardian._id },
    { $set: { status: 'SUSPENDED' } },
  );
  await request(guardianAgent, childQuery).expect(401);

  for (const changes of [
    { status: 'INACTIVE' },
    { archivedAt: new Date(now) },
  ]) {
    await HealthcareService.updateOne({ _id: standard._id }, { $set: changes });
    await rejected(404, 'AVAILABILITY_SERVICE_UNAVAILABLE');
    await HealthcareService.updateOne(
      { _id: standard._id },
      { $set: { status: 'ACTIVE' }, $unset: { archivedAt: 1 } },
    );
  }
  await ServiceCategory.updateOne(
    { _id: category._id },
    { $set: { status: 'INACTIVE' } },
  );
  await rejected(404, 'AVAILABILITY_SERVICE_UNAVAILABLE');
  await ServiceCategory.updateOne(
    { _id: category._id },
    { $set: { status: 'ACTIVE' } },
  );
  for (const changes of [
    { operationalStatus: 'INACTIVE' },
    { archivedAt: new Date(now) },
    { verificationStatus: 'UNVERIFIED' },
    { professionalTitle: '' },
    { published: false },
  ]) {
    await DoctorProfile.updateOne({ _id: first.row._id }, { $set: changes });
    await rejected(
      404,
      'AVAILABILITY_DOCTOR_UNAVAILABLE',
      ownerAgent,
      preferred(first),
    );
    await DoctorProfile.updateOne(
      { _id: first.row._id },
      {
        $set: {
          operationalStatus: 'ACTIVE',
          verificationStatus: 'VERIFIED',
          professionalTitle: 'Fixture clinician',
          published: true,
        },
        $unset: { archivedAt: 1 },
      },
    );
  }
  await User.updateOne(
    { _id: first.account._id },
    { $set: { status: 'SUSPENDED' } },
  );
  await rejected(
    404,
    'AVAILABILITY_DOCTOR_UNAVAILABLE',
    ownerAgent,
    preferred(first),
  );
  assert((await result()).slots.length);
  await User.updateOne(
    { _id: first.account._id },
    { $set: { status: 'ACTIVE' } },
  );
  await DoctorService.updateOne(
    { doctorId: first.row._id, serviceId: standard._id },
    { $set: { status: 'INACTIVE' } },
  );
  await rejected(
    404,
    'AVAILABILITY_DOCTOR_UNAVAILABLE',
    ownerAgent,
    preferred(first),
  );
  await DoctorService.updateOne(
    { doctorId: first.row._id, serviceId: standard._id },
    { $set: { status: 'ACTIVE' } },
  );
  await DoctorProfile.updateOne(
    { _id: first.row._id },
    { $set: { scheduleReviewRequired: true } },
  );
  assert.equal(
    (await result(ownerAgent, preferred(first))).outcome,
    'NO_USABLE_AVAILABILITY',
  );
  await DoctorProfile.updateOne(
    { _id: first.row._id },
    { $unset: { scheduleReviewRequired: 1 } },
  );

  const submit = (
    account,
    candidate,
    selected = standard,
    scheduledDay = date,
  ) =>
    booking.submit(pin(account), {
      patientId: raw(candidate),
      serviceId: raw(selected),
      key: randomUUID(),
      reason: secretText,
      requested: { date: scheduledDay, startMinute: 495 },
    });
  const approve = (pending, doctor, startMinute, scheduledDay = date) =>
    booking.decide(admin, pending.id, 'approve', {
      confirmed: true,
      version: 0,
      doctorId: raw(doctor.row),
      scheduled: { date: scheduledDay, startMinute },
      notes: secretText,
    });
  const pending = await submit(other, otherProfile);
  const stale = await submit(owner, profile);
  assert(times(await result(ownerAgent, preferred(first))).includes('08:15'));
  const inProgress = await approve(pending, first, 495);
  await assert.rejects(approve(stale, first, 495), {
    code: 'DOCTOR_APPOINTMENT_CONFLICT',
  });
  assert(!times(await result(ownerAgent, preferred(first))).includes('08:15'));
  assert(times(await result()).includes('08:15'));
  assert(times(await result(ownerAgent, preferred(first))).includes('09:00'));
  assert(
    !times(
      await result(otherAgent, {
        ...preferred(second),
        patientProfileId: raw(otherProfile),
      }),
    ).includes('08:15'),
  );
  assert(
    !times(
      await result(otherAgent, {
        ...preferred(second),
        patientProfileId: raw(otherProfile),
        serviceRef: secondService.directoryRef,
      }),
    ).includes('08:15'),
  );

  // Confirm a replacement without changing the original service duration.
  const nextDay = '2032-05-05';
  const active = await approve(
    await submit(owner, profile, standard, nextDay),
    first,
    495,
    nextDay,
  );
  const movable = await approve(
    await submit(other, otherProfile, standard, nextDay),
    second,
    555,
    nextDay,
  );
  const moved = await booking.decide(admin, movable.id, 'reschedule', {
    confirmed: true,
    version: movable.version,
    doctorId: raw(second.row),
    scheduled: { date: nextDay, startMinute: 630 },
    reason: 'PATIENT_REQUEST',
  });
  assert(
    times(
      await result(ownerAgent, { ...preferred(second), date: nextDay }),
    ).includes('09:15'),
  );
  assert(
    !times(
      await result(ownerAgent, { ...preferred(second), date: nextDay }),
    ).includes('10:30'),
  );
  await booking.decide(admin, moved.id, 'cancel', {
    confirmed: true,
    version: moved.version,
    reason: 'Fixture cancellation',
  });
  assert(
    times(
      await result(ownerAgent, { ...preferred(second), date: nextDay }),
    ).includes('10:30'),
  );
  const overlapPatient = await submit(owner, profile, secondService, nextDay);
  await assert.rejects(approve(overlapPatient, second, 505, nextDay), {
    code: 'PATIENT_APPOINTMENT_CONFLICT',
  });

  const from = '2032-05-06';
  const partial = await createException(admin, raw(first.row), {
    revision: 1,
    from,
    type: 'PARTIAL_DAY',
    interval: { start: 495, end: 540 },
    reason: 'LEAVE',
    notes: secretText,
  });
  assert(partial.id);
  await createException(admin, raw(first.row), {
    revision: 2,
    from: '2032-05-07',
    until: '2032-05-08',
    type: 'FULL_DAY',
    reason: 'LEAVE',
    notes: secretText,
  });
  await createException(admin, raw(first.row), {
    revision: 3,
    from: '2032-05-09',
    type: 'REPLACEMENT',
    hours: { work: [{ start: 1325, end: 1440 }], breaks: [] },
    reason: 'SCHEDULE_CHANGE',
  });
  assert(
    !times(
      await result(ownerAgent, { ...preferred(first), date: from }),
    ).includes('08:15'),
  );
  for (const day of ['2032-05-07', '2032-05-08'])
    assert.equal(
      (await result(ownerAgent, { ...preferred(first), date: day })).outcome,
      'NO_USABLE_AVAILABILITY',
    );
  const midnight = await result(ownerAgent, {
    ...preferred(first),
    date: '2032-05-09',
  });
  assert.equal(midnight.slots[0].localStart, '22:15');
  assert.equal(midnight.slots.at(-1).localEnd, '23:50');
  const revision = await WeeklySchedule.findOne({ doctorId: first.row._id });
  await createSchedule(admin, raw(first.row), {
    revision: 4,
    from: '2032-05-15',
    replaces: { id: raw(revision), version: revision.__v },
    days: week(work(555)),
  });
  assert.equal(
    (await result(ownerAgent, { ...preferred(first), date: '2032-05-14' }))
      .slots[0].localStart,
    '08:15',
  );
  assert.equal(
    (await result(ownerAgent, { ...preferred(first), date: '2032-05-15' }))
      .slots[0].localStart,
    '09:15',
  );
  assert((await booking.read(admin, active.id)).reviewRequired);
  assert(
    !times(
      await result(otherAgent, {
        ...preferred(first),
        patientProfileId: raw(otherProfile),
        date: nextDay,
      }),
    ).includes('08:15'),
  );
  const staleSchedule = await submit(other, otherProfile, standard, from);
  await assert.rejects(approve(staleSchedule, first, 495, from), {
    code: 'APPOINTMENT_SCHEDULE_CONFLICT',
  });

  const staleDuration = await submit(other, otherProfile, standard, nextDay);
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 45 }, $inc: { __v: 1 } },
  );
  assert.equal((await result()).durationMinutes, 45);
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 50 }, $inc: { __v: 1 } },
  );
  const changedDuration = await result(ownerAgent, preferred(first));
  assert.equal(changedDuration.durationMinutes, 50);
  assert(times(changedDuration).includes('09:00'));
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 45 }, $inc: { __v: 1 } },
  );
  const midnightBoundary = await result(ownerAgent, {
    ...preferred(first),
    date: '2032-05-09',
  });
  assert.equal(midnightBoundary.slots.at(-1).localEnd, '24:00');
  assert.equal(midnightBoundary.slots.at(-1).end, '2032-05-09T16:00:00.000Z');
  assert.equal((await booking.read(admin, active.id)).service.duration, 35);
  await assert.rejects(approve(staleDuration, second, 675, nextDay), {
    code: 'APPOINTMENT_SERVICE_DURATION_CHANGED',
  });
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 35 }, $inc: { __v: 1 } },
  );

  // This appointment becomes in progress on the current date with no newer first-Doctor baseline.
  const livePending = await submit(owner, profile, secondService);
  const live = await approve(livePending, second, 630);
  now = +live.scheduled.start;
  const begun = await booking.decide(pin(second.account), live.id, 'begin', {
    confirmed: true,
    version: live.version,
  });
  assert.equal(begun.status, 'IN_PROGRESS');
  now += 60_000;
  const visiting = await signIn(other);
  assert(
    !times(
      await result(visiting, {
        ...preferred(second),
        patientProfileId: raw(otherProfile),
        serviceRef: secondService.directoryRef,
      }),
    ).includes('10:45'),
  );
  await booking.decide(pin(second.account), live.id, 'complete', {
    confirmed: true,
    version: begun.version,
  });
  assert(
    times(
      await result(visiting, {
        ...preferred(second),
        patientProfileId: raw(otherProfile),
        serviceRef: secondService.directoryRef,
      }),
    ).includes('10:45'),
  );
  assert((await booking.read(admin, inProgress.id)).status === 'CONFIRMED');
  now = Date.parse('2032-04-25T00:00:00Z');

  // Compare complete state around actual endpoint reads, excluding established session and rate counters.
  const domain = [
    Appointment,
    WeeklySchedule,
    ScheduleException,
    DoctorService,
    GuardianRelationship,
    PatientProfile,
  ];
  const snapshots = () =>
    Promise.all(domain.map((model) => model.find().sort({ _id: 1 }).lean()));
  const before = await snapshots();
  const maxRange = await result(ownerAgent, dates(), 'dates');
  for (const day of ['2032-05-04', '2032-05-07', '2032-05-09', '2032-05-15']) {
    assert.equal(
      maxRange.availableDates.includes(day),
      (await result(ownerAgent, { ...query, date: day })).slots.length > 0,
    );
  }
  const proposal = await availability.validateProposal(pin(owner), {
    ...query,
    startMinute: 495,
  });
  assert.equal(proposal.available, times(await result()).includes('08:15'));
  assert.deepEqual(await snapshots(), before);
  assert.equal(await db.collection('patient_care_grants').countDocuments(), 0);

  // Build a representative 12-Doctor fixture and compare measured commands over different grids.
  for (let number = 5; number <= 13; number++) await doctor(number);
  const client = mongoose.connection.getClient();
  async function measure(engine, operation, data) {
    let commands = 0;
    const onCommand = ({ commandName }) => {
      if (
        [
          'aggregate',
          'find',
          'listCollections',
          'listIndexes',
          'getMore',
        ].includes(commandName)
      )
        commands++;
    };
    client.on('commandStarted', onCommand);
    const start = performance.now();
    try {
      const output = await engine[operation](pin(owner), data);
      return {
        commands,
        ms: Math.round(performance.now() - start),
        bytes: Buffer.byteLength(JSON.stringify(output)),
        output,
      };
    } finally {
      client.off('commandStarted', onCommand);
    }
  }
  const fiveGrid = appointmentAvailability(
    { ...env, APPOINTMENT_SLOT_INTERVAL_MINUTES: 5 },
    { clock },
  );
  const maxDays = await measure(availability, 'dates', dates());
  const daily = await measure(availability, 'daily', query);
  const denser = await measure(fiveGrid, 'daily', query);
  assert.equal(maxDays.output.availableDates.length, 31);
  assert(denser.output.slots.length > daily.output.slots.length);
  assert(denser.output.slots.length <= 288);
  assert(maxDays.commands <= 25 && daily.commands <= 25);
  assert.equal(daily.commands, denser.commands);
  assert(maxDays.ms < 4000 && daily.ms < 4000 && denser.ms < 4000);
  assert(maxDays.bytes < 2000 && daily.bytes < 55_000 && denser.bytes < 55_000);
  process.stdout.write(
    `Availability performance (12 discoverable Doctors): 31 days, ${maxDays.output.availableDates.length} dates, ${maxDays.commands} reads/${maxDays.ms} ms/${maxDays.bytes} bytes. ` +
      `15-minute day, ${daily.output.slots.length} slots, ${daily.commands} reads/${daily.ms} ms/${daily.bytes} bytes. ` +
      `5-minute day, ${denser.output.slots.length} slots, ${denser.commands} reads/${denser.ms} ms/${denser.bytes} bytes.\n`,
  );

  const originalScheduleFind = WeeklySchedule.collection.find;
  WeeklySchedule.collection.find = () => {
    throw new Error(secretText);
  };
  try {
    await rejected(503, 'AVAILABILITY_RETRY');
  } finally {
    WeeklySchedule.collection.find = originalScheduleFind;
  }
  const staffBatch = await User.insertMany(
    Array.from({ length: 55 }, () => ({
      role: 'DOCTOR',
      status: 'ACTIVE',
      firstName: 'Fixture',
      lastName: 'Capacity',
      passwordHash,
      mfaEnabled: true,
    })),
  );
  const doctorBatch = await DoctorProfile.insertMany(
    staffBatch.map((account, index) => ({
      accountId: account._id,
      doctorId: 'MH-D-' + String(1000 + index).padStart(6, '0'),
      displayName: 'Fixture Capacity Doctor',
      primarySpecialtyId: specialty._id,
      professionalTitle: 'Fixture clinician',
      licenseNumber: secretText,
      verificationStatus: 'VERIFIED',
      operationalStatus: 'ACTIVE',
      published: true,
      directoryRef: randomUUID(),
      publicationSpecialtyVersions: [
        { specialtyId: specialty._id, version: 0 },
      ],
    })),
  );
  await DoctorService.insertMany(
    doctorBatch.map((doctor) => ({
      doctorId: doctor._id,
      serviceId: standard._id,
      assignedBy: staff._id,
      status: 'ACTIVE',
    })),
  );
  await rejected(422, 'AVAILABILITY_QUERY_LIMIT');
  assert((await result(ownerAgent, preferred(first))).slots.length);
  await DoctorProfile.updateMany(
    { _id: { $in: doctorBatch.map(({ _id }) => _id) } },
    { $set: { published: false } },
  );
  await DoctorService.insertMany(
    Array.from({ length: 202 }, () => ({
      doctorId: new mongoose.Types.ObjectId(),
      serviceId: standard._id,
      assignedBy: staff._id,
      status: 'ACTIVE',
    })),
  );
  await rejected(422, 'AVAILABILITY_QUERY_LIMIT');
  assert((await result(ownerAgent, preferred(first))).slots.length);
  const capped = await makeApp({ ...env, AUTH_ACCOUNT_RATE_LIMIT: 5 });
  const limited = await signIn(owner, capped);
  // Counters are shared across app instances. Move to the next time window and sign in again.
  now += 16 * 60_000;
  for (let attempt = 0; attempt < 5; attempt++)
    await request(limited, preferred(first)).expect(200);
  const limitedResponse = await rejected(
    429,
    'RATE_LIMIT_EXCEEDED',
    limited,
    preferred(first),
  );
  assert(Number(limitedResponse.headers['retry-after']) > 0);
  const disabled = await makeApp({ ...env, STAFF_MFA_ENABLED: 'false' });
  await request(await signIn(owner, disabled)).expect(404);
  process.stdout.write(
    'Appointment availability authorization, scheduling, readiness, reservations and HTTP safeguards passed.\n',
  );
} finally {
  if (
    mongoose.connection.db &&
    syntheticAppointmentDatabase(mongoose.connection.db)
  )
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
