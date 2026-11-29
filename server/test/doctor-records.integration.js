import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { Secret, TOTP } from 'otpauth';
import { registrationLegalVersions } from '@manito/shared';
import { createApp } from '../src/app.js';
import { createLoginRoutes } from '../src/auth/login.js';
import { configureRegistration } from '../src/auth/registration/runtime.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../src/auth/session.js';
import { PatientProfile, AuditLog, User } from '../src/auth/models.js';
import { provisionFirstAdministrator } from '../src/auth/staff/bootstrap.js';
import { parseEnv } from '../src/config/env.js';
import {
  CareGrant,
  ClinicalRecord,
  ClinicalAmendment,
  PatientSummary,
} from '../src/patients/models.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = 'manito_doctor_records_test_' + randomUUID().replaceAll('-', '');
const key = () => randomBytes(32).toString('base64url');
const env = parseEnv({
  NODE_ENV: 'development',
  MONGODB_URI: `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`,
  MONGODB_DB_NAME: 'manito_health_registration_dev',
  REGISTRATION_ENABLED: 'true',
  LOGIN_ENABLED: 'true',
  ADMIN_LOCAL_PASSWORD_LOGIN: 'true',
  STAFF_MFA_ENABLED: 'true',
  OTP_PROVIDER: 'simulation',
  AUTH_ACCOUNT_RATE_LIMIT: '30',
  AUTH_IP_RATE_LIMIT: '100',
  SESSION_SECRET: key(),
  OTP_HMAC_SECRET: key(),
  STAFF_MFA_ENCRYPTION_KEY: key(),
  STAFF_RECOVERY_KEY: key(),
  STAFF_INVITATION_KEY: key(),
});
const password = 'synthetic clinical suite passphrase';
const root = '/api/auth';
const directory = '/doctor/patients';
const connect = await mongoose.connect(env.MONGODB_URI, {
  dbName,
  autoCreate: false,
  autoIndex: false,
  serverSelectionTimeoutMS: 4000,
});
try {
  const registration = await configureRegistration(env, mongoose.connection);
  await provisionFirstAdministrator(
    { username: 'directory.admin', password, confirmation: password },
    { localOnly: true },
  );
  let clock = Date.now();
  const auth = {
    origin: env.CLIENT_URL,
    registration,
    sessions: sessionMiddleware(
      env,
      createMongoSessionStore(mongoose.connection, env),
    ),
    login: await createLoginRoutes({ env, clock: () => clock }),
  };
  const app = createApp({ auth });
  const admin = request.agent(app);
  const doctor = request.agent(app);
  const outsider = request.agent(app);
  const patient = request.agent(app);
  const csrf = new WeakMap();
  async function post(agent, path, body, status, method = 'post') {
    if (!csrf.has(agent))
      csrf.set(
        agent,
        (await agent.get(root + '/csrf').expect(200)).body.data.csrfToken,
      );
    const response = await agent[method](root + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf.get(agent))
      .send(body)
      .expect(status);
    if (
      [
        '/login',
        '/mfa/verify',
        '/mfa/enrollment/confirm',
        '/staff/invitations/accept',
      ].includes(path)
    )
      csrf.delete(agent);
    return response.body.data;
  }
  await post(admin, '/login', { identifier: 'directory.admin', password }, 200);
  const enroll = async (agent, username) => {
    const invite = await post(
      admin,
      '/staff/invitations',
      {
        username,
        firstName: 'Synthetic',
        lastName: username.replace('.', ' '),
        currentPassword: password,
      },
      200,
    );
    const token = new URLSearchParams(new URL(invite.link).hash.slice(1)).get(
      'invite',
    );
    await post(agent, '/staff/invitations/accept', { token, password }, 200);
    const setup = await post(agent, '/mfa/enrollment/start', {}, 200);
    const authenticator = new TOTP({ secret: Secret.fromBase32(setup.secret) });
    await post(
      agent,
      '/mfa/enrollment/confirm',
      { code: authenticator.generate({ timestamp: clock }) },
      200,
    );
    await post(agent, '/login', { identifier: username, password }, 200);
    await agent.get(root + directory).expect(401);
    const session = await post(
      agent,
      '/mfa/verify',
      { code: authenticator.generate({ timestamp: clock + 30_000 }) },
      200,
    );
    return session.user;
  };
  const clinician = await enroll(doctor, 'records.doctor');
  await enroll(outsider, 'other.doctor');
  const mobile = '09170000871';
  const registrationDraft = await post(
    patient,
    '/register',
    {
      mode: 'self',
      submissionId: randomUUID(),
      patient: {
        firstName: 'Niña',
        lastName: 'Synthetic',
        dateOfBirth: '1980-02-09',
      },
      mobileNumber: mobile,
      password,
      privacy: true,
      terms: true,
      privacyVersion: registrationLegalVersions.privacy,
      termsVersion: registrationLegalVersions.terms,
      address: {
        province: 'fixture-province-a',
        municipality: 'fixture-town-a',
        barangay: 'fixture-village-a',
      },
    },
    201,
  );
  assert.equal(await PatientProfile.countDocuments(), 0);
  const { code } = await post(
    patient,
    '/registration/simulation',
    { challengeId: registrationDraft.challengeId },
    200,
  );
  await post(
    patient,
    '/verification/check',
    { challengeId: registrationDraft.challengeId, code },
    200,
  );
  await post(patient, '/login', { identifier: mobile, password }, 200);
  const profile = await PatientProfile.findOne();
  const path = directory + '/' + profile.patientId;
  const adminPath = '/admin/patients/' + profile.patientId;
  await request(app)
    .get(root + path)
    .expect(401);
  await admin.get(root + path).expect(403);
  await patient.get(root + path).expect(403);
  await doctor.get(root + path).expect(404);
  assert.equal(
    (await doctor.get(root + directory + '/statistics').expect(200)).body.data
      .total,
    0,
  );
  const roster = (await admin.get(root + '/admin/care-doctors').expect(200))
    .body.data.rows;
  assert(roster.some((row) => row.id === clinician.id));
  const grant = {
    accountId: clinician.id,
    scopes: ['READ_CLINICAL', 'WRITE_CLINICAL', 'RELEASE_SUMMARY'],
    reason: 'CARE_ASSIGNMENT',
    currentPassword: password,
  };
  await post(doctor, adminPath + '/care', grant, 403);
  await post(
    admin,
    adminPath + '/care',
    { ...grant, expiresAt: new Date(Date.now() - 3600000).toISOString() },
    400,
  );
  const authorized = await post(admin, adminPath + '/care', grant, 200);
  assert.equal(
    (await doctor.get(root + directory + '/statistics').expect(200)).body.data
      .explicit,
    1,
  );
  assert.equal(
    (await post(doctor, directory + '/search', { search: '  NIÑA syn ' }, 200))
      .rows[0].patientId,
    profile.patientId,
  );
  assert.equal(
    (
      await post(
        outsider,
        directory + '/search',
        { search: profile.patientId },
        200,
      )
    ).total,
    0,
  );
  await outsider.get(root + path).expect(404);
  const initial = (await doctor.get(root + path).expect(200)).body.data;
  assert.equal(initial.allergyStatus, 'NOT_ASSESSED');
  assert.equal(initial.canWrite, true);
  const record = (section, source, data, extra = {}) =>
    post(
      doctor,
      path + '/' + section,
      { entryKey: randomUUID(), source, data, ...extra },
      200,
    );
  await doctor
    .post(root + path + '/conditions')
    .send({})
    .expect(403);
  await post(
    doctor,
    path + '/conditions',
    {
      entryKey: randomUUID(),
      source: 'CLINICIAN',
      data: {
        name: 'Synthetic',
        status: 'CURRENT',
        patientId: profile.patientId,
      },
    },
    400,
  );
  await record('allergies', 'GUARDIAN_REPORTED', { assessment: 'UNKNOWN' });
  assert.equal(
    (await doctor.get(root + path).expect(200)).body.data.allergyStatus,
    'UNKNOWN',
  );
  const allergy = await record('allergies', 'PATIENT_REPORTED', {
    assessment: 'DOCUMENTED',
    substance: 'Synthetic substance',
  });
  await post(
    doctor,
    path + '/allergies',
    {
      entryKey: randomUUID(),
      source: 'CLINICIAN',
      data: { assessment: 'NO_KNOWN_ALLERGIES' },
    },
    409,
  );
  await post(
    doctor,
    path + '/conditions',
    {
      entryKey: randomUUID(),
      source: 'PAPER_TRANSCRIPTION',
      data: { name: 'Synthetic invalid date', status: 'HISTORICAL' },
      paper: { originalDate: '2999-01-01', transcriptionStatus: 'TRANSCRIBED' },
    },
    400,
  );
  const condition = await record(
    'conditions',
    'PAPER_TRANSCRIPTION',
    { name: 'Synthetic past condition', status: 'HISTORICAL' },
    {
      paper: { transcriptionStatus: 'TRANSCRIBED', originalDate: '2010-06-12' },
    },
  );
  await record('medications', 'CLINICIAN', {
    name: 'Synthetic medicine',
    status: 'HISTORICAL',
  });
  const measuredAt = new Date(Date.now() - 60000).toISOString();
  const vitalBody = {
    source: 'CLINICIAN',
    entryKey: randomUUID(),
    data: { measuredAt, oxygenSaturation: 0, temperature: 27.6 },
  };
  const vital = await post(doctor, path + '/vitals', vitalBody, 200);
  assert.equal(
    (await post(doctor, path + '/vitals', vitalBody, 200)).id,
    vital.id,
  );
  assert.equal(await ClinicalRecord.countDocuments({ kind: 'VITALS' }), 1);
  await post(
    doctor,
    path + '/vitals',
    {
      ...vitalBody,
      entryKey: randomUUID(),
      data: { measuredAt, bloodPressure: { systolic: 120 } },
    },
    400,
  );
  await post(
    doctor,
    path + '/vitals',
    {
      ...vitalBody,
      entryKey: randomUUID(),
      data: {
        measuredAt,
        encounterId: new mongoose.Types.ObjectId().toString(),
        temperature: 33,
      },
    },
    404,
  );
  const history = (await doctor.get(root + path + '/vitals').expect(200)).body
    .data.records;
  assert.equal(history[0].data.oxygenSaturation, 0);
  assert(!('pulse' in history[0].data));
  const amend = {
    version: 0,
    reason: 'Synthetic correction',
    source: 'PATIENT_REPORTED',
    data: {
      assessment: 'DOCUMENTED',
      substance: 'Synthetic substance',
      lifecycle: 'ENTERED_IN_ERROR',
    },
  };
  await post(doctor, path + '/allergies/' + allergy.id + '/amend', amend, 200);
  await post(doctor, path + '/allergies/' + allergy.id + '/amend', amend, 409);
  await record('allergies', 'CLINICIAN', { assessment: 'NO_KNOWN_ALLERGIES' });
  const overview = (await doctor.get(root + path).expect(200)).body.data;
  assert.equal(overview.allergyStatus, 'NO_KNOWN_ALLERGIES');
  const versions = (
    await doctor
      .get(root + path + '/allergies/' + allergy.id + '/versions')
      .expect(200)
  ).body.data;
  assert.equal(versions.original.data.lifecycle, 'ACTIVE');
  assert.equal(versions.versions[0].data.lifecycle, 'ENTERED_IN_ERROR');
  const paper = (await ClinicalRecord.findById(condition.id)).paper;
  assert.equal(paper.originalDate, '2010-06-12');
  assert.equal(paper.originalAuthor, undefined);
  assert(paper.encodedAt instanceof Date);
  assert.equal(
    (await doctor.get(root + path + '/history').expect(200)).body.data.records
      .length,
    0,
  );
  const other = (
    await admin.get(root + '/admin/care-doctors').expect(200)
  ).body.data.rows.find((row) => row.id !== clinician.id);
  await post(
    admin,
    adminPath + '/care',
    { ...grant, accountId: other.id },
    200,
  );
  await post(
    outsider,
    path + '/allergies/' + allergy.id + '/amend',
    { ...amend, version: 1 },
    404,
  );
  const doctorGrant = await CareGrant.findById(authorized.id);
  const finalizedEncounter = await ClinicalRecord.create({
    patientProfileId: profile._id,
    doctorId: doctorGrant.doctorId,
    kind: 'ENCOUNTER',
    status: 'FINALIZED',
    source: 'CLINICIAN',
    payload: {
      encounter: {
        encounterSource: 'WALK_IN',
        encounteredAt: new Date(),
        assessment: 'Synthetic summary',
        notes: 'Restricted internal notes',
      },
    },
  });
  const draft = await ClinicalRecord.create({
    patientProfileId: profile._id,
    doctorId: doctorGrant.doctorId,
    kind: 'ENCOUNTER',
    status: 'DRAFT',
    source: 'CLINICIAN',
    payload: {
      encounter: {
        encounterSource: 'WALK_IN',
        encounteredAt: new Date(),
        assessment: 'Draft owned by another Doctor',
      },
    },
  });
  const consultations = (
    await outsider.get(root + path + '/history').expect(200)
  ).body.data.records;
  assert.equal(consultations.length, 1);
  assert.equal(consultations[0].id, finalizedEncounter.id);
  assert.equal(consultations[0].data.assessment, 'Synthetic summary');
  assert(!JSON.stringify(consultations).includes('Restricted internal notes'));
  await outsider
    .get(root + path + '/history/' + draft.id + '/versions')
    .expect(404);
  const updatedMeasurement = '2021-02-01T01:00:00.000Z';
  await post(
    doctor,
    path + '/vitals/' + vital.id + '/amend',
    {
      version: 0,
      reason: 'Corrected observed date',
      source: 'CLINICIAN',
      data: { measuredAt: updatedMeasurement, pulse: 65 },
    },
    200,
  );
  const measured = (
    await doctor
      .get(root + path + '/vitals?from=2021-02-01&to=2021-02-01')
      .expect(200)
  ).body.data.records;
  assert.equal(measured.length, 1);
  assert.equal(measured[0].data.measuredAt, updatedMeasurement);
  // Start a second app instance for consultation regression cases. Keep the
  // same MongoDB-backed sessions and the normal per-process API rate limit.
  const consultationServer = request.agent(createApp({ auth })).app;
  for (const agent of [admin, doctor, outsider, patient])
    agent.app = consultationServer;
  const consultationPath = '/doctor/consultations';
  const start = {
    patient: profile.patientId,
    source: 'WALK_IN',
    entryKey: randomUUID(),
  };
  const { id: draftConsultation } = await post(
    doctor,
    consultationPath,
    start,
    200,
  );
  assert.equal(
    (await post(doctor, consultationPath, start, 200)).id,
    draftConsultation,
  );
  const consult = consultationPath + '/' + draftConsultation;
  await admin.get(root + consult).expect(403);
  await patient.get(root + consult).expect(403);
  await outsider.get(root + consult).expect(404);
  await post(
    doctor,
    consult + '/finalize',
    { version: 0, confirmed: true },
    400,
  );
  const writeDraft = (version, clinical, status) =>
    post(doctor, consult + '/draft', { version, clinical }, status, 'patch');
  const content = {
    encounteredAt: new Date(Date.now() - 600000).toISOString(),
    concern: 'Synthetic chief concern',
    observations: 'Synthetic observations',
    assessment: 'Synthetic assessment',
    vitalRefs: [{ recordId: vital.id, version: 0 }],
  };
  await writeDraft(
    0,
    {
      ...content,
      vitalRefs: [
        { recordId: new mongoose.Types.ObjectId().toString(), version: 0 },
      ],
    },
    404,
  );
  const firstSave = await writeDraft(0, content, 200);
  const concurrentWrite = () =>
    doctor
      .patch(root + consult + '/draft')
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrf.get(doctor))
      .send({ version: firstSave.version, clinical: content });
  const writes = await Promise.all([concurrentWrite(), concurrentWrite()]);
  assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 409]);
  const saved = writes.find(({ status }) => status === 200).body.data;
  await writeDraft(0, content, 409);
  assert.equal(
    (await doctor.get(root + consultationPath + '/statistics').expect(200)).body
      .data.drafts,
    2,
  );
  assert.equal(
    (
      await post(
        doctor,
        consultationPath + '/search',
        { view: 'DRAFT', search: profile.patientId },
        200,
      )
    ).total,
    2,
  );
  await post(
    doctor,
    consult + '/finalize',
    { version: saved.version, confirmed: true },
    200,
  );
  await post(
    doctor,
    consult + '/finalize',
    { version: saved.version, confirmed: true },
    409,
  );
  await writeDraft(saved.version, content, 409);
  const final = (await doctor.get(root + consult).expect(200)).body.data;
  assert.equal(final.status, 'FINALIZED');
  assert.equal(final.vitals[0].data.temperature, 27.6);
  assert.equal(final.vitals[0].version, 0);
  assert.equal(
    (await doctor.get(root + consultationPath + '/statistics').expect(200)).body
      .data.today,
    1,
  );
  await outsider.get(root + consult).expect(200);
  await post(
    outsider,
    consult + '/amendments',
    {
      version: 0,
      confirmed: true,
      reason: 'Synthetic unauthorized change',
      clinical: content,
    },
    404,
  );
  await post(
    doctor,
    consult + '/summaries',
    { sourceVersion: 0, summary: 'Synthetic private draft' },
    200,
  );
  const correction = {
    version: 0,
    confirmed: true,
    reason: 'Synthetic correction',
    clinical: { ...content, assessment: 'Synthetic corrected assessment' },
  };
  await post(doctor, consult + '/amendments', correction, 200);
  await post(doctor, consult + '/amendments', correction, 409);
  const consultationVersions = (
    await doctor.get(root + consult + '/amendments').expect(200)
  ).body.data;
  assert.equal(
    consultationVersions.original.clinical.assessment,
    'Synthetic assessment',
  );
  assert.equal(
    consultationVersions.versions[0].clinical.assessment,
    'Synthetic corrected assessment',
  );
  assert(
    (await doctor.get(root + consult + '/summaries').expect(200)).body.data
      .drafts[0].stale,
  );
  await post(
    doctor,
    consult + '/summaries',
    { sourceVersion: 0, summary: 'Stale summary' },
    409,
  );
  await post(
    doctor,
    consult + '/summaries',
    { sourceVersion: 1, summary: 'Synthetic current private draft' },
    200,
  );
  const currentSummary = (
    await doctor.get(root + consult + '/summaries').expect(200)
  ).body.data.drafts.find(
    ({ sourceVersion, stale }) => sourceVersion === 1 && !stale,
  );
  const released = await post(
    doctor,
    consult + '/summaries/release',
    {
      summaryId: currentSummary.id,
      version: currentSummary.version,
      confirmed: true,
    },
    200,
  );
  assert.equal(released.status, 'RELEASED');
  const patientSummaries = await patient
    .get(root + '/patient/records/' + profile.id + '/summaries')
    .expect(200);
  assert.equal(
    patientSummaries.body.data.rows[0].summary,
    'Synthetic current private draft',
  );
  assert(
    !JSON.stringify(patientSummaries.body.data).includes(
      'Synthetic corrected assessment',
    ),
  );
  const personalCorrection = await post(
    patient,
    '/patient/records/' + profile.id + '/corrections',
    {
      category: 'PERSONAL',
      description: 'Synthetic demographic correction request',
      submissionId: randomUUID(),
    },
    200,
  );
  assert.equal(personalCorrection.status, 'PENDING');
  const adminCorrections = await admin
    .get(root + '/admin/record-corrections')
    .expect(200);
  assert.equal(adminCorrections.body.data.rows[0].category, 'PERSONAL');
  assert.equal(
    (await doctor.get(root + '/doctor/record-corrections').expect(200)).body
      .data.rows.length,
    0,
  );
  assert.equal(
    await PatientSummary.countDocuments({
      encounterId: draftConsultation,
      status: 'DRAFT',
    }),
    1,
  );
  assert.equal(
    await PatientSummary.countDocuments({
      encounterId: draftConsultation,
      status: 'RELEASED',
    }),
    1,
  );
  const paperConsult = await post(
    doctor,
    consultationPath,
    { ...start, source: 'HISTORICAL_PAPER', entryKey: randomUUID() },
    200,
  );
  const paperPath = consultationPath + '/' + paperConsult.id;
  await post(
    doctor,
    paperPath + '/draft',
    {
      version: 0,
      clinical: {
        notes: 'Synthetic historic transcription',
        paper: {
          originalDate: '2012-05-10',
          transcriptionStatus: 'TRANSCRIBED',
        },
      },
    },
    200,
    'patch',
  );
  await post(
    doctor,
    paperPath + '/finalize',
    { version: 1, confirmed: true },
    200,
  );
  const historicalDetail = (await doctor.get(root + paperPath).expect(200)).body
    .data;
  assert.equal(historicalDetail.clinical.encounteredAt, undefined);
  assert.equal(historicalDetail.clinical.paper.originalDate, '2012-05-10');
  assert(historicalDetail.clinical.paper.encodedAt);
  const abandoned = await post(
    doctor,
    consultationPath,
    { ...start, entryKey: randomUUID() },
    200,
  );
  await post(
    doctor,
    consultationPath + '/' + abandoned.id + '/abandon',
    { version: 0, confirmed: true, reason: 'Synthetic cancellation' },
    200,
  );
  assert.equal(
    (await ClinicalRecord.findById(abandoned.id)).status,
    'ABANDONED',
  );
  await outsider.get(root + consultationPath + '/' + abandoned.id).expect(404);
  console.log(
    'Consultation workflow passed: versioned drafts, finalization, pinned vitals, private historical encoding, amendments, unreleased stale summaries and abandonment.',
  );
  const adminDetail = (await admin.get(root + adminPath).expect(200)).body.data;
  assert(!JSON.stringify(adminDetail).includes('Synthetic substance'));
  await post(
    admin,
    adminPath + '/care/' + authorized.id + '/revoke',
    { reason: 'CARE_ASSIGNMENT', currentPassword: password },
    200,
  );
  await doctor.get(root + path).expect(404);
  await post(
    doctor,
    path + '/vitals',
    { ...vitalBody, entryKey: randomUUID() },
    404,
  );
  assert.equal(
    (await doctor.get(root + directory + '/statistics').expect(200)).body.data
      .total,
    0,
  );
  await doctor.get(root + consult).expect(404);
  await writeDraft(saved.version, content, 404);
  assert.equal(
    (await doctor.get(root + consultationPath + '/statistics').expect(200)).body
      .data.drafts,
    0,
  );
  const freshGrant = await post(admin, adminPath + '/care', grant, 200);
  await CareGrant.updateOne(
    { _id: freshGrant.id },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  );
  await doctor.get(root + path).expect(404);
  const archiveDetail = (await admin.get(root + adminPath).expect(200)).body
    .data;
  await post(
    admin,
    adminPath + '/archive',
    {
      version: archiveDetail.version,
      reason: 'OTHER',
      currentPassword: password,
    },
    200,
  );
  await outsider.get(root + path).expect(404);
  await outsider.get(root + consult).expect(404);
  assert.equal(await ClinicalRecord.countDocuments(), 11);
  assert.equal(await ClinicalAmendment.countDocuments(), 3);
  const auditRows = await AuditLog.find({
    resourceType: { $in: ['CLINICAL_RECORD', 'PATIENT_PROFILE'] },
  }).lean();
  assert(
    auditRows.some(
      ({ eventType }) => eventType === 'PATIENT_CLINICAL_ACCESSED',
    ),
  );
  assert(
    auditRows.some(({ eventType }) => eventType === 'PATIENT_ACCESS_DENIED'),
  );
  assert(!JSON.stringify(auditRows).includes('Synthetic substance'));
  await User.updateOne(
    { _id: clinician.id },
    { $set: { status: 'SUSPENDED' } },
  );
  await doctor.get(root + directory).expect(401);
  console.log(
    'Doctor records integration passed: invitation and TOTP, online Patient OTP, scoped grants, clinical records, idempotency, amendments, archive, revocation, expiry and secret-free audit.',
  );
} finally {
  assert(dbName.startsWith('manito_doctor_records_test_'));
  await connect.connection.dropDatabase();
  await mongoose.disconnect();
}
