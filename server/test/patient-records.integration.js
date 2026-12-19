import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AuditLog,
  DoctorProfile,
  GuardianRelationship,
  PatientProfile,
} from '../src/auth/models.js';
import {
  findPossibleDuplicates,
  grantCare,
  reviewDuplicate,
  revokeCare,
  setPatientArchive,
} from '../src/patients/administration.js';
import {
  amendClinicalRecord,
  createClinicalDraft,
  readClinicalRecord,
  readReleasedSummary,
  releasePatientSummary,
  updateClinicalDraft,
  withdrawPatientSummary,
} from '../src/patients/clinical.js';
import {
  formatPatientId,
  allocatePatientId,
  createPatientProfile,
} from '../src/patients/identity.js';
import {
  applyPatientMigration,
  inspectPatientMigration,
} from '../src/patients/migration.js';
import {
  ClinicalRecord,
  DuplicateReview,
  PatientSummary,
  vitalUnits,
} from '../src/patients/models.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert.equal(process.env.NODE_ENV, 'test');
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = `manito_health_records_test_${randomUUID().replaceAll('-', '')}`;
await mongoose.connect(`mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`, {
  dbName,
  autoIndex: false,
  autoCreate: false,
  serverSelectionTimeoutMS: 5000,
});
const connection = mongoose.connection;
const { db } = connection;
const newId = () => new mongoose.Types.ObjectId();
const fixture = {
  firstName: 'Ma. Élia',
  lastName: 'Dela Cruz',
  dateOfBirth: '2001-05-10',
  address: {
    region: '0500000000',
    province: '0500500000',
    municipality: '0500511000',
    barangay: '0500511001',
  },
};
async function account(role, verified = true) {
  const _id = newId();
  await db.collection('users').insertOne({
    _id,
    role,
    status: 'ACTIVE',
    ...(verified && { mobileVerifiedAt: new Date() }),
  });
  return { role, userId: String(_id), accountStatus: 'ACTIVE' };
}
const clinicalInput = (type, data, source = 'CLINICIAN') => ({
  source,
  payload: { [type]: data },
});

try {
  const admin = await account('ADMIN');
  const doctor = await account('DOCTOR');
  const otherDoctor = await account('DOCTOR');
  const owner = await account('PATIENT');
  const unverified = await account('PATIENT', false);
  const guardian = await account('PATIENT');
  const doctors = await DoctorProfile.create([
    { accountId: doctor.userId, displayName: 'Synthetic Doctor' },
    { accountId: otherDoctor.userId, displayName: 'Synthetic Other Doctor' },
  ]);
  const legacy = await db.collection('patients').insertOne({ ...fixture });
  const existing = await db.collection('patients').insertOne({
    ...fixture,
    patientId: 'MH-000050',
    registrationSource: 'WALK_IN',
  });
  const conflict = await db
    .collection('patients')
    .insertOne({ ...fixture, patientId: 'MH-000050', accountId: newId() });
  const dry = await inspectPatientMigration(db);
  assert.equal(dry.missingIdentifiers, 1);
  assert.equal(dry.duplicateIdentifiers, 1);
  assert.equal(dry.invalidReferences, 1);
  await assert.rejects(applyPatientMigration(connection), /conflicts/);
  assert.equal(
    (await db.collection('patients').findOne({ _id: legacy.insertedId }))
      .patientId,
    undefined,
  );
  await db.collection('patients').deleteOne({ _id: conflict.insertedId });
  assert.equal((await applyPatientMigration(connection)).updated, 2);
  assert.equal((await applyPatientMigration(connection)).updated, 0);
  assert.equal(
    (await PatientProfile.findById(existing.insertedId)).patientId,
    'MH-000050',
  );
  assert.equal(
    (await PatientProfile.findById(legacy.insertedId)).patientId,
    'MH-000051',
  );
  const ids = await Promise.all(
    Array.from({ length: 30 }, () => allocatePatientId(db)),
  );
  assert.equal(new Set(ids).size, 30);
  assert.equal(formatPatientId(1000000), 'MH-1000000');
  assert.equal(await db.collection('users').countDocuments(), 6);
  console.log(
    'PASS migration, conflict detection, index setup and atomic identifiers',
  );

  const createProfile = async (account, registrationSource, data) => {
    const patientId = await allocatePatientId(db);
    return connection.transaction((session) =>
      createPatientProfile(data, {
        actorAccountId: account.userId,
        requestId: randomUUID(),
        patientId,
        registrationSource,
        session,
      }),
    );
  };
  await assert.rejects(
    createProfile(admin, 'WALK_IN', fixture),
    /online registration/,
  );
  await assert.rejects(
    createProfile(admin, 'ONLINE_SELF', fixture),
    /verified Patient/,
  );
  await assert.rejects(
    createProfile(admin, 'GUARDIAN_ASSISTED', fixture),
    /verified Patient/,
  );
  await assert.rejects(
    createProfile(unverified, 'ONLINE_SELF', fixture),
    /verified Patient/,
  );
  await assert.rejects(
    createProfile(owner, 'WALK_IN', fixture),
    /online registration/,
  );
  await assert.rejects(
    new PatientProfile({
      ...fixture,
      registrationSource: 'WALK_IN',
    }).validate(),
  );
  assert.equal(
    (await PatientProfile.findById(existing.insertedId)).registrationSource,
    'WALK_IN',
  );
  const data = { ...fixture, mobileNumber: '09990000021' };
  const one = await createProfile(owner, 'ONLINE_SELF', {
    ...data,
    firstName: 'MA ÉLIA',
  });
  const two = await createProfile(guardian, 'GUARDIAN_ASSISTED', fixture);
  const profile = one.id;
  assert.equal(String(one.accountId), owner.userId);
  assert.equal(two.accountId, undefined);
  assert.equal(one.registrationSource, 'ONLINE_SELF');
  const candidates = await findPossibleDuplicates(admin, data);
  assert(candidates.some((row) => row.sharedMobile));
  assert(!('mobileNumber' in candidates[0]));
  assert.equal(await db.collection('users').countDocuments(), 6);
  assert.equal(
    await PatientProfile.countDocuments({ registrationSource: 'WALK_IN' }),
    1,
  );
  await assert.rejects(findPossibleDuplicates(owner, fixture), /denied/);
  const duplicate = await DuplicateReview.findOne({ patientProfileId: two.id });
  const review = await reviewDuplicate(
    admin,
    duplicate.id,
    'DISTINCT_PATIENT_CONFIRMED',
    'IDENTITY_REVIEW',
    randomUUID(),
  );
  assert.equal(review.status, 'DISTINCT_PATIENT_CONFIRMED');
  await PatientProfile.updateOne(
    { _id: profile },
    { $set: { patientId: 'MH-999999' } },
  );
  assert.equal(
    (await PatientProfile.findById(profile)).patientId,
    one.patientId,
  );
  console.log(
    'PASS verified profile creation, Administrator denial, legacy provenance, duplicate review and immutable identifiers',
  );

  const scope = {
    profileId: profile,
    doctorId: doctors[0].id,
    source: 'WALK_IN',
    scopes: ['WRITE_CLINICAL', 'READ_CLINICAL', 'RELEASE_SUMMARY'],
    grantReason: 'CARE_ASSIGNMENT',
  };
  await assert.rejects(grantCare(doctor, scope, randomUUID()), /denied/);
  const grant = await grantCare(admin, scope, randomUUID());
  const encounterInput = clinicalInput('encounter', {
    encounterSource: 'WALK_IN',
    encounteredAt: new Date(),
    notes: 'Synthetic internal note',
  });
  const draft = await createClinicalDraft(
    doctor,
    profile,
    'ENCOUNTER',
    encounterInput,
    randomUUID(),
  );
  await assert.rejects(
    readClinicalRecord(otherDoctor, profile, draft.id),
    /denied/,
  );
  await assert.rejects(readClinicalRecord(admin, profile, draft.id), /denied/);
  await assert.rejects(readClinicalRecord(doctor, two.id, draft.id), /denied/);
  const edited = await updateClinicalDraft(
    doctor,
    profile,
    draft.id,
    draft.editVersion,
    encounterInput,
    randomUUID(),
  );
  const finalized = await updateClinicalDraft(
    doctor,
    profile,
    draft.id,
    edited.editVersion,
    null,
    randomUUID(),
  );
  await assert.rejects(
    updateClinicalDraft(
      doctor,
      profile,
      draft.id,
      finalized.editVersion,
      encounterInput,
      randomUUID(),
    ),
    /denied/,
  );
  const changes = await Promise.allSettled(
    [1, 2].map(() =>
      amendClinicalRecord(
        doctor,
        profile,
        draft.id,
        0,
        clinicalInput('encounter', {
          encounterSource: 'WALK_IN',
          encounteredAt: new Date(),
          notes: 'Synthetic revision',
        }),
        'Synthetic correction',
        randomUUID(),
      ),
    ),
  );
  assert.equal(
    changes.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  const read = await readClinicalRecord(doctor, profile, draft.id);
  assert.equal(read.record.payload.encounter.notes, 'Synthetic internal note');
  assert.equal(read.latest.payload.encounter.notes, 'Synthetic revision');

  for (const assessment of ['UNKNOWN', 'NO_KNOWN_ALLERGIES', 'DOCUMENTED']) {
    const data = clinicalInput(
      'allergy',
      {
        assessment,
        ...(assessment === 'DOCUMENTED' && {
          substance: 'Synthetic substance',
        }),
      },
      'PATIENT_REPORTED',
    );
    await createClinicalDraft(doctor, profile, 'ALLERGY', data, randomUUID());
  }
  await createClinicalDraft(
    doctor,
    profile,
    'CONDITION',
    clinicalInput('condition', {
      name: 'Synthetic condition',
      status: 'UNCERTAIN',
    }),
    randomUUID(),
  );
  await createClinicalDraft(
    doctor,
    profile,
    'MEDICATION',
    clinicalInput('medication', {
      name: 'Synthetic medication',
      status: 'HISTORICAL',
    }),
    randomUUID(),
  );
  const historical = await createClinicalDraft(
    doctor,
    profile,
    'ENCOUNTER',
    {
      ...clinicalInput(
        'encounter',
        { encounterSource: 'HISTORICAL_PAPER' },
        'PAPER_TRANSCRIPTION',
      ),
      paper: { transcriptionStatus: 'TRANSCRIBED' },
    },
    randomUUID(),
  );
  assert.equal(
    (await ClinicalRecord.findById(historical.id)).paper.originalDate,
    undefined,
  );
  const values = {
    measuredAt: new Date(),
    encounterId: draft.id,
    oxygenSaturation: 0,
    temperature: 27.6,
  };
  const vital = await createClinicalDraft(
    doctor,
    profile,
    'VITALS',
    clinicalInput('vitals', values),
    randomUUID(),
  );
  const observation = (await ClinicalRecord.findById(vital.id)).payload.vitals;
  assert.equal(observation.oxygenSaturation, 0);
  assert.equal(observation.temperature, 27.6);
  assert.equal(observation.pulse, undefined);
  assert.equal(vitalUnits.bloodPressure, 'mmHg');
  for (const invalid of [
    { temperature: Infinity },
    { temperature: '37' },
    { bloodPressure: { systolic: 100 } },
    { oxygenSaturation: 101 },
  ]) {
    await assert.rejects(
      createClinicalDraft(
        doctor,
        profile,
        'VITALS',
        clinicalInput('vitals', {
          measuredAt: new Date(),
          ...invalid,
        }),
        randomUUID(),
      ),
    );
  }
  console.log(
    'PASS scoped clinical access, history, historical provenance, vital validation and concurrent amendments',
  );

  const summary = await releasePatientSummary(
    doctor,
    profile,
    draft.id,
    { summary: 'Synthetic released summary', sourceVersion: 1 },
    randomUUID(),
  );
  const unpublished = await PatientSummary.create({
    patientProfileId: profile,
    encounterId: draft.id,
    doctorId: doctors[0].id,
    sourceVersion: 1,
    summary: 'Synthetic draft',
    status: 'DRAFT',
  });
  assert.equal(
    (await readReleasedSummary(owner, profile, summary.id)).summary,
    'Synthetic released summary',
  );
  await assert.rejects(
    readReleasedSummary(owner, profile, unpublished.id),
    /denied/,
  );
  await assert.rejects(
    readReleasedSummary(unverified, profile, summary.id),
    /denied/,
  );
  const minor = await createProfile(guardian, 'GUARDIAN_ASSISTED', {
    ...fixture,
    dateOfBirth: '2020-05-10',
  });
  const minorId = minor.id;
  const relation = await db.collection('guardian_relationships').insertOne({
    guardianAccountId: new mongoose.Types.ObjectId(guardian.userId),
    dependentPatientProfileId: new mongoose.Types.ObjectId(minorId),
    relationshipType: 'mother',
    status: 'APPROVED',
    reviewMode: 'simulation',
    approvedScopes: ['RELEASED_SUMMARIES'],
  });
  await grantCare(admin, { ...scope, profileId: minorId }, randomUUID());
  const minorDraft = await createClinicalDraft(
    doctor,
    minorId,
    'ENCOUNTER',
    encounterInput,
    randomUUID(),
  );
  await updateClinicalDraft(
    doctor,
    minorId,
    minorDraft.id,
    minorDraft.editVersion,
    null,
    randomUUID(),
  );
  const minorSummary = await releasePatientSummary(
    doctor,
    minorId,
    minorDraft.id,
    { summary: 'Synthetic dependent summary', sourceVersion: 0 },
    randomUUID(),
  );
  await assert.rejects(
    readReleasedSummary(guardian, minorId, minorSummary.id, {
      guardianPilot: true,
    }),
    /denied/,
  );
  const shared = await PatientSummary.findById(minorSummary.id);
  shared.audience = 'PATIENT_AND_GUARDIAN';
  await shared.save();
  assert.equal(
    (
      await readReleasedSummary(guardian, minorId, minorSummary.id, {
        guardianPilot: true,
      })
    ).summary,
    'Synthetic dependent summary',
  );
  await GuardianRelationship.updateOne(
    { _id: relation.insertedId },
    { $set: { status: 'REVOKED' } },
  );
  await assert.rejects(
    readReleasedSummary(guardian, minorId, minorSummary.id, {
      guardianPilot: true,
    }),
    /denied/,
  );
  await withdrawPatientSummary(
    doctor,
    profile,
    summary.id,
    'CLINICAL_CORRECTION',
    randomUUID(),
  );
  await assert.rejects(
    readReleasedSummary(owner, profile, summary.id),
    /denied/,
  );
  const reissued = await releasePatientSummary(
    doctor,
    profile,
    draft.id,
    { summary: 'Synthetic updated release', sourceVersion: 1 },
    randomUUID(),
  );
  assert.equal(
    String((await PatientSummary.findById(reissued.id)).previousSummaryId),
    summary.id,
  );
  await revokeCare(admin, grant.id, 'CARE_ASSIGNMENT', randomUUID());
  await assert.rejects(readClinicalRecord(doctor, profile, draft.id), /denied/);
  await assert.rejects(
    setPatientArchive(doctor, profile, true, 'OTHER', randomUUID()),
    /denied/,
  );
  await assert.rejects(
    setPatientArchive(admin, profile, true, '', randomUUID()),
  );
  await setPatientArchive(admin, profile, true, 'OTHER', randomUUID());
  await assert.rejects(
    readReleasedSummary(owner, profile, reissued.id),
    /denied/,
  );
  await setPatientArchive(admin, profile, false, 'OTHER', randomUUID());
  assert.equal(
    (await PatientProfile.findById(profile)).patientId,
    one.patientId,
  );
  assert.equal(
    await AuditLog.countDocuments({
      targetReference: profile,
      eventType: {
        $in: ['PATIENT_PROFILE_ARCHIVED', 'PATIENT_PROFILE_RESTORED'],
      },
    }),
    2,
  );
  assert.equal(
    (await GuardianRelationship.findById(relation.insertedId)).status,
    'REVOKED',
  );
  assert(await db.collection('users').findOne({ _id: one.accountId }));
  console.log(
    'PASS summary release and withdrawal, guardian scope, care revocation, archive and restore',
  );
} finally {
  assert(dbName.startsWith('manito_health_records_test_'));
  await connection.dropDatabase();
  await mongoose.disconnect();
}
