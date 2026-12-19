import assert from 'node:assert/strict';
import {
  AuditLog,
  GuardianRelationship,
  PatientProfile,
  User,
} from '../src/auth/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { reportingPeriod } from '../src/reporting/calendar.js';
import { registry } from '../src/reporting/metrics.js';
import {
  creationQualityPipeline,
  demographicIds,
  demographicPlan,
  evaluateDemographicPartition,
  geographicCatalog,
} from '../src/reporting/patient-reports.js';
import { metricPipeline } from '../src/reporting/service.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { browserOrigin, withRecordBrowser } from './records.browser.js';

const root = '/admin/reporting/patients';
const requestPath = '/api/auth' + root;
const location = (region, province, municipality, barangay) => ({
  region,
  province,
  municipality,
  barangay,
  details: 'SYNTHETIC_PRIVATE_ADDRESS',
});
const townA = location('0500000000', '0500500000', '0500511000', '0500511001');
const townB = location('0500000000', '0500500000', '0500505000', '0500505001');
const city = location('1300000000', undefined, '1380600000', '1380601001');
const invalid = { ...townA, barangay: townB.barangay };
const firstOf = (date) => date.slice(0, 7) + '-01';
const closedMonth = (day) => {
  const endDate = shiftDay(firstOf(day), -1);
  return { startDate: firstOf(endDate), endDate, granularity: 'month' };
};
const midnight = (day) => new Date(day + 'T00:00:00+08:00');
const profileShape = (dateOfBirth, sex, registrationSource, address) => ({
  dateOfBirth,
  sex,
  registrationSource,
  address,
});
const expected = {
  patient_age_distribution: {
    age_0_4: 1,
    age_5_12: 1,
    age_13_17: 1,
    age_25_44: 2,
    age_60_plus: 1,
    unknown: 3,
  },
  patient_demographic_distribution: { female: 3, male: 1, unknown: 5 },
  patient_municipality_distribution: {
    '0500511000': 2,
    '0500505000': 1,
    1380600000: 2,
    unknown: 4,
  },
  patient_barangay_distribution: {
    '0500511001': 2,
    '0500505001': 1,
    1380601001: 2,
    unknown: 4,
  },
  patient_dependency_distribution: { dependent: 3, independent: 4, unknown: 2 },
};

function indexStats(plan) {
  const cursor = plan.stages?.[0]?.$cursor ?? plan;
  const stats = cursor.executionStats;
  assert(stats);
  const winning = JSON.stringify(cursor.queryPlanner.winningPlan);
  return {
    indexes: [
      ...new Set(
        Array.from(
          winning.matchAll(/"indexName":"([^"]+)"/g),
          ([, name]) => name,
        ),
      ),
    ],
    collectionScan: winning.includes('COLLSCAN'),
    keys: stats.totalKeysExamined,
    documents: stats.totalDocsExamined,
    rows: stats.nReturned,
    ms: stats.executionTimeMillis,
  };
}

export async function exercisePatientReporting(f) {
  const {
    admin,
    read,
    result,
    env,
    clock,
    setClock,
    profile,
    dependent,
    query,
    snapshot,
    mfaCookie,
    browserAuth,
    replace,
  } = f;
  const readRegistration = (period) =>
    read(admin, root + '/registrations').query(period);
  const readDemographic = (report) =>
    read(admin, root + '/demographics').query({ report });
  const month = closedMonth(manilaDate(new Date(clock())));
  const smallMonth = closedMonth(month.startDate);
  const emptyMonth = closedMonth(smallMonth.startDate);
  const createdAt = midnight(month.startDate);
  await PatientProfile.collection.updateOne(
    { _id: profile._id },
    {
      $set: profileShape('1994-03-17', 'FEMALE', 'ONLINE_SELF', townA),
    },
  );
  await PatientProfile.collection.updateOne(
    { _id: dependent._id },
    {
      $set: profileShape('2022-01-04', 'UNKNOWN', 'GUARDIAN_ASSISTED', city),
    },
  );
  const sample = [
    profileShape('2021-12-15', 'MALE', 'ONLINE_SELF', townA),
    profileShape('2008-12-16', 'FEMALE', 'GUARDIAN_ASSISTED', townB),
    profileShape(
      '2000-02-29',
      'SYNTHETIC_PRIVATE_SEX',
      'GUARDIAN_ASSISTED',
      invalid,
    ),
    { dateOfBirth: '2025-02-30', registrationSource: 'ONLINE_SELF' },
    { dateOfBirth: '2099-01-01', sex: 'UNKNOWN' },
    profileShape('1966-12-15', 'FEMALE', 'ONLINE_SELF', city),
  ];
  const inserts = await PatientProfile.collection.insertMany([
    ...sample.map((row) => ({
      ...row,
      status: 'ACTIVE',
      createdAt,
      firstName: 'SYNTHETIC_PRIVATE',
    })),
    {
      status: 'ARCHIVED',
      archivedAt: createdAt,
      createdAt: midnight(smallMonth.startDate),
    },
    {
      status: 'ARCHIVED',
      archivedAt: createdAt,
      createdAt: midnight(smallMonth.endDate),
    },
    { status: 'ARCHIVED', archivedAt: createdAt, createdAt: [createdAt] },
    { status: 'ARCHIVED', archivedAt: createdAt, createdAt: 'INVALID_DATE' },
    {
      status: 'ARCHIVED',
      archivedAt: createdAt,
      createdAt: new Date('2099-01-01Z'),
    },
  ]);
  const creationAudit = (targetReference, occurredAt) => ({
    eventType: 'PATIENT_PROFILE_CREATED',
    resourceType: 'PATIENT_PROFILE',
    outcome: 'SUCCESS',
    targetReference,
    occurredAt,
  });
  await AuditLog.collection.insertMany([
    ...sample.map((_, index) =>
      creationAudit(inserts.insertedIds[index], createdAt),
    ),
    creationAudit(inserts.insertedIds[6], midnight(smallMonth.startDate)),
    creationAudit(inserts.insertedIds[7], midnight(smallMonth.endDate)),
    // A retry in a later month must not count an existing contributor a second time.
    creationAudit(inserts.insertedIds[6], createdAt),
  ]);
  const scope = reportingPeriod(month, new Date(clock()), env);
  const creation = registry.get('patient_profiles_registered');
  const lifecycleIndex = (
    await PatientProfile.collection.listIndexes().toArray()
  ).find(({ name }) => name === 'status_1_createdAt_-1');
  assert(lifecycleIndex);
  assert.deepEqual(Object.entries(lifecycleIndex.key), [
    ['status', 1],
    ['createdAt', -1],
  ]);
  assert(
    !lifecycleIndex.unique &&
      !lifecycleIndex.sparse &&
      !lifecycleIndex.partialFilterExpression,
  );
  assert.equal(lifecycleIndex.collation?.locale ?? 'simple', 'simple');
  const options = { allowDiskUse: false, maxTimeMS: 5000 };
  const explain = {};
  const checkPlan = async (name, pipeline, model = PatientProfile) =>
    (explain[name] = indexStats(
      await model.collection
        .aggregate(pipeline, options)
        .explain('executionStats'),
    ));
  await checkPlan(
    'population',
    metricPipeline(registry.get('patient_profiles_total')),
  );
  await checkPlan(
    'registration',
    metricPipeline(creation, scope, 'month'),
    creation.model,
  );
  const places = await geographicCatalog();
  for (const id of demographicIds) {
    const plan = demographicPlan(id, '2026-12-15', places, 100);
    if (!plan) {
      assert(
        id === 'patient_municipality_distribution' ||
          id === 'patient_barangay_distribution',
      );
      continue;
    }
    const rows = await PatientProfile.aggregate(plan.pipeline).option(options);
    await checkPlan(id, plan.pipeline);
    if (id === 'patient_demographic_data_quality') {
      assert.deepEqual(rows[0], {
        _id: null,
        population: 9,
        birth_missing: 1,
        birth_invalid: 1,
        birth_future: 1,
        sex_missing: 2,
        sex_unknown: 2,
        sex_unrecognized: 1,
        geography_missing: 5,
        geography_inconsistent: 2,
        dependency_unknown: 2,
      });
    } else {
      assert.deepEqual(
        Object.fromEntries(rows.map(({ _id, value }) => [_id, value])),
        expected[id],
      );
      const partition = evaluateDemographicPartition(plan.categories, rows, 5);
      assert.equal(partition.availability, 'suppressed');
      assert.equal(partition.total, null);
      assert(
        partition.cells.every(
          (cell) => cell.value === null && cell.percentage === null,
        ),
      );
    }
  }
  const leapBirth = { _id: inserts.insertedIds[0] };
  try {
    const agePlan = demographicPlan(
      'patient_age_distribution',
      '2026-12-15',
      [],
      100,
    );
    for (const [age, key] of [
      [0, 'age_0_4'],
      [4, 'age_0_4'],
      [5, 'age_5_12'],
      [12, 'age_5_12'],
      [13, 'age_13_17'],
      [17, 'age_13_17'],
      [18, 'age_18_24'],
      [24, 'age_18_24'],
      [25, 'age_25_44'],
      [44, 'age_25_44'],
      [45, 'age_45_59'],
      [59, 'age_45_59'],
      [60, 'age_60_plus'],
      [120, 'age_60_plus'],
    ]) {
      await PatientProfile.collection.updateOne(leapBirth, {
        $set: { dateOfBirth: String(2026 - age) + '-12-15' },
      });
      assert.deepEqual(
        await PatientProfile.aggregate([
          { $match: leapBirth },
          ...agePlan.pipeline,
        ]),
        [{ _id: key, value: 1 }],
      );
    }
    await PatientProfile.collection.updateOne(leapBirth, {
      $set: { dateOfBirth: '2020-02-29' },
    });
    for (const [date, key] of [
      ['2025-02-28', 'age_0_4'],
      ['2025-03-01', 'age_5_12'],
      ['2024-02-29', 'age_0_4'],
    ]) {
      const plan = demographicPlan('patient_age_distribution', date, [], 100);
      assert.deepEqual(
        await PatientProfile.aggregate([
          { $match: leapBirth },
          ...plan.pipeline,
        ]),
        [{ _id: key, value: 1 }],
      );
    }
  } finally {
    await PatientProfile.collection.updateOne(leapBirth, {
      $set: { dateOfBirth: sample[0].dateOfBirth },
    });
  }

  const quality = await PatientProfile.aggregate(
    creationQualityPipeline(new Date(clock())),
  ).option(options);
  assert.deepEqual(
    Object.fromEntries(quality.map(({ _id, value }) => [_id, value])),
    {
      dated: 12,
      missing: 1,
      malformed: 2,
      future: 1,
    },
  );
  const before = await snapshot();
  const available = result(await readRegistration(month));
  assert.equal(available.result, 6);
  assert.equal(available.buckets[0].value, 6);
  const base = result(await query(['patient_profiles_registered'], month))
    .results[0];
  assert.equal(base.definitionVersion, 3);
  assert.equal(available.definitionVersion, 2);
  assert.equal(base.result.value, 6);
  assert.deepEqual(base.buckets, available.buckets);
  assert.equal(
    result(await readRegistration(smallMonth)).availability,
    'suppressed',
  );
  assert.equal(result(await readRegistration(emptyMonth)).result, 0);
  for (const input of [
    { ...month, startDate: shiftDay(month.startDate, 1) },
    { ...month, endDate: shiftDay(month.endDate, -1) },
    { ...month, granularity: 'week' },
    { ...month, granularity: 'day' },
    { ...month, startDate: smallMonth.startDate },
  ]) {
    const response = result(await readRegistration(input));
    assert.equal(response.availability, 'unavailable');
    assert.equal(response.result, null);
    assert(response.buckets.every((row) => row.value === null));
  }
  const legacyOverlap = result(
    await query(['patient_profiles_registered'], {
      ...month,
      startDate: smallMonth.startDate,
    }),
  ).results[0];
  assert.equal(legacyOverlap.result.value, null);
  assert.equal(legacyOverlap.result.reason, 'CANONICAL_CLOSED_MONTH_REQUIRED');
  for (const id of demographicIds) {
    setClock(clock() + 61_000);
    const response = await readDemographic(id);
    assert.equal(response.headers['cache-control'], 'no-store');
    const data = result(response);
    assert.equal(data.availability, 'unavailable');
    assert.equal(data.denominator.count, null);
    assert(
      data.categories.every(
        (row) => row.count === null && row.percentage === null,
      ),
    );
    assert.doesNotMatch(
      JSON.stringify(data),
      /SYNTHETIC_PRIVATE|possibly|birth_invalid|province-a|dateOfBirth/,
    );
  }
  assert.deepEqual(await snapshot(), before);

  setClock(clock() + 61_000);
  let intervening;
  await replace(
    AuditLog,
    'aggregate',
    (original) =>
      function (...args) {
        const aggregate = original.apply(this, args);
        const execute = aggregate.exec.bind(aggregate);
        aggregate.exec = async () => {
          const rows = await execute();
          intervening = await PatientProfile.collection.insertOne({
            status: 'ACTIVE',
            createdAt,
          });
          return rows;
        };
        return aggregate;
      },
    async () => {
      assert.equal(result(await readRegistration(month)).result, 6);
    },
  );
  assert(intervening);
  const correctedProfile = { _id: inserts.insertedIds[0] };
  try {
    // A late import and a correction to the mutable profile do not change the closed cohort.
    await PatientProfile.collection.updateOne(correctedProfile, {
      $set: { createdAt: midnight(smallMonth.endDate) },
    });
    assert.equal(result(await readRegistration(month)).result, 6);
    assert.equal(
      result(await readRegistration(smallMonth)).availability,
      'suppressed',
    );
    assert.equal(
      result(await query(['patient_profiles_registered'], month)).results[0]
        .result.value,
      6,
    );
  } finally {
    await PatientProfile.collection.updateOne(correctedProfile, {
      $set: { createdAt },
    });
    await PatientProfile.collection.deleteOne({ _id: intervening.insertedId });
  }

  const dimension = 'patient_age_distribution';
  const initial = result(await readDemographic(dimension));
  const filter = { _id: inserts.insertedIds[0] };
  await PatientProfile.collection.updateOne(filter, {
    $set: { status: 'ARCHIVED', archivedAt: new Date(clock()) },
  });
  assert.equal(result(await readRegistration(month)).result, 6);
  assert.equal(
    result(await query(['patient_profiles_total'])).results[0].result.value,
    8,
  );
  const later = result(await readDemographic(dimension));
  assert.deepEqual(initial, later);
  await PatientProfile.collection.updateOne(filter, {
    $set: { status: 'ACTIVE' },
    $unset: { archivedAt: '' },
  });
  assert.equal(result(await readRegistration(month)).result, 6);
  assert.equal(
    result(await query(['patient_profiles_total'])).results[0].result.value,
    9,
  );

  setClock(clock() + 61_000);
  const syntheticAccount = await User.collection.insertOne({
    role: 'PATIENT',
    status: 'SUSPENDED',
  });
  await PatientProfile.collection.updateOne(filter, {
    $set: { accountId: syntheticAccount.insertedId },
  });
  await GuardianRelationship.collection.updateMany(
    { dependentPatientProfileId: dependent._id },
    {
      $set: { status: 'REVOKED' },
    },
  );
  const dependency = demographicPlan(
    'patient_dependency_distribution',
    '2026-12-15',
    [],
    100,
  );
  assert.deepEqual(
    Object.fromEntries(
      (await PatientProfile.aggregate(dependency.pipeline)).map(
        ({ _id, value }) => [_id, value],
      ),
    ),
    expected.patient_dependency_distribution,
  );
  const minor = { _id: inserts.insertedIds[1] };
  await PatientProfile.collection.updateOne(minor, {
    $unset: { registrationSource: '' },
  });
  try {
    assert.deepEqual(
      await PatientProfile.aggregate([
        { $match: minor },
        ...dependency.pipeline,
      ]),
      [{ _id: 'unknown', value: 1 }],
    );
  } finally {
    await PatientProfile.collection.updateOne(minor, {
      $set: { registrationSource: 'GUARDIAN_ASSISTED' },
    });
  }
  assert.equal(
    result(await query(['patient_profiles_total'])).results[0].result.value,
    9,
  );
  assert.equal(result(await readRegistration(month)).result, 6);

  const last = await AuditLog.findOne({
    eventType: 'REPORTING_ACCESSED',
    'reportingAccess.operation': 'PATIENT_REPORT',
  })
    .select('actorAccountId outcome reportingAccess')
    .sort({ _id: -1 })
    .lean();
  assert(last.actorAccountId);
  assert.deepEqual(Object.keys(last.reportingAccess).sort(), [
    'endDate',
    'granularity',
    'metrics',
    'operation',
    'startDate',
  ]);
  assert.doesNotMatch(
    JSON.stringify(last),
    /"count"|"denominator"|SYNTHETIC_PRIVATE/,
  );
  const timezones = [];
  if (browserAuth) {
    setClock(clock() + 61_000);
    await withRecordBrowser(browserAuth, async (browser) => {
      const outputs = [];
      for (const timezoneId of ['Asia/Manila', 'America/Los_Angeles']) {
        const context = await browser.newContext({ timezoneId });
        try {
          const [name, value] = mfaCookie.split('=', 2);
          await context.addCookies([{ name, value, url: browserOrigin }]);
          const page = await context.newPage();
          await page.goto(browserOrigin + '/login');
          assert.equal(
            await page.evaluate(
              () => Intl.DateTimeFormat().resolvedOptions().timeZone,
            ),
            timezoneId,
          );
          const data = await page.evaluate(
            async ({ path, month }) => {
              const registration = new URLSearchParams(month);
              const responses = await Promise.all([
                fetch(path + '/registrations?' + registration),
                fetch(path + '/demographics?report=patient_age_distribution'),
              ]);
              return Promise.all(
                responses.map(async (response) => ({
                  status: response.status,
                  body: await response.json(),
                })),
              );
            },
            { path: requestPath, month },
          );
          assert(data.every(({ status }) => status === 200));
          outputs.push(data);
          timezones.push(timezoneId);
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(outputs[0], outputs[1]);
    });
  }
  return {
    registration: { available: 6, suppressed: null, empty: 0 },
    population: 9,
    dimensions: Object.keys(expected).length + 1,
    explain,
    timezones,
  };
}
