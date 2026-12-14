import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { installAuthIndexes } from '../src/auth/indexes.js';
import { createLoginRoutes } from '../src/auth/login.js';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { hashPassword } from '../src/auth/password.js';
import { manilaDate } from '../src/auth/policy.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import {
  installSyntheticAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { installSyntheticBookingIndex } from '../src/appointments/booking/reads.js';
import {
  Appointment,
  appointmentHistoryIndex,
} from '../src/appointments/models.js';
import { appointmentServices } from '../src/appointments/service.js';
import { installCatalogIndexes } from '../src/catalog/indexes.js';
import {
  DoctorService,
  HealthcareService,
  ServiceCategory,
  Specialty,
} from '../src/catalog/models.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { shiftDay, toUtcInterval, weekdays } from '../src/scheduling/rules.js';
import { createException, createSchedule } from '../src/scheduling/service.js';
import { installServiceAccessIndexes } from '../src/service-access/indexes.js';
import {
  browserEnabled,
  browserOrigin,
  withRecordBrowser,
} from './records.browser.js';
import { exerciseBookingBrowser } from './booking.browser.js';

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
  ...(browserEnabled
    ? { CLIENT_URL: browserOrigin }
    : { AUTH_ACCOUNT_RATE_LIMIT: '200', AUTH_IP_RATE_LIMIT: '300' }),
});
const now = Date.now();
const clock = () => now;
const scheduling = appointmentServices(env, { clock });
const firstDate = shiftDay(manilaDate(new Date(now)), 1);
const day = shiftDay(firstDate, 2);
const raw = (row) => String(row._id);
const actor = (row) => ({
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
const password = 'Synthetic appointments browser passphrase';
const privateNote = 'ONLY_SYNTHETIC_RESTRICTED';
const path = '/api/auth/patient/appointments';
await mongoose.connect(uri, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  bufferCommands: false,
  serverSelectionTimeoutMS: 4000,
});
try {
  const { db } = mongoose.connection;
  assert(syntheticAppointmentDatabase(db));
  await installAuthIndexes(db, { staff: true });
  await installCatalogIndexes(db);
  await installScheduleIndexes(db);
  await installServiceAccessIndexes(db);
  await installSyntheticAppointmentIndexes(db);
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
            mobileNumber: '+63984521' + String(++phone).padStart(4, '0'),
            mobileVerifiedAt: new Date(now),
            mobileVerificationProvider: 'simulation',
          }
        : { mfaEnabled: true, staffSetupProvenance: 'simulation' }),
    });
  const patient = (name, account, minor = false) =>
    PatientProfile.create({
      accountId: account?._id,
      firstName: name,
      lastName: 'Fixture',
      dateOfBirth: minor ? '2023-02-15' : '1990-02-15',
    });
  const [owner, outsider, guardian, adminAccount] = await Promise.all(
    ['PATIENT', 'PATIENT', 'PATIENT', 'ADMIN'].map(user),
  );
  const [profile, otherProfile, guardianOwn, dependent, sibling] =
    await Promise.all([
      patient('Owner', owner),
      patient('Other', outsider),
      patient('Guardian', guardian),
      patient('Dependent', undefined, true),
      patient('Sibling', undefined, true),
    ]);
  const relationship = await GuardianRelationship.create({
    guardianAccountId: guardian._id,
    dependentPatientProfileId: dependent._id,
    relationshipType: 'mother',
    reviewMode: 'simulation',
    status: 'APPROVED',
    approvedScopes: [
      'ADMINISTRATIVE_PROFILE',
      'REQUEST_APPOINTMENT',
      'VIEW_APPOINTMENTS',
    ],
  });
  const admin = actor(adminAccount);
  const category = await ServiceCategory.create({
    code: 'BOOKING',
    name: 'Synthetic appointments',
    status: 'ACTIVE',
  });
  const specialty = await Specialty.create({
    code: 'BOOKING',
    name: 'Synthetic specialty',
    status: 'ACTIVE',
  });
  async function service(code, name, published = true) {
    return HealthcareService.create({
      serviceId: 'MH-S-' + code,
      categoryId: category._id,
      name,
      description: 'Fictional healthcare offering',
      preparation: 'Bring the synthetic visit form.',
      durationMinutes: 30,
      status: 'ACTIVE',
      published,
      directoryRef: randomUUID(),
      publishedCategoryVersion: 0,
    });
  }
  const standard = await service('000001', 'Synthetic wellness visit');
  const hiddenService = await service(
    '000002',
    'Hidden synthetic visit',
    false,
  );
  async function doctor(code, published = true) {
    const account = await user('DOCTOR');
    const row = await DoctorProfile.create({
      accountId: account._id,
      doctorId: 'MH-D-' + code,
      displayName: 'Doctor Fixture ' + code,
      professionalTitle: 'Synthetic physician',
      primarySpecialtyId: specialty._id,
      licenseNumber: privateNote,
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
      serviceId: standard._id,
      assignedBy: adminAccount._id,
      status: 'ACTIVE',
    });
    await createSchedule(admin, raw(row), {
      revision: 0,
      from: firstDate,
      days: Object.fromEntries(
        weekdays.map((weekday) => [
          weekday,
          {
            work: [{ start: 480, end: 720 }],
            breaks: [{ start: 600, end: 615 }],
          },
        ]),
      ),
    });
    return row;
  }
  const doctorOne = await doctor('000001');
  const doctorTwo = await doctor('000002');
  const hiddenDoctor = await doctor('000003', false);
  const auth = {
    origin: env.CLIENT_URL,
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env, clock }),
  };
  const fixture = {
    password,
    owner,
    guardian,
    outsider,
    profile,
    guardianOwn,
    dependent,
    relationship,
    doctorOne,
    doctorTwo,
    standard,
    firstDate,
    clock,
  };
  if (browserEnabled) {
    await installSyntheticBookingIndex(db);
    await withRecordBrowser(auth, (browser) =>
      exerciseBookingBrowser(browser, fixture),
    );
  } else {
    const app = createApp({ auth });
    const csrf = async (agent) =>
      (await agent.get('/api/auth/csrf').expect(200)).body.data.csrfToken;
    const write = (agent, suffix, body, token) =>
      agent
        .post(path + suffix)
        .set('Origin', auth.origin)
        .set('X-CSRF-Token', token)
        .send(body);
    const signIn = async (account, target = app) => {
      const agent = request.agent(target);
      const token = await csrf(agent);
      await agent
        .post('/api/auth/login')
        .set('Origin', auth.origin)
        .set('X-CSRF-Token', token)
        .send({ identifier: account.mobileNumber, password })
        .expect(200);
      return { agent, token: await csrf(agent) };
    };
    const person = await signIn(owner);
    const other = await signIn(outsider);
    const ward = await signIn(guardian);
    const data = (patientRow = profile, extra = {}) => ({
      patientId: raw(patientRow),
      serviceRef: standard.directoryRef,
      requested: { date: day, startMinute: 480 },
      expectedDurationMinutes: 30,
      pendingApprovalAcknowledged: true,
      key: randomUUID(),
      ...extra,
    });
    const submit = (session, body) =>
      write(session.agent, '', body, session.token);
    const read = (session, patientRow = profile, suffix = '', extra = {}) =>
      session.agent
        .get(path + suffix)
        .query({ patientId: raw(patientRow), ...extra });
    const withdraw = (session, row, patientRow = profile, extra = {}) =>
      write(
        session.agent,
        '/' + row.appointmentId + '/withdraw',
        {
          patientId: raw(patientRow),
          version: row.version,
          confirmed: true,
          reason: 'Synthetic request withdrawn',
          ...extra,
        },
        session.token,
      );
    const created = async (session, body) =>
      (await submit(session, body).expect(200)).body.data;
    const stored = (row) =>
      Appointment.findOne({ appointmentId: row.appointmentId }).lean();
    const outcome = async (response, status, code) => {
      assert.equal(response.status, status, JSON.stringify(response.body));
      assert.equal(response.body.error.code, code);
      assert.doesNotMatch(
        response.text,
        /ONLY_SYNTHETIC_RESTRICTED|MongoServerError/,
      );
    };
    const approve = async (
      record,
      doctor,
      local = { date: day, startMinute: 480 },
    ) => {
      const row = await stored(record);
      return scheduling.decide(admin, raw(row), 'approve', {
        confirmed: true,
        version: row.__v,
        doctorId: raw(doctor),
        scheduled: local,
        notes: privateNote,
      });
    };
    await read(person).expect(503);
    await Appointment.collection.createIndex(
      { patientId: 1, 'requested.start': -1, _id: -1 },
      { name: appointmentHistoryIndex, sparse: true },
    );
    await outcome(await read(person), 503, 'APPOINTMENT_INDEXES_REQUIRED');
    await Appointment.collection.dropIndex(appointmentHistoryIndex);
    await installSyntheticBookingIndex(db);
    await request(app)
      .get(path)
      .query({ patientId: raw(profile) })
      .expect(401);
    await submit({ agent: person.agent, token: 'wrong' }, data()).expect(403);
    await outcome(await read(other), 404, 'APPOINTMENT_NOT_FOUND');
    await outcome(
      await submit(person, data(otherProfile)),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    for (const extra of [
      { pendingApprovalAcknowledged: false },
      { assignedDoctorId: raw(doctorOne) },
      { status: 'CONFIRMED' },
      { reason: '<b>markup</b>' },
      { requested: { date: '2029-02-29', startMinute: 480 } },
    ])
      await outcome(
        await submit(person, data(profile, extra)),
        400,
        'INVALID_REQUEST',
      );
    await outcome(
      await submit(
        person,
        data(profile, { requested: { date: day, startMinute: 481 } }),
      ),
      400,
      'INVALID_AVAILABILITY_GRID',
    );
    await outcome(
      await submit(
        person,
        data(profile, {
          requested: { date: manilaDate(new Date(now)), startMinute: 0 },
        }),
      ),
      409,
      'APPOINTMENT_TIME_ELAPSED',
    );
    await outcome(
      await submit(
        person,
        data(profile, { requested: { date: day, startMinute: 1425 } }),
      ),
      400,
      'INVALID_APPOINTMENT_TIME',
    );
    await outcome(
      await submit(
        person,
        data(profile, { preferredDoctorRef: hiddenDoctor.directoryRef }),
      ),
      404,
      'AVAILABILITY_DOCTOR_UNAVAILABLE',
    );
    await outcome(
      await submit(
        person,
        data(profile, { serviceRef: hiddenService.directoryRef }),
      ),
      404,
      'AVAILABILITY_SERVICE_UNAVAILABLE',
    );
    for (const patch of [
      { status: 'INACTIVE' },
      { archivedAt: new Date(now) },
    ]) {
      await HealthcareService.updateOne({ _id: standard._id }, { $set: patch });
      await outcome(
        await submit(person, data()),
        404,
        'AVAILABILITY_SERVICE_UNAVAILABLE',
      );
      await HealthcareService.updateOne(
        { _id: standard._id },
        { $set: { status: 'ACTIVE' }, $unset: { archivedAt: 1 } },
      );
    }
    const equivalent = data(profile, {
      preferredDoctorRef: doctorOne.directoryRef,
      reason: '  Synthetic visit. ',
    });
    const [one, two] = await Promise.all([
      created(person, equivalent),
      created(person, { ...equivalent, reason: 'Synthetic visit.' }),
    ]);
    assert.equal(one.appointmentId, two.appointmentId);
    assert.equal(one.status, 'PENDING_APPROVAL');
    assert.equal(one.preferredDoctor, doctorOne.displayName);
    assert.equal(one.assignedDoctor, undefined);
    assert.equal(one.service.preparation, 'Bring the synthetic visit form.');
    assert.match(one.appointmentId, /^MH-A-\d{6,}$/);
    const appointment = await stored(one);
    assert.equal(raw(profile), String(appointment.patientId));
    assert.equal(raw(owner), String(appointment.requesterId));
    assert(!appointment.scheduled);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: appointment._id,
        eventType: 'APPOINTMENT_REQUESTED',
      }),
      1,
    );
    await outcome(
      await submit(person, { ...equivalent, reason: 'Different intent' }),
      409,
      'APPOINTMENT_IDEMPOTENCY_CONFLICT',
    );
    await HealthcareService.updateOne(
      { _id: standard._id },
      { $set: { durationMinutes: 45 }, $inc: { __v: 1 } },
    );
    await outcome(
      await submit(person, data()),
      409,
      'APPOINTMENT_SERVICE_DURATION_CHANGED',
    );
    assert.equal(
      (await created(person, equivalent)).appointmentId,
      one.appointmentId,
    );
    await HealthcareService.updateOne(
      { _id: standard._id },
      { $set: { durationMinutes: 30 }, $inc: { __v: 1 } },
    );
    const pending = await created(person, data());
    const byGuardian = await created(ward, data(dependent));
    await GuardianRelationship.create({
      guardianAccountId: guardian._id,
      dependentPatientProfileId: sibling._id,
      relationshipType: 'mother',
      reviewMode: 'simulation',
      status: 'APPROVED',
      approvedScopes: ['REQUEST_APPOINTMENT', 'VIEW_APPOINTMENTS'],
    });
    const siblingAppointment = await created(ward, data(sibling));
    const parentAppointment = await created(ward, data(guardianOwn));
    for (const [recipient, appointment, unrelatedAppointment] of [
      [sibling, siblingAppointment, byGuardian],
      [dependent, byGuardian, parentAppointment],
      [guardianOwn, parentAppointment, siblingAppointment],
    ]) {
      const list = await read(ward, recipient).expect(200);
      assert.deepEqual(
        list.body.data.rows.map((row) => row.appointmentId),
        [appointment.appointmentId],
      );
      await outcome(
        await read(ward, recipient, '/' + unrelatedAppointment.appointmentId),
        404,
        'APPOINTMENT_NOT_FOUND',
      );
    }
    assert.equal(String((await stored(byGuardian)).requesterId), raw(guardian));
    assert.equal(
      String((await stored(byGuardian)).guardianId),
      raw(relationship),
    );
    const fetched = await read(person, profile, '/' + one.appointmentId).expect(
      200,
    );
    assert(fetched.body.data.canWithdraw);
    assert.equal(fetched.headers['cache-control'], 'no-store');
    await outcome(
      await read(other, otherProfile, '/' + one.appointmentId),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    await outcome(
      await read(other, otherProfile, '/MH-A-999999'),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    assert.equal(
      (await read(ward, dependent).expect(200)).body.data.rows[0].appointmentId,
      byGuardian.appointmentId,
    );

    await approve(one, doctorOne);
    await outcome(
      await submit(
        person,
        data(profile, { preferredDoctorRef: doctorTwo.directoryRef }),
      ),
      409,
      'APPOINTMENT_SLOT_UNAVAILABLE',
    );
    await outcome(
      await submit(
        other,
        data(otherProfile, { preferredDoctorRef: doctorOne.directoryRef }),
      ),
      409,
      'APPOINTMENT_SLOT_UNAVAILABLE',
    );
    assert.equal(
      (await created(other, data(otherProfile))).status,
      'PENDING_APPROVAL',
    );
    assert.doesNotMatch(
      (await read(person, profile, '/' + one.appointmentId).expect(200)).text,
      new RegExp(privateNote),
    );
    await outcome(
      await withdraw(person, { ...one, version: 1 }),
      409,
      'INVALID_APPOINTMENT_TRANSITION',
    );
    await outcome(
      await withdraw(other, pending, otherProfile),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    await outcome(
      await withdraw(person, pending, profile, { version: 99 }),
      409,
      'APPOINTMENT_STALE',
    );
    await outcome(
      await withdraw(person, pending, profile, { reason: '' }),
      400,
      'INVALID_REQUEST',
    );
    await withdraw(ward, byGuardian, dependent).expect(200);
    const cancelled = await stored(byGuardian);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: cancelled._id,
        eventType: 'APPOINTMENT_CANCELLED',
      }),
      1,
    );
    await outcome(
      await withdraw(ward, { ...byGuardian, version: 1 }, dependent),
      409,
      'INVALID_APPOINTMENT_TRANSITION',
    );
    const day2 = shiftDay(day, 1);
    const race = await created(
      person,
      data(profile, { requested: { date: day2, startMinute: 480 } }),
    );
    const [staffResult, patientResult] = await Promise.allSettled([
      approve(race, doctorOne, { date: day2, startMinute: 480 }),
      withdraw(person, race),
    ]);
    assert.equal(patientResult.status, 'fulfilled');
    assert.equal(
      Number(staffResult.status === 'fulfilled') +
        Number(patientResult.value.status === 200),
      1,
    );
    const raceRow = await stored(race);
    assert(['CANCELLED', 'CONFIRMED'].includes(raceRow.status));
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: raceRow._id,
        eventType: { $in: ['APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED'] },
      }),
      1,
    );
    const baseline = await Appointment.countDocuments();
    const originalAudit = AuditLog.create;
    AuditLog.create = async function (events, ...options) {
      if (
        ['APPOINTMENT_REQUESTED', 'APPOINTMENT_CANCELLED'].includes(
          events[0].eventType,
        )
      )
        throw new Error(privateNote);
      return originalAudit.call(this, events, ...options);
    };
    try {
      await outcome(
        await submit(other, data(otherProfile)),
        503,
        'APPOINTMENTS_UNAVAILABLE',
      );
      await outcome(
        await withdraw(person, pending),
        503,
        'APPOINTMENTS_UNAVAILABLE',
      );
    } finally {
      AuditLog.create = originalAudit;
    }
    assert.equal(await Appointment.countDocuments(), baseline);
    assert.equal((await stored(pending)).status, 'PENDING_APPROVAL');
    await withdraw(person, pending).expect(200);
    const wardsIntent = data(dependent);
    const wardPending = await created(ward, wardsIntent);
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $set: { status: 'REVOKED', revokedAt: new Date(now) } },
    );
    await outcome(
      await submit(ward, wardsIntent),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    await outcome(
      await withdraw(ward, wardPending, dependent),
      404,
      'APPOINTMENT_NOT_FOUND',
    );
    await outcome(await read(ward, dependent), 404, 'APPOINTMENT_NOT_FOUND');
    await User.updateOne(
      { _id: guardian._id },
      { $set: { status: 'SUSPENDED' } },
    );
    await submit(ward, data(dependent)).expect(401);
    await createException(admin, raw(doctorOne), {
      revision: 1,
      from: day2,
      type: 'PARTIAL_DAY',
      interval: { start: 540, end: 600 },
      reason: 'LEAVE',
    });
    await outcome(
      await submit(
        other,
        data(otherProfile, {
          preferredDoctorRef: doctorOne.directoryRef,
          requested: { date: day2, startMinute: 540 },
        }),
      ),
      409,
      'APPOINTMENT_SLOT_UNAVAILABLE',
    );
    await DoctorProfile.updateOne(
      { _id: doctorOne._id },
      { $set: { operationalStatus: 'INACTIVE' } },
    );
    await outcome(
      await submit(
        other,
        data(otherProfile, { preferredDoctorRef: doctorOne.directoryRef }),
      ),
      404,
      'AVAILABILITY_DOCTOR_UNAVAILABLE',
    );
    await HealthcareService.updateOne(
      { _id: standard._id },
      { $set: { name: 'Changed', archivedAt: new Date(now) } },
    );
    assert.equal(
      (await read(person, profile, '/' + one.appointmentId).expect(200)).body
        .data.service.name,
      standard.name,
    );
    const past = (
      await read(person, profile, '', {
        group: 'history',
        status: 'CANCELLED',
      }).expect(200)
    ).body.data;
    assert(
      past.rows.some(
        ({ appointmentId }) => appointmentId === pending.appointmentId,
      ),
    );
    assert(past.rows.every(({ status }) => status === 'CANCELLED'));
    await outcome(
      await read(person, profile, '', { page: 51 }),
      400,
      'INVALID_REQUEST',
    );
    const seeded = Array.from({ length: 21 }, (_, index) => {
      const date = shiftDay(day, index + 2);
      return {
        appointmentId: 'MH-A-' + String(100000 + index),
        patientId: profile._id,
        requesterId: owner._id,
        requesterKind: 'PATIENT',
        serviceId: standard._id,
        serviceSnapshot: {
          code: standard.serviceId,
          name: standard.name,
          duration: 30,
          version: 0,
        },
        requested: { date, ...toUtcInterval(date, { start: 480, end: 510 }) },
        timezone: 'Asia/Manila',
        status: 'PENDING_APPROVAL',
        key: randomUUID(),
        digest: 'a'.repeat(64),
      };
    });
    const elapsed = shiftDay(firstDate, -2);
    await Appointment.insertMany([
      ...seeded,
      {
        ...seeded[0],
        key: randomUUID(),
        appointmentId: 'MH-A-150000',
        requested: {
          date: elapsed,
          ...toUtcInterval(elapsed, { start: 480, end: 510 }),
        },
      },
    ]);
    const first = (
      await read(person, profile, '', { status: 'PENDING_APPROVAL' }).expect(
        200,
      )
    ).body.data;
    const second = (
      await read(person, profile, '', {
        status: 'PENDING_APPROVAL',
        page: 2,
      }).expect(200)
    ).body.data;
    assert.equal(first.rows.length, 20);
    assert.equal(first.rows[0].appointmentId, 'MH-A-100020');
    assert.equal(first.hasNext, true);
    assert.equal(second.hasNext, false);
    assert.deepEqual(
      second.rows.map(({ appointmentId }) => appointmentId),
      ['MH-A-100000', 'MH-A-150000'],
    );
    assert.equal(second.rows[1].pastDue, true);
    assert.equal(second.rows[1].status, 'PENDING_APPROVAL');
    assert.equal(
      await db.collection('patient_care_grants').countDocuments(),
      0,
    );
    const capped = createApp({
      auth: {
        ...auth,
        login: await createLoginRoutes({
          env: { ...env, AUTH_ACCOUNT_RATE_LIMIT: 5 },
          clock,
        }),
      },
    });
    const limitSession = await signIn(owner, capped);
    const limited = await submit(limitSession, data());
    await outcome(limited, 429, 'RATE_LIMIT_EXCEEDED');
    assert(Number(limited.headers['retry-after']) > 0);
    process.stdout.write(
      'Booking HTTP authorization, index readiness, snapshots, conflicts, transactional withdrawal and retry passed.\n',
    );
  }
} finally {
  if (
    mongoose.connection.db &&
    syntheticAppointmentDatabase(mongoose.connection.db)
  )
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
