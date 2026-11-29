import { randomUUID } from 'node:crypto';
import { PatientProfile } from '../auth/models.js';
import { matchFields, patientIdPattern } from './fields.js';
import { allocatePatientId, patientAudit } from './identity.js';
import { patientRecordModels } from './models.js';

export async function inspectPatientMigration(db) {
  const profiles = db.collection('patients');
  const report = {
    profiles: 0,
    requiringMigration: 0,
    missingIdentifiers: 0,
    invalidIdentifiers: 0,
    duplicateIdentifiers: 0,
    invalidReferences: 0,
    duplicateAccountLinks: 0,
    searchKeysNeedingUpdate: 0,
    invalidSearchNames: 0,
    missingStatus: 0,
    missingVersions: 0,
    highestSequence: 0,
  };
  const cursor = profiles.aggregate([
    {
      $lookup: {
        from: 'users',
        localField: 'accountId',
        foreignField: '_id',
        as: 'owners',
        pipeline: [{ $match: { role: 'PATIENT' } }, { $project: { _id: 1 } }],
      },
    },
    {
      $project: {
        patientId: 1,
        accountId: 1,
        firstName: 1,
        lastName: 1,
        matchFirst: 1,
        matchLast: 1,
        matchMiddle: 1,
        matchFull: 1,
        matchShort: 1,
        middleName: 1,
        suffix: 1,
        status: 1,
        recordVersion: 1,
        validOwner: {
          $and: [
            { $eq: [{ $type: '$accountId' }, 'objectId'] },
            { $gt: [{ $size: '$owners' }, 0] },
          ],
        },
      },
    },
  ]);
  for await (const row of cursor) {
    report.profiles++;
    const missingId = row.patientId === undefined;
    const numeric =
      typeof row.patientId === 'string' ? Number(row.patientId.slice(3)) : NaN;
    const validId =
      !missingId &&
      patientIdPattern.test(row.patientId) &&
      Number.isSafeInteger(numeric) &&
      numeric > 0;
    if (validId)
      report.highestSequence = Math.max(numeric, report.highestSequence);
    if (missingId) report.missingIdentifiers++;
    else if (!validId) report.invalidIdentifiers++;
    if (row.accountId !== undefined && !row.validOwner)
      report.invalidReferences++;
    const validNames =
      typeof row.firstName === 'string' && typeof row.lastName === 'string';
    if (!validNames) report.invalidSearchNames++;
    const keys = validNames ? matchFields(row) : {};
    const missingKeys =
      validNames && Object.keys(keys).some((key) => keys[key] !== row[key]);
    if (missingKeys) report.searchKeysNeedingUpdate++;
    if (row.status === undefined) report.missingStatus++;
    if (row.recordVersion === undefined) report.missingVersions++;
    if (
      missingId ||
      missingKeys ||
      row.status === undefined ||
      row.recordVersion === undefined
    )
      report.requiringMigration++;
  }
  for (const [field, type, key] of [
    ['patientId', 'string', 'duplicateIdentifiers'],
    ['accountId', 'objectId', 'duplicateAccountLinks'],
  ]) {
    const [row] = await profiles
      .aggregate(
        [
          { $match: { [field]: { $type: type } } },
          { $group: { _id: '$' + field, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
          { $count: 'groups' },
        ],
        { allowDiskUse: true },
      )
      .toArray();
    report[key] = row?.groups ?? 0;
  }
  report.conflicts =
    report.invalidIdentifiers +
    report.duplicateIdentifiers +
    report.invalidReferences +
    report.duplicateAccountLinks +
    report.invalidSearchNames;
  return report;
}

export async function applyPatientMigration(connection) {
  const { db } = connection;
  const report = await inspectPatientMigration(db);
  if (report.conflicts)
    throw new Error('Patient migration conflicts require review');
  for (const model of [PatientProfile, ...patientRecordModels])
    await model.createIndexes();
  await db
    .collection('patient_counters')
    .updateOne(
      { _id: 'patient' },
      { $max: { sequence: report.highestSequence } },
      { upsert: true },
    );
  const profiles = db.collection('patients');
  const requestId = randomUUID();
  let updated = 0;
  for await (const row of profiles.find(
    {},
    {
      projection: {
        patientId: 1,
        firstName: 1,
        lastName: 1,
        matchFirst: 1,
        matchLast: 1,
        matchMiddle: 1,
        matchFull: 1,
        matchShort: 1,
        middleName: 1,
        suffix: 1,
        status: 1,
        recordVersion: 1,
      },
    },
  )) {
    const keys = matchFields(row);
    const patch = {};
    const filter = {
      _id: row._id,
      firstName: row.firstName,
      lastName: row.lastName,
      middleName: row.middleName ?? null,
      suffix: row.suffix ?? null,
    };
    if (Object.keys(keys).some((key) => keys[key] !== row[key]))
      Object.assign(patch, keys);
    for (const [field, value] of Object.entries({
      status: 'ACTIVE',
      recordVersion: 0,
    })) {
      if (row[field] !== undefined) continue;
      patch[field] = value;
      filter[field] = { $exists: false };
    }
    if (row.patientId === undefined) {
      patch.patientId = await allocatePatientId(db);
      filter.patientId = { $exists: false };
    }
    if (!Object.keys(patch).length) continue;
    updated += await connection.transaction(async (session) => {
      const result = await profiles.updateOne(
        filter,
        { $set: patch },
        { session },
      );
      if (result.modifiedCount && patch.patientId)
        await patientAudit('IDENTIFIER_ASSIGNED', 'PATIENT_PROFILE', row._id, {
          requestId,
          session,
        });
      return result.modifiedCount;
    });
  }
  return { updated };
}
