import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { Appointment } from '../src/appointments/models.js';
import { AuditLog, DoctorProfile, User } from '../src/auth/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { DoctorService } from '../src/catalog/models.js';
import { ClinicalRecord } from '../src/patients/models.js';
import { reportingPeriod } from '../src/reporting/calendar.js';
import {
  calculateCapacity,
  calculateScheduleDay,
  reservationSourcePipeline,
  scheduleSourcePipeline,
} from '../src/reporting/doctor-capacity.js';
import { doctorProfilePipeline } from '../src/reporting/doctor-reports.js';
import {
  assignedWorkloadPipeline,
  calculateOutcomes,
  historicalOutcomesPipeline,
} from '../src/reporting/doctor-workload.js';
import { ScheduleException, WeeklySchedule } from '../src/scheduling/models.js';
import { shiftDay, weekdays } from '../src/scheduling/rules.js';
import { AvailabilityRequest } from '../src/service-access/requests.js';
import { browserOrigin, withRecordBrowser } from './records.browser.js';

const paths = {
  workload: '/admin/reporting/doctors/workload',
  availability: '/admin/reporting/doctors/availability',
  duration: '/admin/reporting/doctors/consultation-duration',
};
const id = () => new Types.ObjectId();
const hour = 60 * 60_000;
const minutes = 60_000;
const marker = 'SYNTHETIC_DOCTOR_REPORT_PRIVATE';
const threshold = 5;
const execute = (model, pipeline) =>
  model
    .aggregate(pipeline)
    .option({ maxTimeMS: 5000, allowDiskUse: false })
    .exec();
const queried = (day) => ({ startDate: day, endDate: day, granularity: 'day' });
const instant = (day, parts) =>
  new Date(+new Date(day + 'T00:00:00+08:00') + parts * minutes);
const fullWeek = (work, breaks = []) =>
  Object.fromEntries(weekdays.map((name) => [name, { work, breaks }]));
const stablePublic = ({ generatedAt, observationCutoff, ...payload }) => {
  assert(generatedAt && observationCutoff);
  assert.equal(payload.availability, 'unavailable');
  assert(
    payload.measures.every(
      ({ value, numerator, denominator }) =>
        value === null &&
        (numerator === null || numerator === undefined) &&
        (denominator === null || denominator === undefined),
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(payload),
    /SYNTHETIC_DOCTOR_REPORT_PRIVATE|MH-A-|MH-D-|exceptionNotes|doctorId|patientId/,
  );
  return payload;
};

export async function exerciseDoctorReporting(f) {
  const {
    admin,
    read,
    result,
    env,
    clock,
    advance,
    replace,
    doctor,
    service,
    browserAuth,
    refreshBrowserSession,
    snapshot,
  } = f;
  const reference = new Date(clock());
  const today = manilaDate(reference);
  const futureDay = shiftDay(today, 2);
  const historicalDay = shiftDay(today, -45);
  const future = reportingPeriod(queried(futureDay), reference, env, {
    allowFuture: true,
  });
  const history = reportingPeriod(queried(historicalDay), reference, env);
  const sources = Array.from({ length: 5 }, id);
  for (const [i, doctorId] of sources.entries()) {
    const accountId = id();
    await User.collection.insertOne({
      _id: accountId,
      role: 'DOCTOR',
      status: 'ACTIVE',
      mfaEnabled: true,
    });
    await DoctorProfile.collection.insertOne({
      _id: doctorId,
      accountId,
      doctorId: 'MH-D-98400' + i,
      displayName: marker,
      professionalTitle: 'Synthetic Doctor',
      primarySpecialtyId: doctor.primarySpecialtyId,
      licenseNumber: marker,
      operationalStatus: 'ACTIVE',
      verificationStatus: 'VERIFIED',
    });
    await WeeklySchedule.collection.insertMany([
      {
        doctorId,
        timezone: 'Asia/Manila',
        from: historicalDay,
        until: futureDay,
        days: fullWeek(
          [
            { start: 480, end: 720 },
            { start: 720, end: 1020 },
          ],
          [{ start: 720, end: 780 }],
        ),
        state: 'SUPERSEDED',
      },
      {
        doctorId,
        timezone: 'Asia/Manila',
        from: shiftDay(futureDay, 1),
        until: null,
        days: fullWeek([{ start: 480, end: 660 }]),
        state: 'CURRENT',
      },
    ]);
    await ScheduleException.collection.insertOne({
      doctorId,
      timezone: 'Asia/Manila',
      from: futureDay,
      until: futureDay,
      state: 'ACTIVE',
      type: 'PARTIAL_DAY',
      interval: { start: 840, end: 960 },
      notes: marker,
    });
  }
  await DoctorService.collection.insertOne({
    doctorId: sources[0],
    serviceId: service._id,
    status: 'ACTIVE',
    assignedBy: id(),
  });
  await DoctorService.collection.insertOne({
    doctorId: sources[0],
    serviceId: id(),
    status: 'ACTIVE',
    assignedBy: id(),
  });

  function appointment(i, doctorId, status, day, start, end) {
    return {
      _id: id(),
      appointmentId: 'MH-A-9840' + String(i).padStart(3, '0'),
      key: randomUUID(),
      requesterId: id(),
      patientId: id(),
      doctorId,
      serviceId: service._id,
      status,
      reason: marker,
      createdAt: instant(day, 120),
      scheduled: {
        date: day,
        start: instant(day, start),
        end: instant(day, end),
      },
      serviceSnapshot: {
        code: service.serviceId,
        name: service.name,
        duration: end - start,
        version: 0,
      },
    };
  }
  const reservations = sources.flatMap((doctorId, i) => [
    appointment(i * 3, doctorId, 'CONFIRMED', futureDay, 660, 810),
    appointment(i * 3 + 1, doctorId, 'IN_PROGRESS', futureDay, 960, 1020),
    {
      ...appointment(
        i * 3 + 2,
        doctorId,
        'PENDING_APPROVAL',
        futureDay,
        600,
        620,
      ),
      doctorId: undefined,
      preferredDoctorId: doctorId,
    },
  ]);
  await Appointment.collection.insertMany(reservations);

  await AvailabilityRequest.collection.insertOne({
    doctorId: sources[0],
    status: 'PENDING',
    from: futureDay,
    until: futureDay,
    type: 'FULL_DAY',
    notes: marker,
  });

  const currentDoctors = () =>
    execute(DoctorProfile, [
      { $match: { _id: { $in: sources } } },
      ...doctorProfilePipeline(false),
    ]);
  assert.equal((await currentDoctors()).length, 5);
  const readSources = async (scope, historic) => {
    const [schedules, exceptions] = await Promise.all([
      execute(WeeklySchedule, scheduleSourcePipeline(sources, scope, false)),
      execute(ScheduleException, scheduleSourcePipeline(sources, scope, true)),
    ]);
    const rows = historic
      ? []
      : await execute(Appointment, reservationSourcePipeline(sources, scope));
    return { schedules, exceptions, rows };
  };
  const source = await readSources(future, false);
  assert.equal(source.rows.length, 10);
  const forecast = calculateCapacity(
    await currentDoctors(),
    source.schedules,
    source.exceptions,
    source.rows,
    future,
    reference,
    false,
    threshold,
  );
  assert.equal(forecast.gross.value, 45 * hour);
  assert.equal(forecast.scheduledBreak.value, 5 * hour);
  assert.equal(forecast.net.value, 40 * hour);
  assert.equal(forecast.effective.value, 30 * hour);
  assert.equal(forecast.reserved.value, 1050 * minutes);
  assert.equal(forecast.reservedWorking.value, 750 * minutes);
  assert.equal(forecast.unreserved.value, 1050 * minutes);
  assert.equal(forecast.occupancyRate.value, 41.67);
  assert.equal(forecast.remaining.value, 1050 * minutes);
  const clipped = calculateCapacity(
    await currentDoctors(),
    source.schedules,
    source.exceptions,
    source.rows,
    future,
    instant(futureDay, 800),
    false,
    threshold,
  );
  assert.equal(clipped.remaining.value, 150 * minutes);
  const nextDay = shiftDay(futureDay, 1);
  const nextPeriod = reportingPeriod(queried(nextDay), reference, env, {
    allowFuture: true,
  });
  const nextSources = await readSources(nextPeriod, false);
  assert.equal(
    calculateCapacity(
      await currentDoctors(),
      nextSources.schedules,
      [],
      [],
      nextPeriod,
      reference,
      false,
      threshold,
    ).gross.value,
    15 * hour,
  );
  const older = await readSources(history, true);
  const recorded = calculateCapacity(
    sources.map((_id) => ({ _id })),
    older.schedules,
    older.exceptions,
    [],
    history,
    reference,
    true,
    threshold,
  );
  assert.equal(recorded.gross.value, 45 * hour);
  assert.equal(recorded.occupancyRate.availability, 'unavailable');

  const prior = await DoctorProfile.collection.updateOne(
    { _id: sources[0] },
    { $set: { archivedAt: reference } },
  );
  assert.equal(prior.modifiedCount, 1);
  assert.equal((await currentDoctors()).length, 4);
  await DoctorProfile.collection.updateOne(
    { _id: sources[0] },
    { $unset: { archivedAt: '' }, $set: { scheduleReviewRequired: true } },
  );
  const afterRestoration = (await currentDoctors()).find(
    ({ _id }) => String(_id) === String(sources[0]),
  );
  assert(afterRestoration.scheduleReviewRequired);
  const restoredSchedule = calculateScheduleDay(
    futureDay,
    source.schedules.filter(
      ({ doctorId }) => String(doctorId) === String(sources[0]),
    ),
    source.exceptions.filter(
      ({ doctorId }) => String(doctorId) === String(sources[0]),
    ),
    true,
    true,
  );
  assert.deepEqual(restoredSchedule.usable, []);
  await DoctorProfile.collection.updateOne(
    { _id: sources[0] },
    { $set: { scheduleReviewRequired: false } },
  );

  const makeOutcome = (i, historicalDoctor, kind, duration) => {
    const row = appointment(
      100 + i,
      sources[(i + 1) % sources.length],
      kind,
      historicalDay,
      480,
      510,
    );
    row.startedAt = instant(historicalDay, 480);
    row.completedAt = instant(historicalDay, 480 + (duration ?? 30));
    const common = {
      outcome: 'SUCCESS',
      resourceType: 'APPOINTMENT',
      targetReference: row._id,
    };
    const placement = {
      doctorId: historicalDoctor,
      start: row.scheduled.start,
      end: row.scheduled.end,
    };
    const audit = (eventType, occurredAt, from, to) => ({
      ...common,
      eventType,
      occurredAt,
      appointmentChange: {
        from,
        to,
        actorKind: 'DOCTOR',
        current: placement,
        previous: placement,
      },
    });
    const events =
      kind === 'COMPLETED'
        ? [
            ...(duration == null
              ? []
              : [
                  audit(
                    'APPOINTMENT_STARTED',
                    row.startedAt,
                    'CONFIRMED',
                    'IN_PROGRESS',
                  ),
                ]),
            audit(
              'APPOINTMENT_COMPLETED',
              row.completedAt,
              'IN_PROGRESS',
              'COMPLETED',
            ),
          ]
        : [
            audit(
              'APPOINTMENT_NO_SHOW',
              instant(historicalDay, 540),
              'CONFIRMED',
              'NO_SHOW',
            ),
          ];
    return { row, events };
  };
  const entries = sources.flatMap((who, i) =>
    [20, 35, 45, 30, null]
      .map((duration, j) => makeOutcome(i * 6 + j, who, 'COMPLETED', duration))
      .concat(makeOutcome(i * 6 + 5, who, 'NO_SHOW', null)),
  );
  const elapsedConfirmed = appointment(
    250,
    sources[0],
    'CONFIRMED',
    historicalDay,
    550,
    570,
  );
  await Appointment.collection.insertMany([
    ...entries.map(({ row }) => row),
    elapsedConfirmed,
  ]);
  await AuditLog.collection.insertMany([
    ...entries.flatMap(({ events }) => events),
    { ...entries[0].events[1] },
  ]);
  await ClinicalRecord.collection.insertOne({
    kind: 'ENCOUNTER',
    status: 'FINALIZED',
    patientProfileId: id(),
    payload: {
      encounter: { appointmentId: elapsedConfirmed._id },
      note: marker,
    },
  });
  const historyRows = () =>
    execute(Appointment, [
      {
        $match: {
          _id: {
            $in: entries.map(({ row }) => row._id).concat(elapsedConfirmed._id),
          },
        },
      },
      ...historicalOutcomesPipeline(),
    ]);
  const outcomes = await historyRows();
  const historicalMeasures = calculateOutcomes(
    outcomes,
    history,
    reference,
    threshold,
    false,
  );
  assert.equal(historicalMeasures.completed.value, 25);
  assert.equal(historicalMeasures.noShow.value, 5);
  assert.equal(historicalMeasures.durationTotal.value, 650 * minutes);
  assert.equal(historicalMeasures.durationMean.value, 32.5 * minutes);
  assert.equal(historicalMeasures.durationCoverage.value, 80);
  assert.equal(historicalMeasures.completionRate.value, 83.33);
  assert.equal(historicalMeasures.noShowRate.value, 16.67);
  await DoctorProfile.collection.updateOne(
    { _id: sources[0] },
    { $set: { archivedAt: reference } },
  );
  assert.deepEqual(
    calculateOutcomes(
      await historyRows(),
      history,
      reference,
      threshold,
      false,
    ),
    historicalMeasures,
  );
  await DoctorProfile.collection.updateOne(
    { _id: sources[0] },
    { $unset: { archivedAt: '' } },
  );

  const assignedBefore = await execute(
    Appointment,
    assignedWorkloadPipeline(future),
  );
  const target = reservations[0];
  assert.equal(
    String(
      assignedBefore.find(({ _id }) => String(_id) === String(target._id))
        .doctorId,
    ),
    String(sources[0]),
  );
  await Appointment.collection.updateOne(
    { _id: target._id },
    {
      $set: {
        doctorId: sources[1],
        'scheduled.start': instant(futureDay, 630),
        'scheduled.end': instant(futureDay, 780),
      },
    },
  );
  const assignedAfter = await execute(
    Appointment,
    assignedWorkloadPipeline(future),
  );
  assert.equal(assignedAfter.length, assignedBefore.length);
  assert.equal(
    String(
      assignedAfter.find(({ _id }) => String(_id) === String(target._id))
        .doctorId,
    ),
    String(sources[1]),
  );
  await Appointment.collection.updateOne(
    { _id: target._id },
    { $set: { doctorId: sources[0], scheduled: target.scheduled } },
  );

  const readDoctor = (name, params) => read(admin, paths[name]).query(params);
  const priorAudit = await snapshot();
  const extraBefore = await Promise.all([
    WeeklySchedule.collection.find({}).sort({ _id: 1 }).toArray(),
    ScheduleException.collection.find({}).sort({ _id: 1 }).toArray(),
  ]);
  const firstReport = stablePublic(
    result(await readDoctor('availability', queried(futureDay))),
  );
  stablePublic(result(await readDoctor('workload', queried(historicalDay))));
  stablePublic(result(await readDoctor('duration', queried(historicalDay))));
  assert.deepEqual(await snapshot(), priorAudit);
  assert.deepEqual(
    await Promise.all([
      WeeklySchedule.collection.find({}).sort({ _id: 1 }).toArray(),
      ScheduleException.collection.find({}).sort({ _id: 1 }).toArray(),
    ]),
    extraBefore,
  );

  let captured = [];
  let capturedReservations = [];
  let applied;
  const previousWeek = source.schedules.find(
    (row) => String(row.doctorId) === String(sources[0]),
  );
  const profileFilter = { _id: sources[0] };
  const appointmentFilter = { _id: target._id };
  await replace(
    WeeklySchedule,
    'aggregate',
    (original) =>
      function (...args) {
        const aggregate = original.apply(this, args);
        const executeSaved = aggregate.exec.bind(aggregate);
        aggregate.exec = async () => {
          const rows = await executeSaved();
          applied = await ScheduleException.collection.insertOne({
            doctorId: sources[0],
            timezone: 'Asia/Manila',
            from: futureDay,
            until: futureDay,
            type: 'FULL_DAY',
            state: 'ACTIVE',
            notes: marker,
          });
          await WeeklySchedule.collection.updateOne(
            { _id: previousWeek._id },
            {
              $set: { days: fullWeek([{ start: 480, end: 600 }]) },
            },
          );
          await Appointment.collection.updateOne(appointmentFilter, {
            $set: { status: 'CANCELLED' },
          });
          await DoctorProfile.collection.updateOne(profileFilter, {
            $set: { operationalStatus: 'INACTIVE' },
          });
          return rows;
        };
        return aggregate;
      },
    async () =>
      replace(
        ScheduleException,
        'aggregate',
        (original) =>
          function (...args) {
            const aggregate = original.apply(this, args);
            const executeSaved = aggregate.exec.bind(aggregate);
            aggregate.exec = async () => {
              captured = await executeSaved();
              return captured;
            };
            return aggregate;
          },
        async () =>
          replace(
            Appointment,
            'aggregate',
            (original) =>
              function (...args) {
                const aggregate = original.apply(this, args);
                const executeSaved = aggregate.exec.bind(aggregate);
                aggregate.exec = async () => {
                  capturedReservations = await executeSaved();
                  return capturedReservations;
                };
                return aggregate;
              },
            async () => {
              assert.deepEqual(
                stablePublic(
                  result(await readDoctor('availability', queried(futureDay))),
                ),
                firstReport,
              );
            },
          ),
      ),
  );
  assert(applied);
  assert(
    capturedReservations.some(({ _id }) => String(_id) === String(target._id)),
  );
  assert.equal((await currentDoctors()).length, 4);
  assert(
    !(await readSources(future, false)).rows.some(
      ({ _id }) => String(_id) === String(target._id),
    ),
  );
  await WeeklySchedule.collection.updateOne(
    { _id: previousWeek._id },
    { $set: { days: previousWeek.days } },
  );
  await Appointment.collection.updateOne(appointmentFilter, {
    $set: { status: 'CONFIRMED' },
  });
  await DoctorProfile.collection.updateOne(profileFilter, {
    $set: { operationalStatus: 'ACTIVE' },
  });
  assert(
    !captured.some(({ _id }) => String(_id) === String(applied.insertedId)),
  );
  assert(
    (await readSources(future, false)).exceptions.some(
      ({ _id }) => String(_id) === String(applied.insertedId),
    ),
  );
  assert.deepEqual(
    stablePublic(result(await readDoctor('availability', queried(futureDay)))),
    firstReport,
  );
  await ScheduleException.collection.updateOne(
    { _id: applied.insertedId },
    {
      $set: { state: 'CANCELLED', cancelledFrom: futureDay },
    },
  );
  assert.deepEqual(
    stablePublic(result(await readDoctor('availability', queried(futureDay)))),
    firstReport,
  );

  advance();
  for (const [name, params] of [
    ['workload', queried(futureDay)],
    ['duration', { ...queried(historicalDay), cutoff: historicalDay }],
    ['availability', { ...queried(futureDay), doctorId: String(sources[0]) }],
    ['availability', { ...queried(futureDay), granularity: 'year' }],
    ['availability', { startDate: [futureDay, futureDay], endDate: futureDay }],
  ])
    await readDoctor(name, params).expect(400);

  await replace(
    AuditLog,
    'create',
    (original) =>
      function (rows, options) {
        if (rows[0]?.reportingAccess?.operation === 'DOCTOR_REPORT')
          throw new Error(marker);
        return original.call(this, rows, options);
      },
    async () =>
      result(
        await readDoctor('workload', queried(historicalDay)),
        503,
        'REPORTING_AUDIT_UNAVAILABLE',
      ),
  );
  await replace(
    WeeklySchedule,
    'aggregate',
    (original) =>
      function (...args) {
        const aggregation = original.apply(this, args);
        aggregation.exec = async () => {
          throw Object.assign(new Error(marker), { code: 50 });
        };
        return aggregation;
      },
    async () =>
      result(
        await readDoctor('availability', queried(futureDay)),
        503,
        'REPORTING_TIMEOUT',
      ),
  );
  const scheduleIndex = 'doctorId_1_from_-1__id_1';
  await WeeklySchedule.collection.dropIndex(scheduleIndex);
  try {
    result(
      await readDoctor('availability', queried(futureDay)),
      503,
      'REPORTING_INDEXES_REQUIRED',
    );
  } finally {
    await WeeklySchedule.collection.createIndex(
      { doctorId: 1, from: -1, _id: 1 },
      { name: scheduleIndex },
    );
  }

  const plans = {
    schedule: [WeeklySchedule, scheduleSourcePipeline(sources, future, false)],
    exceptions: [
      ScheduleException,
      scheduleSourcePipeline(sources, future, true),
    ],
    reservations: [Appointment, reservationSourcePipeline(sources, future)],
    assigned: [Appointment, assignedWorkloadPipeline(future)],
    outcomes: [Appointment, historicalOutcomesPipeline()],
  };
  for (const [key, [model, pipeline]] of Object.entries(plans)) {
    const explain = await model.collection
      .aggregate(pipeline, { maxTimeMS: 5000 })
      .explain('executionStats');
    const cursor = explain.stages?.[0]?.$cursor ?? explain;
    const { executionStats: stats } = cursor;
    assert(stats, key);
    const winning = JSON.stringify(cursor.queryPlanner?.winningPlan ?? {});
    plans[key] = {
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
      returned: stats.nReturned,
      ms: stats.executionTimeMillis,
    };
  }

  const timezones = [];
  if (browserAuth) {
    advance();
    const cookie = await refreshBrowserSession();
    await withRecordBrowser(browserAuth, async (browser) => {
      const values = [];
      for (const timezoneId of ['Asia/Manila', 'America/Los_Angeles']) {
        const context = await browser.newContext({ timezoneId });
        try {
          const [name, value] = cookie.split('=', 2);
          await context.addCookies([{ name, value, url: browserOrigin }]);
          const page = await context.newPage();
          await page.goto(browserOrigin + '/login');
          assert.equal(
            await page.evaluate(
              () => Intl.DateTimeFormat().resolvedOptions().timeZone,
            ),
            timezoneId,
          );
          const output = await page.evaluate(
            async ({ paths, forecast, historical }) =>
              Promise.all(
                Object.entries(paths).map(async ([kind, path]) => {
                  const response = await fetch(
                    '/api/auth' +
                      path +
                      '?' +
                      new URLSearchParams(
                        kind === 'availability' ? forecast : historical,
                      ),
                  );
                  return [response.status, await response.json()];
                }),
              ),
            {
              paths,
              forecast: queried(futureDay),
              historical: queried(historicalDay),
            },
          );
          assert(
            output.every(([status]) => status === 200),
            JSON.stringify(
              output.map(([status, body]) => [status, body.error?.code]),
            ),
          );
          values.push(output);
          timezones.push(timezoneId);
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(values[0], values[1]);
    });
  }
  return {
    forecast,
    historicalMeasures,
    plans,
    timezones,
    examples: {
      futureEffectiveHours: 30,
      reservedMinutes: 1050,
      reservedWorkingMinutes: 750,
      completed: 25,
      noShows: 5,
      consultationMeanMinutes: 32.5,
      coverage: 80,
    },
  };
}
