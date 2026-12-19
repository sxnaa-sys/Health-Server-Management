import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registrationLegalVersions } from '@manito/shared';
import mongoose from 'mongoose';
import request from 'supertest';
import { Appointment } from '../src/appointments/models.js';
import { AuditLog, User, PatientProfile } from '../src/auth/models.js';
import { ClinicalRecord, PatientSummary } from '../src/patients/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { browserOrigin, login, withRecordBrowser } from './records.browser.js';

const patientPath = '/patient/appointments';
const administratorPath = '/admin/appointments';
const doctorPath = '/doctor/appointments';
const consultationPath = '/doctor/consultations';
const privateClinical = 'Synthetic private cross-role documentation';
const privateStaff = 'Synthetic private administrative context';
const acknowledgement = 'I confirm this appointment decision.';
const id = (value) => String(value._id);
const key = (version, fields = {}) => ({
  version,
  confirmed: true,
  key: randomUUID(),
  ...fields,
});
const eventOrder = [
  'APPOINTMENT_REQUESTED',
  'APPOINTMENT_CONFIRMED',
  'APPOINTMENT_STARTED',
  'APPOINTMENT_COMPLETED',
];

export async function registerJourneyPatient({ app, send, result, password }) {
  const agent = request.agent(app);
  const mobileNumber = '09845369991';
  const entry = result(
    await send(agent, '/register', {
      mode: 'self',
      submissionId: randomUUID(),
      patient: {
        firstName: 'Journey',
        lastName: 'Synthetic',
        dateOfBirth: '1990-03-01',
      },
      mobileNumber,
      password,
      privacy: true,
      terms: true,
      privacyVersion: registrationLegalVersions.privacy,
      termsVersion: registrationLegalVersions.terms,
      address: {
        region: '0500000000',
        province: '0500500000',
        municipality: '0500511000',
        barangay: '0500511001',
      },
    }),
    201,
  );
  const { code } = result(
    await send(agent, '/registration/simulation', {
      challengeId: entry.challengeId,
    }),
  );
  result(
    await send(agent, '/verification/check', {
      challengeId: entry.challengeId,
      code,
    }),
  );
  const account = await User.findOne({ mobileNumber: '+639845369991' });
  assert(account);
  const profile = await PatientProfile.findOne({ accountId: account._id });
  assert(profile);
  return { account, profile };
}

async function reconcile(reference, requestor, profile, doctor, administrator) {
  const appointment = await Appointment.findOne({
    appointmentId: reference,
  }).lean();
  assert.equal(appointment.status, 'COMPLETED');
  assert.equal(String(appointment.requesterId), id(requestor.account));
  assert.equal(String(appointment.patientId), id(profile));
  assert.equal(String(appointment.doctorId), id(doctor.profile));
  assert.deepEqual(appointment.requested, appointment.scheduled);
  assert(
    appointment.startedAt >= appointment.scheduled.start &&
      appointment.startedAt < appointment.scheduled.end,
  );
  assert(appointment.completedAt >= appointment.startedAt);
  const records = await ClinicalRecord.find({
    kind: 'ENCOUNTER',
    'payload.encounter.appointmentId': appointment._id,
  }).lean();
  assert.equal(records.length, 1);
  const [record] = records;
  assert.equal(String(record.patientProfileId), id(profile));
  assert.equal(String(record.doctorId), id(doctor.profile));
  assert.equal(record.status, 'FINALIZED');
  assert.equal(
    await PatientSummary.countDocuments({ encounterId: record._id }),
    0,
  );
  const events = await AuditLog.find({
    resourceType: 'APPOINTMENT',
    targetReference: appointment._id,
    eventType: { $in: eventOrder },
  })
    .sort({ occurredAt: 1, _id: 1 })
    .lean();
  assert.deepEqual(
    events.map(({ eventType }) => eventType),
    eventOrder,
  );
  assert.deepEqual(
    events.map(({ actorAccountId }) => String(actorAccountId)),
    [
      id(requestor.account),
      id(administrator),
      id(doctor.account),
      id(doctor.account),
    ],
  );
  assert.equal(String(events[2].appointmentChange.consultationId), id(record));
  assert.equal(String(events[3].appointmentChange.consultationId), id(record));
  assert.equal(
    await AuditLog.countDocuments({
      targetReference: record._id,
      eventType: {
        $in: ['PATIENT_CLINICAL_CREATED', 'PATIENT_CLINICAL_FINALIZED'],
      },
    }),
    2,
  );
  for (const material of [events, appointment]) {
    assert.doesNotMatch(JSON.stringify(material), new RegExp(privateClinical));
    assert.doesNotMatch(JSON.stringify(material), new RegExp(privateStaff));
  }
  return appointment;
}

function tracking(response, status) {
  assert.equal(response.status, 200);
  assert.match(response.headers['cache-control'], /no-store/);
  assert.equal(response.body.data.status, status);
  const { consultationId, notes, review, decision } = response.body.data;
  assert.deepEqual(
    [consultationId, notes, review, decision],
    Array(4).fill(undefined),
  );
  assert.doesNotMatch(
    response.text,
    new RegExp(privateClinical + '|' + privateStaff),
  );
}

async function checkRoleBoundaries(
  { app, get, send },
  { admin, patient },
  referencePath,
  selected,
  day,
  doctorId,
  booking,
) {
  const anonymous = request(app);
  const routes = [
    [patientPath, admin],
    [patientPath + referencePath, admin],
    [patientPath + '/booking-options', admin, {}],
    [
      patientPath + '/availability/dates',
      admin,
      {
        patientProfileId: selected.patientId,
        serviceRef: booking.serviceRef,
        fromDate: day,
        toDate: day,
      },
    ],
    [
      patientPath + '/availability/daily',
      admin,
      {
        patientProfileId: selected.patientId,
        serviceRef: booking.serviceRef,
        date: day,
      },
    ],
    [administratorPath, patient],
    [administratorPath + '/stats', patient],
    [administratorPath + '/options', patient],
    [administratorPath + '/calendar', patient],
    [administratorPath + referencePath, patient],
    [administratorPath + referencePath + '/activity', patient],
    [administratorPath + referencePath + '/candidates', patient],
    [doctorPath, patient],
    [doctorPath + '/stats', admin],
    [doctorPath + '/options', admin],
    [doctorPath + '/calendar', admin],
    [doctorPath + referencePath, admin],
    [doctorPath + referencePath + '/history', admin],
    [doctorPath + referencePath + '/consultation', admin],
  ];
  for (const [path, forbidden, input] of routes) {
    const query =
      input ??
      (path.endsWith('/calendar')
        ? { date: day, view: 'daily' }
        : path.startsWith(patientPath)
          ? selected
          : {});
    await get(anonymous, path).query(query).expect(401);
    await get(forbidden, path).query(query).expect(403);
  }
  for (const [path, actor, mutation] of [
    [
      administratorPath + referencePath + '/approve',
      patient,
      key(0, { doctorId }),
    ],
    [patientPath, admin, booking],
    [
      patientPath + referencePath + '/withdraw',
      admin,
      key(0, { ...selected, reason: 'Synthetic withdrawal' }),
    ],
    ...['reject', 'cancel'].map((name) => [
      administratorPath + referencePath + '/' + name,
      patient,
      key(0, { publicReason: 'PATIENT_REQUEST' }),
    ]),
    [
      administratorPath + referencePath + '/reschedule',
      patient,
      key(0, {
        doctorId,
        scheduled: booking.requested,
        reason: 'SCHEDULE_CHANGE',
      }),
    ],
    [
      administratorPath + referencePath + '/resolve',
      patient,
      key(0, { reason: 'SCHEDULE_CHANGE' }),
    ],
    [
      administratorPath + referencePath + '/no-show',
      patient,
      key(0, { reason: 'Synthetic no-show' }),
    ],
    [doctorPath + referencePath + '/start', admin, key(0)],
    [doctorPath + referencePath + '/complete', admin, key(0)],
    [
      doctorPath + referencePath + '/no-show',
      admin,
      key(0, { reason: 'Synthetic no-show' }),
    ],
  ]) {
    const response = await send(actor, path, mutation);
    assert.equal(response.status, 403);
    assert.match(response.headers['cache-control'], /no-store/);
    assert.equal(response.body.data, undefined);
  }
  process.stdout.write(
    'Ordinary appointment route authentication and role-boundary matrix passed.\n',
  );
}

export async function exerciseAppointmentJourneyHttp(fixture) {
  const {
    get,
    send,
    result,
    app,
    now,
    setTime,
    administrator,
    administratorLogin,
    staffLogin,
    patientLogin,
    doctor,
    standard,
    journeys,
  } = fixture;
  const samples = [];
  async function sample(name, run) {
    const client = mongoose.connection.getClient();
    let reads = 0;
    const observer = ({ commandName }) => {
      if (
        ['find', 'aggregate', 'listCollections', 'listIndexes'].includes(
          commandName,
        )
      )
        reads++;
    };
    const started = performance.now();
    client.on('commandStarted', observer);
    try {
      const response = await run();
      result(response);
      assert(reads > 0 && reads <= 40);
      samples.push([name, reads, Math.round(performance.now() - started)]);
      return response.body.data;
    } finally {
      client.off('commandStarted', observer);
    }
  }

  for (const { owner, profile, kind } of journeys) {
    const day = shiftDay(manilaDate(new Date(now())), 1);
    const patient = await patientLogin(owner);
    const selected = { patientId: id(profile) };
    const availability = {
      patientProfileId: id(profile),
      serviceRef: standard.directoryRef,
      preferredDoctorRef: doctor.profile.directoryRef,
    };
    const published = await get(
      patient,
      '/patient/directory/services/' + standard.directoryRef,
    )
      .query({ profile: selected.patientId })
      .expect(200);
    assert.equal(published.body.data.name, standard.name);
    const days = await sample(kind + ' available dates', () =>
      get(patient, patientPath + '/availability/dates').query({
        ...availability,
        fromDate: day,
        toDate: day,
      }),
    );
    assert.equal(days.availableDates[0], day);
    const loadSlots = () =>
      get(patient, patientPath + '/availability/daily').query({
        ...availability,
        date: day,
      });
    const choices = await sample(kind + ' daily slots', loadSlots);
    const slot = choices.slots[0];
    assert(slot);
    const [hour, minute] = slot.localStart.split(':').map(Number);
    const body = {
      ...selected,
      serviceRef: availability.serviceRef,
      preferredDoctorRef: availability.preferredDoctorRef,
      requested: { date: day, startMinute: hour * 60 + minute },
      expectedDurationMinutes: choices.durationMinutes,
      pendingApprovalAcknowledged: true,
      key: randomUUID(),
    };
    const submitted = result(await send(patient, patientPath, body));
    const path = '/' + submitted.appointmentId;
    const read = () => get(patient, patientPath + path).query(selected);
    tracking(await read(), 'PENDING_APPROVAL');
    assert(
      (await loadSlots()).body.data.slots.some(
        ({ start }) => start === slot.start,
      ),
    );
    assert.equal(
      result(await send(patient, patientPath, body)).appointmentId,
      submitted.appointmentId,
    );

    const admin = await administratorLogin();
    if (kind === 'PATIENT')
      await checkRoleBoundaries(
        fixture,
        { admin, patient },
        path,
        selected,
        day,
        id(doctor.profile),
        body,
      );
    const detail = result(await get(admin, administratorPath + path));
    assert.equal(detail.requesterKind, kind);
    const clinicians = result(
      await get(admin, administratorPath + path + '/candidates'),
    );
    assert(
      clinicians.candidates.some(
        (candidate) => candidate.id === id(doctor.profile),
      ),
    );
    const confirmed = result(
      await send(
        admin,
        administratorPath + path + '/approve',
        key(detail.version, {
          doctorId: id(doctor.profile),
          notes: privateStaff,
        }),
      ),
    );
    assert.equal(confirmed.status, 'CONFIRMED');
    tracking(await read(), 'CONFIRMED');
    assert(
      !(await loadSlots()).body.data.slots.some(
        ({ start }) => start === slot.start,
      ),
    );
    for (const view of ['daily', 'weekly'])
      await sample('Administrator ' + view, () =>
        get(admin, administratorPath + '/calendar').query({ view, date: day }),
      );

    const stored = await Appointment.findOne({
      appointmentId: submitted.appointmentId,
    });
    setTime(+stored.scheduled.start + 60_000);
    const physician = await staffLogin(doctor);
    const reopened = await patientLogin(owner);
    const doctorDetail = result(await get(physician, doctorPath + path));
    assert.equal(doctorDetail.withinInterval, true);
    const begin = key(doctorDetail.version);
    const started = result(
      await send(physician, doctorPath + path + '/start', begin),
    );
    assert.equal(
      result(await send(physician, doctorPath + path + '/start', begin))
        .consultationId,
      started.consultationId,
    );
    const consulting = consultationPath + '/' + started.consultationId;
    const clinical = result(await get(physician, consulting));
    result(
      await send(
        physician,
        consulting + '/draft',
        { version: clinical.version, clinical: { concern: privateClinical } },
        'patch',
      ),
    );
    const saved = result(await get(physician, consulting));
    result(
      await send(physician, consulting + '/finalize', {
        version: saved.version,
        confirmed: true,
      }),
    );
    const finish = key(started.version);
    result(await send(physician, doctorPath + path + '/complete', finish));
    assert.equal(
      result(await send(physician, doctorPath + path + '/complete', finish))
        .replayed,
      true,
    );
    const track = () => get(reopened, patientPath + path).query(selected);
    tracking(await track(), 'COMPLETED');
    await sample(kind + ' tracking', track);
    for (const view of ['daily', 'weekly'])
      await sample('Doctor ' + view, () =>
        get(physician, doctorPath + '/calendar').query({ view, date: day }),
      );
    await reconcile(
      submitted.appointmentId,
      owner,
      profile,
      doctor,
      administrator,
    );

    // Exercise signed-in role boundaries using ordinary dashboard requests.
    await get(physician, administratorPath + '/stats').expect(403);
    await get(reopened, doctorPath + '/stats').expect(403);
    await get(request(app), patientPath).expect(401);
    await send(reopened, '/logout', {}).then((response) =>
      assert.equal(response.status, 204),
    );
    await track().expect(401);
    setTime(now() + 31_000);
    process.stdout.write(
      'Cross-role HTTP ' +
        kind +
        ' booking, consultation, tracking and audit reconciliation passed.\n',
    );
  }
  process.stdout.write(
    'Cross-role read sample ' + JSON.stringify(samples) + '\n',
  );
}

const text = (page, name) => page.getByText(name, { exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const go = (page, path) => page.goto(browserOrigin + path);
async function openPatientAppointments(page, entry, reference) {
  if (entry.kind === 'GUARDIAN') {
    await go(page, '/patient/child-appointments');
    await page
      .getByRole('combobox', { name: 'Choose a child' })
      .selectOption(id(entry.profile));
    if (reference) {
      const detail = page.getByRole('link', { name: new RegExp(reference) });
      if (reference === entry.historicalReference)
        await page.getByLabel('Appointment view').selectOption('history');
      await detail.click();
    }
  } else await go(page, patientPath + (reference ? '/' + reference : ''));
}
async function book(page, entry, standard, doctor) {
  await openPatientAppointments(page, entry);
  await link(page, 'Book an appointment').click();
  const next = () => button(page, 'Continue').click();
  await next();
  await page.getByRole('radio', { name: new RegExp(standard.name) }).check();
  await next();
  await page
    .getByRole('radio', { name: new RegExp(doctor.profile.displayName) })
    .check();
  await next();
  const days = page.locator('.booking-day:not([disabled])');
  await page.locator('.booking-calendar[aria-busy=false]').waitFor();
  if (!(await days.count())) await button(page, 'Next month').click();
  await days.first().click();
  await page.locator('input[name=time]').first().check();
  await next();
  await next();
  await page.getByRole('checkbox').check();
  await button(page, 'Submit appointment request').click();
  await page
    .getByRole('heading', { name: 'Appointment request submitted' })
    .waitFor();
  const reference = (await page.getByText(/^MH-A-\d+$/).textContent()).trim();
  await link(page, 'View appointment').click();
  await text(page, 'Pending approval').first().waitFor();
  return reference;
}

export async function exerciseAppointmentJourneyBrowser(fixture) {
  const {
    auth,
    password,
    now,
    setTime,
    administrator,
    adminAuthenticator,
    doctor,
    standard,
    journeys,
  } = fixture;
  for (const entry of journeys) {
    const { owner, profile, kind } = entry;
    const name = administrator.username;
    await withRecordBrowser(auth, async (browser) => {
      const patient = await login(
        browser,
        owner.account.mobileNumber,
        password,
        undefined,
        'patient',
        { timezoneId: 'Asia/Manila' },
      );
      const reference = await book(patient, entry, standard, doctor);
      const referencePath = '/' + reference;
      const admin = await login(
        browser,
        name,
        password,
        adminAuthenticator.generate({ timestamp: now() }),
        'admin',
      );
      await go(admin, administratorPath + referencePath);
      await button(admin, 'Approve request').click();
      const approval = admin.getByRole('dialog');
      await approval
        .getByLabel('Available Doctor')
        .selectOption(id(doctor.profile));
      await approval.getByLabel(acknowledgement).check();
      await button(approval, 'Approve request').click();
      await text(admin, 'Appointment approved').waitFor();

      await openPatientAppointments(patient, entry, reference);
      await text(patient, 'Confirmed').first().waitFor();
      await patient.close();
      await admin.close();
      const confirmed = await Appointment.findOne({
        appointmentId: reference,
      }).lean();
      setTime(+confirmed.scheduled.start + 60_000);
      const physician = await login(
        browser,
        doctor.username,
        password,
        doctor.authenticator.generate({ timestamp: now() }),
        'doctor',
        { timezoneId: 'America/Los_Angeles' },
      );
      await go(physician, doctorPath + referencePath);
      await button(physician, 'Start consultation').click();
      const decision = physician.getByRole('dialog');
      await decision.getByLabel(acknowledgement).check();
      await button(decision, 'Start consultation').click();
      await link(physician, 'Open consultation workspace').click();
      await link(physician, 'Resume draft').click();
      await physician
        .getByLabel('Chief complaint or reported concern')
        .fill(privateClinical);
      await button(physician, 'Review consultation').click();
      await physician
        .getByLabel(
          'I reviewed the patient, documentation, and referenced observations.',
        )
        .check();
      await button(physician, 'Finalize consultation').click();
      await link(physician, 'Return to linked appointment').click();
      await button(physician, 'Complete appointment').click();
      await decision.getByLabel(acknowledgement).check();
      await button(decision, 'Complete appointment').click();
      await text(physician, 'Appointment completed').waitFor();
      const tracker = await login(
        browser,
        owner.account.mobileNumber,
        password,
        undefined,
        'patient',
      );
      await openPatientAppointments(
        tracker,
        { ...entry, historicalReference: reference },
        reference,
      );
      await text(tracker, 'Completed').first().waitFor();
      assert.equal(await text(tracker, privateClinical).count(), 0);
      await reconcile(reference, owner, profile, doctor, administrator);
      process.stdout.write(
        'Cross-role Chromium ' +
          kind +
          ' booking to clinical completion and tracking passed.\n',
      );
    });
    setTime(now() + 31_000);
  }
}
