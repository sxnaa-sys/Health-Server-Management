import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { AuditLog, DoctorProfile, User } from '../src/auth/models.js';
import { DoctorService, HealthcareService } from '../src/catalog/models.js';
import { ScheduleException, WeeklySchedule } from '../src/scheduling/models.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { installScheduleIndexes } from '../src/scheduling/indexes.js';
import { AvailabilityRequest } from '../src/service-access/requests.js';

const ordered = (responses) => responses.map(({ status }) => status).sort();
const reason = { reason: 'OTHER', confirmed: true };

export async function verifyPhase5Races(fixture) {
  const {
    data,
    doctorId,
    physician,
    read,
    write,
    decide,
    submit,
    revision,
    days,
    schedule,
    requests,
    own,
    adminDoctor,
    profile,
    publishDoctor,
    doctors,
    docReference,
    servicePath,
    serviceVersion,
    serviceId,
    services,
    serviceRef,
    serviceFields,
    patient,
    initialDate,
    reauthenticate,
  } = fixture;
  const calendar = (value) => read(schedule + '/calendar?from=' + value);
  const proposal = async (offset, interval = { start: 480, end: 540 }) => ({
    type: 'PARTIAL_DAY',
    from: shiftDay(initialDate, offset),
    interval,
    reason: 'UNAVAILABLE',
    confirmed: true,
    revision: await revision(),
  });
  const getRequest = (id) => AvailabilityRequest.findById(id).lean();
  const rowAt = (from) => ScheduleException.find({ doctorId, from }).lean();

  const overlap = await proposal(27);
  const submitted = await Promise.all([
    submit(overlap),
    submit({ ...overlap, interval: { start: 500, end: 560 } }),
  ]);
  assert.deepEqual(ordered(submitted), [200, 409]);
  assert.equal(
    await AvailabilityRequest.countDocuments({ doctorId, from: overlap.from }),
    1,
  );
  const overlappingId = submitted.find(({ status }) => status === 200).body.data
    .id;
  data(
    await write(
      requests + '/' + overlappingId + '/withdraw',
      { version: 0, confirmed: true },
      physician.agent,
    ),
  );

  const denial = await proposal(28);
  const rejection = data(await submit(denial));
  const choices = await Promise.all([
    decide(rejection.id, 'approve', 0),
    decide(rejection.id, 'reject', 0, { reason: 'OTHER' }),
  ]);
  assert.deepEqual(ordered(choices), [200, 409]);
  const approved = choices[0].status === 200;
  const result = await getRequest(rejection.id);
  assert.equal(result.status, approved ? 'APPROVED' : 'REJECTED');
  assert.equal((await rowAt(denial.from)).length, Number(approved));
  if (approved)
    assert.deepEqual((await rowAt(denial.from))[0].interval, denial.interval);

  const proposed = await proposal(29);
  const contested = data(await submit(proposed));
  const current = data(await read(schedule + '/weekly')).rows.find(
    (row) => row.state === 'CURRENT',
  );
  const successor = shiftDay(initialDate, 60);
  const weekly = await Promise.all([
    decide(contested.id, 'approve', 0),
    write(schedule + '/weekly', {
      from: successor,
      until: null,
      revision: proposed.revision,
      confirmed: true,
      days,
      replaces: { id: current._id, version: current.__v },
    }),
  ]);
  assert.deepEqual(ordered(weekly), [200, 409]);
  assert.equal(
    await WeeklySchedule.countDocuments({ doctorId, from: successor }),
    Number(weekly[1].status === 200),
  );
  assert.equal(
    (await rowAt(proposed.from)).length,
    Number(weekly[0].status === 200),
  );
  assert.equal(
    (await getRequest(contested.id)).status,
    weekly[0].status === 200 ? 'APPROVED' : 'PENDING',
  );

  const exception = await proposal(30);
  const exceptionRequest = data(await submit(exception));
  const exceptions = await Promise.all([
    decide(exceptionRequest.id, 'approve', 0),
    write(schedule + '/exceptions', {
      ...exception,
      interval: { start: 540, end: 600 },
    }),
  ]);
  assert.deepEqual(ordered(exceptions), [200, 409]);
  assert.equal((await rowAt(exception.from)).length, 1);
  assert.deepEqual(
    (await rowAt(exception.from))[0].interval,
    exceptions[0].status === 200
      ? exception.interval
      : { start: 540, end: 600 },
  );
  assert.equal(
    (await getRequest(exceptionRequest.id)).status,
    exceptions[0].status === 200 ? 'APPROVED' : 'PENDING',
  );

  const rollback = await proposal(31);
  const rollbackRequest = data(await submit(rollback));
  const original = AuditLog.create;
  const attempts = {
    beforeSchedule: 0,
    scheduleAudit: 0,
    commit: 0,
    transient: 0,
  };
  const approval = () => decide(rollbackRequest.id, 'approve', 0);
  await WeeklySchedule.collection.dropIndex('doctorId_1_from_-1__id_1');
  try {
    const blocked = await approval();
    assert.equal(blocked.status, 503);
    assert.equal(blocked.body.error.code, 'SCHEDULE_INDEXES_REQUIRED');
    assert.equal((await getRequest(rollbackRequest.id)).status, 'PENDING');
    assert.equal(await revision(), rollback.revision);
  } finally {
    await installScheduleIndexes(mongoose.connection.db);
  }
  try {
    const originalSave = AvailabilityRequest.prototype.save;
    AvailabilityRequest.prototype.save = function (options) {
      if (
        this.id === rollbackRequest.id &&
        this.status === 'APPROVED' &&
        !this.resultId &&
        attempts.beforeSchedule++ === 0
      )
        throw new Error('Synthetic failure before schedule mutation');
      return originalSave.call(this, options);
    };
    try {
      assert.equal((await approval()).status, 500);
    } finally {
      AvailabilityRequest.prototype.save = originalSave;
    }

    AuditLog.create = function (...args) {
      if (
        args[0][0].eventType === 'SCHEDULE_EXCEPTION_CREATED' &&
        attempts.scheduleAudit++ === 0
      )
        throw new Error('Synthetic schedule audit failure');
      return original.apply(this, args);
    };
    assert.equal((await approval()).status, 500);

    AuditLog.create = function (...args) {
      if (
        args[0][0].eventType === 'AVAILABILITY_APPROVED' &&
        attempts.commit++ === 0
      ) {
        const session = args[1].session;
        // Abort this synthetic transaction at commit entry, before any commit reaches MongoDB.
        session.commitTransaction = async function () {
          await this.abortTransaction();
          throw new Error('Synthetic commit failure');
        };
      }
      return original.apply(this, args);
    };
    assert.equal((await approval()).status, 500);
    assert.equal((await getRequest(rollbackRequest.id)).status, 'PENDING');
    assert.equal((await rowAt(rollback.from)).length, 0);
    assert.equal(await revision(), rollback.revision);
    assert.equal(
      await AuditLog.countDocuments({
        targetReference: rollbackRequest.id,
        eventType: 'AVAILABILITY_APPROVED',
      }),
      0,
    );

    AuditLog.create = function (...args) {
      if (
        args[0][0].eventType === 'AVAILABILITY_APPROVED' &&
        attempts.transient++ === 0
      ) {
        const error = new mongoose.mongo.MongoServerError({
          message: 'Synthetic retryable transaction failure',
        });
        error.addErrorLabel('TransientTransactionError');
        throw error;
      }
      return original.apply(this, args);
    };
    data(await approval());
  } finally {
    AuditLog.create = original;
  }
  assert.equal(attempts.transient, 2);
  assert.equal(await revision(), rollback.revision + 1);
  const [written] = await rowAt(rollback.from);
  assert.deepEqual(written.interval, rollback.interval);
  const applied = await getRequest(rollbackRequest.id);
  assert.equal(String(applied.resultId), String(written._id));
  const approvalAudit = await AuditLog.findOne({
    targetReference: applied._id,
    eventType: 'AVAILABILITY_APPROVED',
  }).lean();
  const scheduleAudit = await AuditLog.findOne({
    targetReference: doctorId,
    scheduleRecordId: written._id,
    eventType: 'SCHEDULE_EXCEPTION_CREATED',
  }).lean();
  assert.equal(String(approvalAudit.actorAccountId), String(applied.decidedBy));
  assert.equal(approvalAudit.requestId, scheduleAudit.requestId);
  assert(approvalAudit.occurredAt instanceof Date);
  assert.equal(
    await AuditLog.countDocuments({
      targetReference: applied._id,
      eventType: 'AVAILABILITY_APPROVED',
    }),
    1,
  );

  const preview = data(await read(adminDoctor + '/preview'));
  const biography = 'Synthetic unreviewed racing biography';
  const colleague = await Promise.all([
    write(adminDoctor + '/publication', {
      published: true,
      version: preview.version,
      token: preview.token,
      confirmed: true,
    }),
    write(own, { biography, version: preview.version }, physician.agent),
  ]);
  assert.deepEqual(ordered(colleague), [200, 409]);
  const profileResult = await read(doctors + '/' + docReference, patient);
  assert.equal(profileResult.status, colleague[0].status === 200 ? 200 : 404);
  assert(!JSON.stringify(profileResult.body).includes(biography));

  const savedVersion = await serviceVersion();
  const changedService = 'Synthetic unreviewed racing service';
  const serviceRace = await Promise.all([
    write(servicePath + '/publication', {
      version: savedVersion,
      confirmed: true,
      published: true,
      categoryVersion: 0,
    }),
    write(servicePath, {
      version: savedVersion,
      details: { ...serviceFields, name: changedService },
    }),
  ]);
  assert.deepEqual(ordered(serviceRace), [200, 409]);
  const serviceResult = await read(services + '/' + serviceRef, patient);
  assert.equal(serviceResult.status, serviceRace[0].status === 200 ? 200 : 404);
  assert(!JSON.stringify(serviceResult.body).includes(changedService));

  const queued = await proposal(32);
  const suspendRequest = data(await submit(queued));
  const accountRace = await Promise.all([
    decide(suspendRequest.id, 'approve', 0),
    write('/staff/accounts/suspend', {
      id: physician.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
  ]);
  assert.equal(accountRace[1].status, 204);
  assert([200, 409].includes(accountRace[0].status));
  assert.equal((await User.findById(physician.id)).status, 'SUSPENDED');
  assert.equal(
    (await rowAt(queued.from)).length,
    Number(accountRace[0].status === 200),
  );
  assert.deepEqual(data(await calendar(queued.from)).dates[0].usable, []);
  await read('/me', physician.agent).expect(401);
  await read(doctors + '/' + docReference, patient).expect(404);
  data(
    await write('/staff/accounts/reactivate', {
      id: physician.id,
      reason: 'ACCESS_REVIEW',
      confirmed: true,
    }),
    204,
  );
  await reauthenticate();
  data(await publishDoctor());

  const specialtyId = (await profile()).primarySpecialtyId;
  const taxonomy = '/admin/specialties';
  const specialty = data(await read(taxonomy)).rows.find(
    ({ _id }) => _id === specialtyId,
  );
  data(
    await write(taxonomy + '/' + specialtyId, {
      version: specialty.version,
      details: { name: 'Synthetic specialty revision', status: 'ACTIVE' },
    }),
  );
  await read(doctors + '/' + docReference, patient).expect(404);
  assert.equal(data(await read(own, physician.agent)).published, false);
  let publicationAttempts = 0;
  try {
    AuditLog.create = function (...args) {
      const event = args[0][0];
      if (
        event.eventType === 'CATALOG_PUBLICATION_CHANGED' &&
        event.resourceType === 'DOCTOR_PROFILE' &&
        publicationAttempts++ === 0
      ) {
        const error = new mongoose.mongo.MongoServerError({
          message: 'Synthetic retryable publication',
        });
        error.addErrorLabel('TransientTransactionError');
        throw error;
      }
      return original.apply(this, args);
    };
    data(await publishDoctor());
  } finally {
    AuditLog.create = original;
  }
  assert.equal(publicationAttempts, 2);
  assert.equal(data(await read(own, physician.agent)).published, true);

  const assignmentVersion = await serviceVersion();
  const archivedService = await Promise.all([
    write(servicePath + '/assign', {
      ...reason,
      doctorId,
      version: assignmentVersion,
    }),
    write(servicePath + '/archive', { ...reason, version: assignmentVersion }),
  ]);
  assert.deepEqual(
    ordered(archivedService).map((status) => (status === 404 ? 409 : status)),
    [200, 409],
  );
  if (archivedService[1].status !== 200)
    data(
      await write(servicePath + '/archive', {
        ...reason,
        version: await serviceVersion(),
      }),
    );
  assert((await HealthcareService.findById(serviceId)).archivedAt);
  assert.equal(
    await DoctorService.countDocuments({
      doctorId,
      serviceId,
      status: 'ACTIVE',
    }),
    0,
  );
  data(
    await write(servicePath + '/restore', {
      ...reason,
      version: await serviceVersion(),
    }),
  );
  data(
    await write(servicePath + '/status', {
      ...reason,
      version: await serviceVersion(),
      status: 'ACTIVE',
    }),
  );

  const archiveProposal = await proposal(33);
  const archiveRequest = data(await submit(archiveProposal));
  const retained = await profile();
  const license = 'Synthetic replacement license after restoration';
  const doctorRace = await Promise.all([
    decide(archiveRequest.id, 'approve', 0),
    write(adminDoctor + '/archive', { ...reason, version: retained.version }),
    write(servicePath + '/assign', {
      ...reason,
      doctorId,
      version: await serviceVersion(),
    }),
  ]);
  assert(doctorRace.every(({ status }) => [200, 404, 409].includes(status)));
  if (doctorRace[1].status !== 200)
    data(
      await write(adminDoctor + '/archive', {
        ...reason,
        version: (await profile()).version,
      }),
    );
  assert((await DoctorProfile.findById(doctorId)).archivedAt);
  assert.equal(
    await DoctorService.countDocuments({
      doctorId,
      serviceId,
      status: 'ACTIVE',
    }),
    0,
  );
  assert.equal(
    (await rowAt(archiveProposal.from)).length,
    Number(doctorRace[0].status === 200),
  );
  assert.deepEqual(
    data(await calendar(archiveProposal.from)).dates[0].usable,
    [],
  );
  const archivedRevision = await revision();
  const restore = await Promise.all([
    write(adminDoctor + '/restore', {
      ...reason,
      version: (await profile()).version,
    }),
    write(schedule + '/review', {
      revision: archivedRevision,
      confirmed: true,
    }),
  ]);
  assert.deepEqual(ordered(restore), [200, 409]);
  assert.equal(
    (await DoctorProfile.findById(doctorId)).scheduleReviewRequired,
    true,
  );
  await read(doctors + '/' + docReference, patient).expect(404);

  const restored = await profile();
  const licenseRace = await Promise.all([
    write(adminDoctor + '/verification', {
      ...reason,
      version: restored.version,
      decision: { status: 'PENDING_REVIEW', notes: 'Synthetic review' },
    }),
    write(adminDoctor + '/profile', {
      version: restored.version,
      confirmLicenseChange: true,
      details: {
        displayName: restored.displayName,
        professionalTitle: restored.professionalTitle,
        primarySpecialtyId: restored.primarySpecialtyId,
        licenseNumber: license,
      },
    }),
  ]);
  assert.deepEqual(ordered(licenseRace), [200, 409]);
  const reviewed =
    await DoctorProfile.findById(doctorId).select('+licenseNumber');
  assert.equal(
    reviewed.verificationStatus,
    licenseRace[0].status === 200 ? 'PENDING_REVIEW' : 'UNVERIFIED',
  );
  assert.equal(
    reviewed.licenseNumber === license,
    licenseRace[1].status === 200,
  );
  console.log(
    'Phase 5 cross-module races passed: competing proposals and decisions, weekly and exception edits, rollback and retry, publication, suspension, archival, restoration and license review.',
  );
}
