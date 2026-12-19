import { inspectRoutes } from './route-review.browser.js';
import {
  verifyInboxCaptureFailure,
  verifyNotificationSecurity,
} from './notification-security.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import request from 'supertest';
import { appointmentServices } from '../src/appointments/service.js';
import { AuditLog, GuardianRelationship, User } from '../src/auth/models.js';
import { notificationDelivery } from '../src/notifications/delivery.js';
import { installSyntheticNotificationIndexes } from '../src/notifications/indexes.js';
import { disclosureVersion } from '../src/notifications/management/config.js';
import { AppointmentInbox } from '../src/notifications/management/inbox-model.js';
import {
  AppointmentNotificationEvent,
  Notification,
  NotificationAttempt,
  deliveryQueueIndex,
} from '../src/notifications/models.js';
import { AppointmentReminder } from '../src/notifications/reminder-model.js';
import { reminderProcessing } from '../src/notifications/reminder-processing.js';
import { eventSystemContext } from '../src/notifications/store.js';
import { shiftDay } from '../src/scheduling/rules.js';
import {
  browserEnabled,
  browserOrigin,
  login,
  withRecordBrowser,
} from './records.browser.js';

const id = (row) => String(row._id);
const root = '/patient/notifications';
const admin = '/admin/notifications';
const prefs = '/patient/notification-preferences';
const requested = (row) => ({ patientId: id(row) });
const escaped =
  /\+639|SYNTHETIC_PRIVATE|passwordHash|contactBinding|leaseUntil|claimId|guardianId|providerPayload/i;

async function observe(read, label) {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    const value = await read();
    if (value) return value;
    await wait(20);
  }
  assert.fail('Timed out waiting for ' + label);
}

export async function exerciseNotificationManagement(f) {
  const {
    db,
    env,
    clock,
    adminContext,
    find,
    submit,
    read,
    post,
    result,
    command,
    staff,
    owner,
    other,
    guardian,
    relationship,
    profile,
    unrelated,
    dependent,
    ownerAgent,
    otherAgent,
    guardianAgent,
    doctorOne,
    idempotent,
    day,
    app,
    auth,
    password,
    username,
    code,
    setClock,
  } = f;
  const service = appointmentServices(env, { clock });
  const local = notificationDelivery(env, { clock });
  const cases = [];
  const getInbox = (agent, patient, extra = {}) =>
    read(agent, root).query({ ...requested(patient), ...extra });
  const count = (agent, patient) =>
    read(agent, root + '/unread').query(requested(patient));
  const apply = async (row, action, overrides = {}, implementation = service) =>
    implementation.decideAdmin(
      { ...adminContext, requestId: randomUUID() },
      row.appointmentId,
      action,
      {
        ...idempotent((await find(row)).__v),
        ...(action === 'approve' && { doctorId: id(doctorOne) }),
        ...(action === 'reject' && {
          publicReason: 'OTHER',
          notes: 'SYNTHETIC_PRIVATE',
        }),
        ...(action === 'cancel' && { publicReason: 'OTHER' }),
        ...overrides,
      },
    );
  const patch = async (agent, path, data) => {
    const csrf = result(await read(agent, '/csrf')).csrfToken;
    return agent
      .patch('/api/auth' + path)
      .set('Origin', auth.origin)
      .set('X-CSRF-Token', csrf)
      .send(data);
  };
  const indexes = () =>
    installSyntheticNotificationIndexes(db, {
      delivery: true,
      events: true,
      reminders: true,
      management: true,
    });
  const grant = (agent) =>
    post(agent, prefs + '/grant', { confirmed: true, disclosureVersion });
  const scheduled = (minutes) =>
    submit(ownerAgent, profile, minutes, {
      requested: { date: shiftDay(day, 2), startMinute: minutes },
    });
  const withoutSms = appointmentServices(
    {
      ...env,
      NOTIFICATION_SMS_MODE: undefined,
      NOTIFICATION_SCHEDULER_ENABLED: 'false',
    },
    { clock },
  );
  let outbound = 0;
  const transport = [globalThis.fetch, http.request, https.request];
  const blocked = () => {
    outbound += 1;
    throw new Error('External transport disabled');
  };
  globalThis.fetch = https.request = blocked;
  http.request = function (first, ...args) {
    const host =
      typeof first === 'string' || first instanceof URL
        ? new URL(first).hostname
        : (first?.hostname ?? first?.host);
    if (!['127.0.0.1', 'localhost'].includes(host)) return blocked();
    return transport[1].call(this, first, ...args);
  };
  try {
    await read(request(app), admin).expect(401);
    await getInbox(staff, profile).expect(403);
    await read(ownerAgent, admin).expect(403);
    await post(ownerAgent, prefs + '/grant', {
      confirmed: true,
      disclosureVersion,
      recipientId: id(other),
    }).then((res) => result(res, 400));
    await ownerAgent
      .post('/api/auth' + prefs + '/grant')
      .set('Origin', auth.origin)
      .send({ confirmed: true, disclosureVersion })
      .expect(403);
    assert.equal(
      result(await read(ownerAgent, prefs)).permissionGranted,
      false,
    );
    assert.doesNotMatch(
      JSON.stringify(result(await read(ownerAgent, prefs))),
      escaped,
    );

    const historical = await submit(ownerAgent, profile, 480);
    const legacy = appointmentServices(
      { ...env, NOTIFICATION_MANAGEMENT_ENABLED: 'false' },
      { clock },
    );
    await apply(historical, 'reject', {}, legacy);
    assert.equal(await AppointmentInbox.countDocuments(), 0);

    const booking = await submit(ownerAgent, profile, 510);
    assert.equal(await AppointmentInbox.countDocuments(), 0);
    await AppointmentInbox.collection.dropIndex(
      'appointment_inbox_source_recipient',
    );
    result(
      await command(booking.appointmentId, 'approve', {
        ...idempotent(),
        doctorId: id(doctorOne),
      }),
      503,
      'APPOINTMENT_INDEXES_REQUIRED',
    );
    assert.equal((await find(booking)).status, 'PENDING_APPROVAL');
    await indexes();
    const approval = { ...idempotent(), doctorId: id(doctorOne) };
    if (process.argv.includes('--security-regression'))
      await verifyInboxCaptureFailure(f, booking, approval);
    const responses = await Promise.all([
      command(booking.appointmentId, 'approve', approval),
      command(booking.appointmentId, 'approve', approval),
    ]);
    assert.deepEqual(responses.map((res) => result(res).replayed).sort(), [
      false,
      true,
    ]);
    const noSmsEvent = await observe(async () => {
      const event = await AppointmentNotificationEvent.findOne({
        appointmentReference: booking.appointmentId,
      }).lean();
      return event?.status === 'SUPPRESSED' && event;
    }, 'SMS suppression without consent');
    assert.equal(noSmsEvent.reason, 'PERMISSION_REQUIRED');
    const personNotice = result(await getInbox(ownerAgent, profile)).rows[0];
    assert.equal(personNotice.appointmentReference, booking.appointmentId);
    assert.equal(personNotice.readAt, null);
    assert.equal(result(await count(ownerAgent, profile)).unread, 1);
    if (process.argv.includes('--security-regression'))
      cases.push(
        await verifyNotificationSecurity(f, personNotice, await find(booking)),
      );
    await read(otherAgent, root + '/' + personNotice.id)
      .query(requested(unrelated))
      .expect(404);
    await read(ownerAgent, root + '/' + personNotice.id)
      .query(requested(unrelated))
      .expect(404);
    assert.doesNotMatch(JSON.stringify(personNotice), escaped);
    result(
      await read(ownerAgent, root + '/' + personNotice.id).query(
        requested(profile),
      ),
    );
    assert.equal(result(await count(ownerAgent, profile)).unread, 1);
    const readPath = root + '/' + personNotice.id + '/read';
    const mark = () =>
      patch(ownerAgent, readPath, { ...requested(profile), read: true });
    const marked = await Promise.all([mark(), mark()]);
    assert.equal(result(marked[0]).readAt, result(marked[1]).readAt);
    assert.equal(result(await count(ownerAgent, profile)).unread, 0);
    result(
      await patch(ownerAgent, readPath, { ...requested(profile), read: false }),
    );
    result(
      await patch(ownerAgent, readPath, {
        ...requested(profile),
        read: true,
        readAt: new Date().toISOString(),
      }),
      400,
    );

    const inboxOnly = await submit(ownerAgent, profile, 540);
    await apply(inboxOnly, 'reject', {}, withoutSms);
    assert.equal(
      await AppointmentNotificationEvent.countDocuments({
        appointmentReference: inboxOnly.appointmentId,
      }),
      0,
    );
    assert(
      result(await getInbox(ownerAgent, profile)).rows.some(
        (row) => row.appointmentReference === inboxOnly.appointmentId,
      ),
    );
    cases.push(
      'SMS-independent inbox, no backfill, audit capture rollback, replay and persistent read state',
    );

    const ward = await submit(guardianAgent, dependent, 570);
    await apply(ward, 'approve');
    const wardNotice = result(await getInbox(guardianAgent, dependent)).rows[0];
    assert.equal(wardNotice.appointmentReference, ward.appointmentId);
    await GuardianRelationship.create({
      guardianAccountId: other._id,
      dependentPatientProfileId: dependent._id,
      relationshipType: 'father',
      reviewMode: 'simulation',
      status: 'APPROVED',
      approvedScopes: ['VIEW_APPOINTMENTS'],
    });
    assert.equal(result(await getInbox(otherAgent, dependent)).rows.length, 0);
    await read(otherAgent, root + '/' + wardNotice.id)
      .query(requested(dependent))
      .expect(404);
    await getInbox(ownerAgent, dependent).expect(404);
    await getInbox(guardianAgent, profile).expect(404);
    assert.equal(
      result(
        await post(guardianAgent, root + '/read-all', requested(dependent)),
      ).marked,
      1,
    );
    assert.equal(result(await count(ownerAgent, profile)).unread, 2);
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $set: { status: 'REVOKED', revokedAt: new Date(clock()) } },
    );
    await read(guardianAgent, root + '/' + wardNotice.id)
      .query(requested(dependent))
      .expect(404);
    await count(guardianAgent, dependent).expect(404);
    await GuardianRelationship.updateOne(
      { _id: relationship._id },
      { $set: { status: 'APPROVED' }, $unset: { revokedAt: '' } },
    );
    cases.push('Guardian ownership, scoped read-all, and revocation');

    const inherited = result(
      await patch(ownerAgent, prefs + '/display-language', { language: 'fil' }),
    );
    assert.equal(inherited.applicationLanguage, 'fil');
    assert.equal(inherited.language, null);
    assert.equal(result(await grant(ownerAgent)).permissionGranted, true);
    assert.equal(result(await read(ownerAgent, prefs)).language, null);
    await db
      .collection(Notification.collection.name)
      .dropIndex(deliveryQueueIndex.name);
    const reject = await submit(ownerAgent, profile, 645);
    await apply(reject, 'reject');
    const pending = await observe(
      () =>
        Notification.findOne({
          appointmentReference: reject.appointmentId,
          status: 'PENDING',
        }).lean(),
      'logical notification still pending with unavailable delivery index',
    );
    assert.equal(pending.language, 'fil');
    assert.equal(
      result(await patch(ownerAgent, prefs + '/language', { language: 'en' }))
        .language,
      'en',
    );
    await indexes();
    await Notification.collection.dropIndex('notification_directory_created');
    result(await read(staff, admin), 503, 'NOTIFICATION_INDEXES_REQUIRED');
    await indexes();
    const dir = result(
      await read(staff, admin).query({ search: pending.reference }),
    );
    assert.equal(dir.counts.total, 1);
    assert.equal(dir.rows[0].status, 'PENDING');
    assert.doesNotMatch(JSON.stringify(dir), escaped);
    const detail = result(await read(staff, admin + '/' + pending.reference));
    assert.equal(detail.sourceId, pending.sourceId);
    assert.equal(detail.template, 'APPOINTMENT_REJECTED_V1');
    assert.equal(detail.message, undefined);
    const preview = result(
      await post(staff, admin + '/' + pending.reference + '/preview', {}),
    );
    assert.match(preview.message, /Hindi naaprubahan/);
    assert.doesNotMatch(JSON.stringify(preview), escaped);
    const recover = () =>
      post(staff, admin + '/' + pending.reference + '/recover', {
        confirmed: true,
        reason: 'DUE_WORK',
        version: pending.__v,
      });
    const recovery = await Promise.all([recover(), recover()]);
    assert(recovery.some((response) => response.status === 200));
    assert.equal(
      await NotificationAttempt.countDocuments({ notificationId: pending._id }),
      1,
    );
    assert.equal(
      (await Notification.findById(pending._id)).status,
      'SIMULATED',
    );
    assert.equal(
      await AuditLog.countDocuments({
        eventType: 'NOTIFICATION_PREVIEWED',
        targetReference: pending._id,
      }),
      1,
    );
    assert.equal(
      await AuditLog.countDocuments({
        eventType: 'NOTIFICATION_RECOVERY_REQUESTED',
        targetReference: pending._id,
      }),
      2,
    );
    assert.equal(
      await AuditLog.countDocuments({
        eventType: 'NOTIFICATION_RECOVERY_FINISHED',
        targetReference: pending._id,
      }),
      2,
    );
    result(
      await post(staff, admin + '/' + pending.reference + '/recover', {
        confirmed: true,
        reason: 'DUE_WORK',
        version: (await Notification.findById(pending._id)).__v,
      }),
      409,
      'NOTIFICATION_RECOVERY_UNAVAILABLE',
    );
    const dueDay = shiftDay(day, -1);
    assert(
      result(
        await read(staff, admin + '/reminders').query({
          from: dueDay,
          until: day,
        }),
      ).rows.length,
    );
    cases.push(
      'Admin directory, protected Filipino preview, operation history and concurrent recovery',
    );

    const contact = await scheduled(480);
    await db
      .collection(Notification.collection.name)
      .dropIndex(deliveryQueueIndex.name);
    await apply(contact, 'approve');
    const bound = await observe(
      () =>
        Notification.findOne({
          appointmentReference: contact.appointmentId,
        }).lean(),
      'notification contact binding',
    );
    await indexes();
    assert.equal(bound.language, 'en');
    const context = {
      ...adminContext,
      requestId: randomUUID(),
      mfaVerifiedAt: clock(),
    };
    const claim = await local.claim(context, {
      reference: bound.reference,
      version: bound.__v,
    });
    assert.equal(
      result(await post(ownerAgent, prefs + '/withdraw', {})).permissionGranted,
      false,
    );
    const suppressed = await local.execute(context, {
      reference: bound.reference,
      version: claim.version,
      claimId: claim.claimId,
      attempt: claim.attempt,
    });
    assert.equal(suppressed.reason, 'PERMISSION_WITHDRAWN');
    assert.equal(
      (await NotificationAttempt.findOne({ notificationId: bound._id }))
        .simulationReceipt,
      undefined,
    );
    assert(
      result(await getInbox(ownerAgent, profile)).rows.some(
        (row) => row.appointmentReference === contact.appointmentId,
      ),
    );
    const permission = result(await grant(ownerAgent));
    assert.equal(permission.permissionGranted, true);
    setClock(clock() + 1);
    await User.updateOne(
      { _id: owner._id },
      { $set: { mobileVerifiedAt: new Date(clock()) } },
    );
    assert.equal(
      result(await read(ownerAgent, prefs)).permissionGranted,
      false,
    );
    assert.equal(result(await grant(ownerAgent)).permissionGranted, true);
    assert.equal(
      (await Notification.findById(pending._id)).status,
      'SIMULATED',
    );
    cases.push(
      'Permission grant, withdrawal before execution, contact revision and immutable historical receipt',
    );

    if (browserEnabled) {
      setClock(clock() + 31_000);
      await withRecordBrowser(auth, async (browser) => {
        const administrator = await login(
          browser,
          username,
          password,
          code(),
          'admin',
        );
        await administrator
          .getByRole('link', { name: 'Notifications', exact: true })
          .click();
        await administrator
          .getByRole('heading', { name: 'Notifications', exact: true })
          .waitFor();
        await administrator
          .getByLabel('Notification or appointment reference')
          .fill(pending.reference);
        await administrator
          .getByRole('button', { name: 'Apply filters' })
          .click();
        await administrator
          .getByRole('link', { name: pending.reference, exact: true })
          .filter({ visible: true })
          .click();
        await administrator
          .getByRole('button', { name: 'Preview message' })
          .focus();
        await administrator.keyboard.press('Enter');
        await administrator
          .getByRole('dialog')
          .getByText(/Hindi naaprubahan/)
          .waitFor();
        await administrator.keyboard.press('Escape');
        await administrator
          .getByRole('link', { name: 'Reminder schedules' })
          .click();
        await administrator
          .getByRole('heading', { name: 'Reminder totals by Manila due date' })
          .waitFor();
        await inspectRoutes(administrator, '/admin', [
          'notifications',
          'notifications/reminders',
          ['notice', '/admin/notifications/' + pending.reference],
        ]);
        await administrator.close();

        const page = await login(
          browser,
          owner.mobileNumber,
          password,
          undefined,
          'patient',
        );
        await page.setViewportSize({ width: 360, height: 800 });
        await page.goto(browserOrigin + '/patient/notifications');
        await page
          .getByRole('heading', {
            name: 'Appointment notifications',
            exact: true,
          })
          .waitFor();
        await page
          .getByRole('button', { name: 'Open notification' })
          .first()
          .click();
        await page
          .getByRole('dialog')
          .getByRole('link', { name: 'View appointment' })
          .waitFor();
        await page.keyboard.press('Escape');
        await page.goto(browserOrigin + '/patient/settings/reminders');
        await page.getByRole('button', { name: 'Withdraw permission' }).click();
        await page
          .getByRole('dialog')
          .getByRole('button', { name: 'Withdraw permission' })
          .click();
        await page.getByText('Preference saved.').waitFor();
        await page.getByLabel('Interface language').selectOption('fil');
        await page
          .getByText('Mga abiso sa appointment sa pamamagitan ng SMS', {
            exact: true,
          })
          .waitFor();
        assert(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
        );
        await inspectRoutes(page, '/patient', [
          'notifications',
          'settings/reminders',
        ]);
        await page.close();
        const carer = await login(
          browser,
          guardian.mobileNumber,
          password,
          undefined,
          'patient',
        );
        await carer.goto(browserOrigin + '/patient/notifications');
        const childInbox = carer.locator('section').filter({
          has: carer.getByRole('heading', {
            name: /Appointment notifications for/,
          }),
        });
        await childInbox
          .getByText(ward.appointmentId, { exact: false })
          .first()
          .waitFor();
        const refreshInbox = () =>
          childInbox
            .getByRole('button', { name: 'Refresh', exact: true })
            .click();
        let listBuffered;
        let releaseList;
        const buffered = new Promise((resolve) => {
          listBuffered = resolve;
        });
        const buffer = new Promise((resolve) => {
          releaseList = resolve;
        });
        const inboxListPath = (url) =>
          url.pathname === '/api/auth/patient/notifications' &&
          url.searchParams.get('patientId') === id(dependent);
        await carer.route(
          inboxListPath,
          async (route) => {
            const existing = await route.fetch();
            assert.equal(existing.status(), 200);
            listBuffered();
            await buffer;
            // The request may already have been cancelled by the context switch.
            await route.fulfill({ response: existing }).catch(() => {});
          },
          { times: 1 },
        );
        try {
          await refreshInbox();
          await Promise.race([
            buffered,
            carer
              .waitForEvent('close')
              .then(() =>
                assert.fail('Guardian page closed before the read barrier'),
              ),
          ]);
          await carer
            .getByRole('navigation', { name: 'Patient navigation' })
            .getByRole('link', { name: 'Home', exact: true })
            .click();
          await carer
            .getByText(ward.appointmentId, { exact: false })
            .first()
            .waitFor({ state: 'hidden' });
        } finally {
          releaseList();
        }
        await carer.goto(browserOrigin + '/patient/notifications');
        await carer
          .getByText(ward.appointmentId, { exact: false })
          .first()
          .waitFor();
        await GuardianRelationship.updateOne(
          { _id: relationship._id },
          { $set: { status: 'REVOKED', revokedAt: new Date(clock()) } },
        );
        await refreshInbox();
        await carer
          .getByText(ward.appointmentId, { exact: false })
          .first()
          .waitFor({ state: 'hidden' });
        await carer.close();
      });
      cases.push(
        'Chromium Administrator, Patient and Guardian notification workflows',
      );
    }

    setClock(clock() + 300_001);
    result(
      await post(staff, admin + '/' + pending.reference + '/preview', {}),
      403,
      'MFA_REQUIRED',
    );
    result(
      await post(staff, admin + '/' + pending.reference + '/recover', {
        confirmed: true,
        reason: 'DUE_WORK',
        version: (await Notification.findById(pending._id)).__v,
      }),
      403,
      'MFA_REQUIRED',
    );

    const reminder = await AppointmentReminder.findOne({
      appointmentReference: booking.appointmentId,
    })
      .sort({ dueAt: 1 })
      .lean();
    assert(reminder.inboxEligible);
    assert.equal(
      await AppointmentInbox.countDocuments({ sourceId: reminder._id }),
      0,
    );
    if (!browserEnabled)
      assert.equal(
        result(await post(ownerAgent, prefs + '/withdraw', {}))
          .permissionGranted,
        false,
      );
    setClock(reminder.dueAt);
    const processed = await reminderProcessing(env, { clock }).materialize(
      eventSystemContext(),
      reminder._id,
    );
    assert.equal(processed.status, 'SUPPRESSED');
    assert.equal(
      await AppointmentInbox.countDocuments({
        sourceId: reminder._id,
        type: 'APPOINTMENT_REMINDER',
      }),
      1,
    );
    assert.equal(
      await Notification.countDocuments({ sourceId: reminder._id }),
      0,
    );
    cases.push('Due reminder yields an in-app notice independently of SMS');
    assert.equal(outbound, 0);
    process.stdout.write(
      JSON.stringify({ mode: 'simulation', cases, outbound }) + '\n',
    );
  } finally {
    [globalThis.fetch, http.request, https.request] = transport;
  }
}
