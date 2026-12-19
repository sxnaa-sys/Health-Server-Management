import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AuditLog,
  DoctorProfile,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { authorizeDoctor } from '../src/patients/clinical.js';
import { CareGrant, ClinicalRecord } from '../src/patients/models.js';
import {
  inspectCatalogIndexes,
  installCatalogIndexes,
} from '../src/catalog/indexes.js';
import {
  assignDoctorService,
  createProfessionalProfile,
  deactivateAssignment,
  getCatalogEntry,
  getProfessionalProfile,
  isServiceDeliveryEligible,
  publicDoctorProjection,
  publicServiceProjection,
  reviewLicense,
  saveCatalogEntry,
  setCatalogArchive,
  setOperationalStatus,
  setPublication,
  updateBiography,
  updateProfessionalProfile,
} from '../src/catalog/service.js';

assert.equal(process.env.NODE_ENV, 'test');
const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(
  Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 27017,
);
const dbName = 'manito_catalog_test_' + randomUUID().replaceAll('-', '');
await mongoose.connect(`mongodb://127.0.0.1:${port}/?replicaSet=manitoTest`, {
  dbName,
  autoCreate: false,
  autoIndex: false,
  serverSelectionTimeoutMS: 4000,
});
const S = 'SPECIALTY';
const C = 'SERVICE_CATEGORY';
const H = 'HEALTHCARE_SERVICE';
const D = 'DOCTOR_PROFILE';
const A = 'DOCTOR_SERVICE';
const reason = 'OTHER';
const marker = 'SYNTHETIC-LICENSE-ONLY';
const key = (row) => String(row.id);

try {
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, dbName);
  assert(
    (await inspectCatalogIndexes(db)).every(({ existing }) => !existing.length),
  );
  await installCatalogIndexes(db);
  await installCatalogIndexes(db);
  assert(
    (await inspectCatalogIndexes(db)).every(({ existing, planned }) =>
      planned.every(({ name }) =>
        existing.some((index) => index.name === name),
      ),
    ),
  );
  async function account(role) {
    const { insertedId } = await User.collection.insertOne({
      role,
      status: 'ACTIVE',
      mfaEnabled: role !== 'PATIENT',
    });
    return {
      principal: {
        userId: String(insertedId),
        role,
        accountStatus: 'ACTIVE',
        mfaVerified: role !== 'PATIENT',
      },
      requestId: randomUUID(),
    };
  }
  const admin = await account('ADMIN');
  const patient = await account('PATIENT');
  const doctor = await account('DOCTOR');
  const other = await account('DOCTOR');
  const legacy = await account('DOCTOR');
  const unverified = await account('DOCTOR');
  const legacyProfile = await DoctorProfile.create({
    accountId: legacy.principal.userId,
    displayName: 'Synthetic Legacy',
  });
  const patientProfile = await PatientProfile.create({
    firstName: 'Synthetic',
    lastName: 'Fixture',
    dateOfBirth: '1980-01-01',
  });
  const grantData = {
    patientProfileId: patientProfile._id,
    source: 'EXPLICIT',
    scopes: ['READ_CLINICAL'],
    grantedBy: admin.principal.userId,
    effectiveAt: new Date('2020-01-01'),
    grantReason: reason,
  };
  await CareGrant.create({ ...grantData, doctorId: legacyProfile._id });
  const legacyScope = () =>
    authorizeDoctor(legacy.principal, patientProfile.id, 'READ_CLINICAL', null);
  assert.equal(String(await legacyScope()), legacyProfile.id);
  assert.equal(
    await DoctorProfile.exists({ accountId: doctor.principal.userId }),
    null,
  );
  const first = await saveCatalogEntry(admin, S, {
    code: 'fixture_one',
    name: 'Synthetic One',
    description: 'Synthetic original description',
  });
  await saveCatalogEntry(
    admin,
    S,
    { name: 'Synthetic One', status: 'ACTIVE' },
    key(first),
  );
  const second = await saveCatalogEntry(admin, S, {
    code: 'fixture_two',
    name: 'Synthetic Two',
  });
  await assert.rejects(
    saveCatalogEntry(admin, S, { code: 'FIXTURE_ONE', name: 'Duplicate' }),
    { code: 'CONFLICT' },
  );
  assert.equal(
    (await getCatalogEntry(admin, S, key(first))).code,
    'FIXTURE_ONE',
  );
  const profileInput = {
    displayName: 'Synthetic Ana O’Neill-García',
    professionalTitle: 'Synthetic title',
    primarySpecialtyId: key(first),
    licenseNumber: marker,
    biography: 'Synthetic biography',
  };
  const create = (ctx, input = profileInput) =>
    createProfessionalProfile(admin, ctx.principal.userId, input);
  for (const target of [patient, admin])
    await assert.rejects(create(target), { code: 'CATALOG_UNAVAILABLE' });
  await assert.rejects(
    create(doctor, {
      ...profileInput,
      primarySpecialtyId: new mongoose.Types.ObjectId().toString(),
    }),
    { code: 'CATALOG_UNAVAILABLE' },
  );
  await assert.rejects(
    create(doctor, {
      ...profileInput,
      additionalSpecialtyIds: [key(first).toUpperCase()],
    }),
    { code: 'INVALID_INPUT' },
  );
  await setCatalogArchive(admin, S, key(second), true, reason);
  await assert.rejects(
    create(doctor, { ...profileInput, additionalSpecialtyIds: [key(second)] }),
    { code: 'CATALOG_UNAVAILABLE' },
  );

  const [result, concurrent] = await Promise.all([
    Promise.allSettled([create(doctor), create(doctor)]),
    create(other),
  ]);
  assert.equal(
    result.filter((entry) => entry.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    result.find((entry) => entry.status === 'rejected').reason.code,
    'CONFLICT',
  );
  const one = result.find((entry) => entry.status === 'fulfilled').value;
  assert.notEqual(one.doctorId, concurrent.doctorId);
  assert.equal(
    await DoctorProfile.countDocuments({ accountId: doctor.principal.userId }),
    1,
  );
  const completed = await create(legacy);
  assert.equal(String(await legacyScope()), legacyProfile.id);
  assert.equal(key(completed), legacyProfile.id);
  assert.match(completed.doctorId, /^MH-D-\d{6,}$/);
  const pending = await create(unverified);
  const doctorId = key(one);
  assert.equal(await publicDoctorProjection(doctorId), null);
  assert.equal(
    (await getProfessionalProfile(admin, doctorId)).licenseNumber,
    marker,
  );
  assert.equal(
    (await getProfessionalProfile(doctor, doctorId)).licenseNumber,
    undefined,
  );
  await assert.rejects(getProfessionalProfile(patient, doctorId), {
    code: 'ACCESS_DENIED',
  });
  await assert.rejects(
    updateBiography(doctor, key(concurrent), { biography: 'Synthetic' }),
    { code: 'CATALOG_UNAVAILABLE' },
  );
  await assert.rejects(
    updateBiography(patient, doctorId, { biography: 'Synthetic' }),
    { code: 'ACCESS_DENIED' },
  );
  await assert.rejects(
    updateBiography(doctor, doctorId, {
      biography: 'Synthetic',
      verificationStatus: 'VERIFIED',
    }),
    { code: 'INVALID_INPUT' },
  );
  await assert.rejects(
    createProfessionalProfile(
      { ...admin, principal: { ...admin.principal, mfaVerified: false } },
      doctor.principal.userId,
      profileInput,
    ),
    { code: 'ACCESS_DENIED' },
  );

  async function activate(row) {
    await assert.rejects(
      reviewLicense(admin, key(row), { status: 'VERIFIED' }),
      { code: 'CONFLICT' },
    );
    await reviewLicense(admin, key(row), { status: 'PENDING_REVIEW' });
    await reviewLicense(admin, key(row), {
      status: 'VERIFIED',
      notes: 'Synthetic restricted note',
    });
    await setOperationalStatus(admin, key(row), 'ACTIVE');
  }
  await assert.rejects(
    reviewLicense(doctor, doctorId, { status: 'PENDING_REVIEW' }),
    { code: 'ACCESS_DENIED' },
  );
  await activate(one);
  await activate(concurrent);
  await setOperationalStatus(admin, key(pending), 'ACTIVE');
  await setPublication(admin, D, doctorId, true);
  assert.deepEqual(Object.keys(await publicDoctorProjection(doctorId)).sort(), [
    'biography',
    'displayName',
    'professionalTitle',
    'specialties',
  ]);
  await saveCatalogEntry(admin, S, { name: 'Synthetic Updated' }, key(first));
  const updatedSpecialty = await getCatalogEntry(admin, S, key(first));
  assert.equal(updatedSpecialty.status, 'ACTIVE');
  assert.equal(updatedSpecialty.description, 'Synthetic original description');
  assert.equal(await publicDoctorProjection(doctorId), null);
  await setPublication(admin, D, doctorId, true);
  await updateBiography(doctor, doctorId, {
    biography: 'Synthetic revised biography',
  });
  assert.equal(await publicDoctorProjection(doctorId), null);
  const update = (input) =>
    updateProfessionalProfile(admin, doctor.principal.userId, input);
  await assert.rejects(update({ ...profileInput, doctorId: 'MH-D-999999' }), {
    code: 'INVALID_INPUT',
  });
  const changed = await update({
    ...profileInput,
    licenseNumber: marker + '-CHANGED',
  });
  assert.equal(changed.verificationStatus, 'UNVERIFIED');
  assert.equal(changed.verifiedAt, null);
  await reviewLicense(admin, doctorId, { status: 'PENDING_REVIEW' });
  await reviewLicense(admin, doctorId, { status: 'REJECTED' });
  await activate(changed);

  const category = await saveCatalogEntry(admin, C, {
    code: 'fixture_category',
    name: 'Synthetic category',
  });
  const serviceInput = {
    categoryId: key(category),
    name: 'Synthetic service',
    description: 'Synthetic description',
    durationMinutes: 30,
    status: 'ACTIVE',
  };
  for (const durationMinutes of [0, 1.5, '30', 1441])
    await assert.rejects(
      saveCatalogEntry(admin, H, { ...serviceInput, durationMinutes }),
      { code: 'INVALID_INPUT' },
    );
  await assert.rejects(
    saveCatalogEntry(admin, H, {
      ...serviceInput,
      categoryId: new mongoose.Types.ObjectId().toString(),
    }),
    { code: 'CATALOG_UNAVAILABLE' },
  );
  await setCatalogArchive(admin, C, key(category), true, reason);
  await assert.rejects(saveCatalogEntry(admin, H, serviceInput), {
    code: 'CATALOG_UNAVAILABLE',
  });
  await setCatalogArchive(admin, C, key(category), false, reason);
  await saveCatalogEntry(
    admin,
    C,
    { name: 'Synthetic category', status: 'ACTIVE' },
    key(category),
  );
  const [service, alternate] = await Promise.all([
    saveCatalogEntry(admin, H, serviceInput),
    saveCatalogEntry(admin, H, {
      ...serviceInput,
      name: 'Synthetic other service',
    }),
  ]);
  assert.match(service.serviceId, /^MH-S-\d{6,}$/);
  assert.notEqual(service.serviceId, alternate.serviceId);
  await assert.rejects(
    setCatalogArchive(admin, C, key(category), true, reason),
    { code: 'CONFLICT' },
  );
  assert.equal(await publicServiceProjection(key(service)), null);
  await setPublication(admin, H, key(service), true);
  assert.equal(
    (await publicServiceProjection(key(service))).durationMinutes,
    30,
  );
  assert.equal(
    (await publicServiceProjection(key(service))).serviceId,
    undefined,
  );

  const assign = (profile = one, entry = service) =>
    assignDoctorService(admin, key(profile), key(entry));
  await assert.rejects(assign(pending), { code: 'CATALOG_UNAVAILABLE' });
  await assert.rejects(assignDoctorService(doctor, doctorId, key(service)), {
    code: 'ACCESS_DENIED',
  });
  const assignments = await Promise.allSettled([assign(), assign()]);
  assert.equal(
    assignments.filter(({ status }) => status === 'fulfilled').length,
    1,
  );
  assert.equal(
    assignments.find(({ status }) => status === 'rejected').reason.code,
    'CONFLICT',
  );
  const assignment = assignments.find(
    ({ status }) => status === 'fulfilled',
  ).value;
  await assign(one, alternate);
  await assign(concurrent);
  const eligible = () => isServiceDeliveryEligible(doctorId, key(service));
  assert.equal(await eligible(), true);
  const doctorScope = () =>
    authorizeDoctor(doctor.principal, patientProfile.id, 'READ_CLINICAL', null);
  await assert.rejects(doctorScope());
  const revoked = await CareGrant.create({
    ...grantData,
    doctorId: one.id,
    revokedAt: new Date(),
    revokedReason: reason,
  });
  const grantSnapshot = await CareGrant.findById(revoked._id).lean();
  for (const status of ['UNAVAILABLE', 'INACTIVE']) {
    await setOperationalStatus(admin, doctorId, status);
    assert.equal(await eligible(), false);
    await assert.rejects(assign(), { code: 'CATALOG_UNAVAILABLE' });
  }
  await setOperationalStatus(admin, doctorId, 'ACTIVE');
  await User.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(doctor.principal.userId) },
    { $set: { status: 'SUSPENDED' } },
  );
  assert.equal(await eligible(), false);
  await assert.rejects(assign(), { code: 'CATALOG_UNAVAILABLE' });
  await User.collection.updateOne(
    { _id: new mongoose.Types.ObjectId(doctor.principal.userId) },
    { $set: { status: 'ACTIVE' } },
  );
  assert.equal(await eligible(), true);
  await saveCatalogEntry(
    admin,
    H,
    { ...serviceInput, status: 'INACTIVE' },
    key(service),
  );
  assert.equal(await eligible(), false);
  await saveCatalogEntry(admin, H, serviceInput, key(service));

  await deactivateAssignment(admin, key(assignment));
  assert.equal(await eligible(), false);
  await setCatalogArchive(admin, A, key(assignment), true, reason);
  assert.equal(
    (await setCatalogArchive(admin, A, key(assignment), false, reason)).status,
    'INACTIVE',
  );
  const replacement = await assign();
  await setCatalogArchive(admin, H, key(service), true, reason);
  assert.equal(await eligible(), false);
  const restored = await setCatalogArchive(
    admin,
    H,
    key(service),
    false,
    reason,
  );
  assert.equal(restored.serviceId, service.serviceId);
  assert.equal(restored.status, 'INACTIVE');
  assert.equal(
    (await getCatalogEntry(admin, A, key(replacement))).status,
    'INACTIVE',
  );
  await saveCatalogEntry(admin, H, serviceInput, key(service));
  await assign();
  await setCatalogArchive(admin, D, doctorId, true, reason);
  const restoredDoctor = await setCatalogArchive(
    admin,
    D,
    doctorId,
    false,
    reason,
  );
  assert.equal(restoredDoctor.doctorId, one.doctorId);
  assert.equal(restoredDoctor.operationalStatus, 'INACTIVE');
  assert.equal(restoredDoctor.verificationStatus, 'UNVERIFIED');
  assert.equal(await eligible(), false);
  assert.equal(await CareGrant.countDocuments(), 2);
  assert.deepEqual(await CareGrant.findById(revoked._id).lean(), grantSnapshot);
  await assert.rejects(doctorScope());
  assert.equal(String(await legacyScope()), legacyProfile.id);
  assert.equal(await ClinicalRecord.countDocuments(), 0);

  const audit = await AuditLog.find().lean();
  assert(!JSON.stringify(audit).includes(marker));
  assert(!JSON.stringify(audit).includes('Synthetic restricted note'));
  for (const eventType of [
    'CATALOG_LICENSE_VERIFIED',
    'CATALOG_ARCHIVED',
    'CATALOG_RESTORED',
    'CATALOG_ACCESS_DENIED',
  ])
    assert(
      audit.some(
        (row) =>
          row.eventType === eventType && row.metadata.role && row.requestId,
      ),
    );
  console.log(
    'Catalog integration passed: legacy profile completion, concurrent uniqueness, MFA authorization, license review, classifications, safe publication, assignments, archive/restore and confidentiality.',
  );
} finally {
  assert.equal(mongoose.connection.name, dbName);
  assert(dbName.startsWith('manito_catalog_test_'));
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
