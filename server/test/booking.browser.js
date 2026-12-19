import { inspectView } from './route-review.browser.js';
import { inspectRoutes } from './route-review.browser.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { browserOrigin, login } from './records.browser.js';
import { Appointment } from '../src/appointments/models.js';
import { DoctorProfile, GuardianRelationship } from '../src/auth/models.js';
import { HealthcareService } from '../src/catalog/models.js';

const path = '/patient/appointments';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const heading = (page, name) =>
  page.getByRole('heading', { name, exact: true });
const go = (page, suffix = '') => page.goto(browserOrigin + path + suffix);
const next = (page) => button(page, 'Continue').click();

async function schedule(page) {
  const days = page.locator('.booking-day:not([disabled])');
  if (!(await days.count())) {
    // The current Manila month may end before the first working day.
    await page.locator('.booking-calendar[aria-busy=false]').waitFor();
    if (!(await days.count())) await button(page, 'Next month').click();
  }
  await days.first().click();
  await page.locator('input[name=time]').first().check();
  await next(page);
}
async function throughPreference(page, fixture, preferred = false) {
  await next(page);
  await page
    .getByRole('radio', { name: new RegExp(fixture.standard.name) })
    .check();
  await next(page);
  await page
    .getByRole('radio', {
      name: preferred
        ? new RegExp(fixture.doctorOne.displayName)
        : /Any available Doctor/,
    })
    .check();
  await next(page);
}
async function review(page) {
  await schedule(page);
  await next(page);
  await heading(page, 'Review and submit').waitFor();
  assert(await button(page, 'Submit appointment request').isDisabled());
  if (process.env.MANITO_BOOKING_SCREENSHOTS === '1')
    await page.screenshot({
      path: '/tmp/manito63-review-' + page.viewportSize().width + '.png',
      fullPage: true,
    });
  await page.getByRole('checkbox').check();
}
async function approveRequest(page, action = 'Submit appointment request') {
  await button(page, action).click();
  await heading(page, 'Appointment request submitted').waitFor();
  const reference = (await page.getByText(/^MH-A-\d+$/).textContent()).trim();
  assert.match(reference, /^MH-A-\d{6,}$/);
  return reference;
}

export async function exerciseBookingBrowser(browser, fixture) {
  const {
    owner,
    outsider,
    guardian,
    password,
    profile,
    dependent,
    relationship,
    standard,
  } = fixture;
  const page = await login(
    browser,
    owner.mobileNumber,
    password,
    undefined,
    'patient',
  );
  await go(page);
  await inspectRoutes(page, '/patient', [
    'dashboard',
    'appointments',
    'appointments/new',
    'profile',
    'settings',
    'settings/security',
    'help',
  ]);
  await heading(page, 'My Appointments').waitFor();
  await page
    .getByRole('heading', { name: 'No upcoming appointments' })
    .waitFor();
  assert.equal(await link(page, 'Book an appointment').count(), 1);
  assert.equal(
    await page.getByRole('navigation', { name: 'Appointment pages' }).count(),
    0,
  );
  if (process.env.MANITO_UI_REVIEW_DIR) {
    await mkdir(process.env.MANITO_UI_REVIEW_DIR, { recursive: true });
    for (const width of [360, 390, 768, 1024, 1366, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const layoutWidth = await page.evaluate(() => ({
        document: globalThis.document.documentElement.scrollWidth,
        viewport: globalThis.innerWidth,
      }));
      assert(
        layoutWidth.document <= layoutWidth.viewport,
        `Appointment page overflows at ${width}px: ${layoutWidth.document}px`,
      );
      await page.screenshot({
        path: join(
          process.env.MANITO_UI_REVIEW_DIR,
          `patient-appointments-empty-${width}.png`,
        ),
        fullPage: true,
      });
    }
  }
  await page.setViewportSize({ width: 360, height: 900 });
  await page.getByLabel('Interface language').selectOption('fil');
  await heading(page, 'Mga Appointment Ko').waitFor();
  await page
    .getByRole('heading', { name: 'Walang paparating na appointment' })
    .waitFor();
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
    'Filipino appointment page should fit a 360-pixel viewport',
  );
  await page.getByLabel('Wika ng interface').selectOption('en');
  await heading(page, 'My Appointments').waitFor();
  await page.setViewportSize({ width: 1280, height: 720 });
  await link(page, 'Book an appointment').click();
  await throughPreference(page, fixture);
  await page.setViewportSize({ width: 320, height: 760 });
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await review(page);
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await page.route(
    '**/api/auth/patient/appointments',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await button(page, 'Submit appointment request').click();
  await page
    .getByRole('alert')
    .filter({ hasText: 'We could not verify the result' })
    .waitFor();
  const reference = await approveRequest(page, 'Retry the same request');
  assert.equal(await Appointment.countDocuments({ patientId: profile._id }), 1);
  await link(page, 'View appointment').click();
  await page.getByText(reference, { exact: true }).waitFor();
  await button(page, 'Withdraw request').click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert(
    await dialog
      .getByRole('button', { name: 'Withdraw pending request' })
      .isDisabled(),
  );
  await dialog
    .getByLabel('Reason for withdrawal')
    .fill('Synthetic browser withdrawal');
  await dialog
    .getByRole('button', { name: 'Withdraw pending request' })
    .click();
  await page
    .getByRole('status')
    .filter({ hasText: 'The appointment request was cancelled.' })
    .waitFor();
  await page.getByText('Cancelled', { exact: true }).waitFor();
  await link(page, 'Back to My Appointments').click();
  await page.getByLabel('Appointment view').selectOption('history');
  await page.getByText(reference, { exact: true }).first().waitFor();
  const historical = await Appointment.findOne({
    appointmentId: reference,
  }).lean();
  const {
    patientId,
    requesterId,
    requesterKind,
    serviceId,
    serviceSnapshot,
    requested,
    timezone,
    decision,
  } = historical;
  await Appointment.insertMany(
    Array.from({ length: 20 }, (_, index) => ({
      appointmentId: 'MH-A-' + String(200000 + index),
      patientId,
      requesterId,
      requesterKind,
      serviceId,
      serviceSnapshot,
      requested,
      timezone,
      decision,
      status: 'CANCELLED',
      key: randomUUID(),
      digest: 'a'.repeat(64),
    })),
  );
  await button(page, 'Refresh').click();
  await button(page, 'Next').click();
  await page.getByText('Page 2', { exact: true }).waitFor();
  await page.getByLabel('Interface language').selectOption('fil');
  await heading(page, 'Mga Appointment Ko').waitFor();
  await page
    .locator('.booking-status')
    .filter({ hasText: 'Nakansela' })
    .waitFor();
  assert(
    await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  await page.close();
  process.stdout.write(
    'Booking Chromium Patient mobile, duplicate recovery, detail, withdrawal and Filipino workflow passed.\n',
  );

  const carer = await login(
    browser,
    guardian.mobileNumber,
    password,
    undefined,
    'patient',
  );
  await carer.setViewportSize({ width: 1280, height: 900 });
  const childPath = '/patient/child-appointments';
  const selector = carer.getByRole('combobox', {
    name: 'Choose a child',
    exact: true,
  });
  const selectChild = async () => {
    await carer.goto(browserOrigin + childPath);
    await selector.selectOption(String(dependent._id));
    await link(carer, 'Book an appointment').click();
    await carer.getByText(/Booking for your dependent/).waitFor();
  };
  await carer.goto(browserOrigin + childPath);
  await carer.setViewportSize({ width: 390, height: 900 });
  await heading(carer, 'Child Appointments').waitFor();
  assert.equal(
    await carer.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth > globalThis.innerWidth,
    ),
    false,
  );
  await selector.focus();
  await carer.keyboard.press('Tab');
  assert.equal(
    await selector.evaluate(
      (element) => element === globalThis.document.activeElement,
    ),
    false,
  );
  await carer.getByLabel('Interface language').selectOption('fil');
  await heading(carer, 'Mga Appointment ng Bata').waitFor();
  await carer.getByLabel('Wika ng interface').selectOption('en');
  await button(carer, 'Register a child').click();
  await carer.getByLabel('Child’s first name').fill('Synthetic');
  await inspectView(carer, 'child-enrollment');
  await carer.getByLabel('Child’s last name').fill('Browserchild');
  await carer.getByLabel('Date of birth').fill('2018-04-12');
  await carer.getByRole('checkbox').check();
  await button(carer, 'Submit for review').click();
  await carer
    .getByRole('status')
    .filter({ hasText: 'Your request was submitted for review.' })
    .waitFor();
  await selectChild();
  await throughPreference(carer, fixture, true);
  await go(carer, '/new');
  await heading(carer, 'Select Patient').waitFor();
  assert.equal(await selector.count(), 0);
  assert.equal(
    await carer.getByText(standard.name, { exact: true }).count(),
    0,
  );
  await selectChild();
  await throughPreference(carer, fixture, true);
  await review(carer);
  assert(
    await carer.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    ),
  );
  const childReference = await approveRequest(carer);
  await inspectRoutes(
    carer,
    '/patient',
    [
      'child-appointments',
      'child-appointments/new',
      ['child-detail', childPath + '/' + childReference],
    ],
    { child: true },
  );
  const childRecord = await Appointment.findOne({
    appointmentId: childReference,
  }).lean();
  assert.equal(String(childRecord.patientId), String(dependent._id));
  assert.equal(String(childRecord.requesterId), String(guardian._id));
  assert.equal(
    String(childRecord.preferredDoctorId),
    String(fixture.doctorOne._id),
  );

  const other = await login(
    browser,
    outsider.mobileNumber,
    password,
    undefined,
    'patient',
  );
  await go(other, '/' + childReference);
  await other
    .getByRole('alert')
    .filter({ hasText: 'This Patient profile or appointment is unavailable' })
    .waitFor();
  assert.equal(
    await other.getByText(childReference, { exact: true }).count(),
    0,
  );
  await other.close();

  let entered;
  let release;
  const delayed = new Promise((resolve) => {
    entered = resolve;
  });
  const wait = new Promise((resolve) => {
    release = resolve;
  });
  await carer.route(
    '**/availability/dates?*',
    async (route) => {
      const response = await route.fetch();
      entered();
      await wait;
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  await selectChild();
  await throughPreference(carer, fixture);
  let timeout;
  try {
    await Promise.race([
      delayed,
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Booking calendar request did not start')),
          10000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
  await GuardianRelationship.updateOne(
    { _id: relationship._id },
    { $set: { status: 'REVOKED', revokedAt: new Date() } },
  );
  await carer.evaluate(() => globalThis.dispatchEvent(new Event('focus')));
  await carer
    .getByRole('alert')
    .filter({ hasText: 'This child is no longer available' })
    .waitFor();
  release();
  assert.equal(await carer.locator('.booking-calendar').count(), 0);
  assert.equal(
    await carer.getByText(childReference, { exact: true }).count(),
    0,
  );
  await carer.close();
  process.stdout.write(
    'Booking Chromium child registration and booking, local selection, direct URL denial and revocation during a delayed read passed.\n',
  );

  const recovery = await login(
    browser,
    owner.mobileNumber,
    password,
    undefined,
    'patient',
  );
  await go(recovery, '/new');
  await next(recovery);
  const service = recovery.getByRole('radio', {
    name: new RegExp(standard.name),
  });
  await service.focus();
  await service.press('Space');
  await button(recovery, 'Continue').focus();
  await button(recovery, 'Continue').press('Enter');
  assert.equal(
    await recovery.evaluate(() =>
      globalThis.document.activeElement.textContent.trim(),
    ),
    'Choose Doctor preference',
  );
  await recovery.getByRole('radio', { name: /Any available Doctor/ }).check();
  await next(recovery);
  await review(recovery);
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 45 }, $inc: { __v: 1 } },
  );
  await button(recovery, 'Submit appointment request').click();
  await recovery
    .getByRole('alert')
    .filter({ hasText: 'The service duration changed' })
    .waitFor();
  await heading(recovery, 'Select service').waitFor();
  assert(await button(recovery, 'Continue').isDisabled());
  await HealthcareService.updateOne(
    { _id: standard._id },
    { $set: { durationMinutes: 30 } },
  );
  await button(recovery, 'Search').click();
  await recovery
    .getByRole('radio', { name: new RegExp(standard.name) })
    .check();
  await next(recovery);
  await recovery
    .getByRole('radio', { name: new RegExp(fixture.doctorOne.displayName) })
    .check();
  await next(recovery);
  await review(recovery);
  await DoctorProfile.updateOne(
    { _id: fixture.doctorOne._id },
    { $set: { published: false } },
  );
  await button(recovery, 'Submit appointment request').click();
  await recovery
    .getByRole('alert')
    .filter({ hasText: 'The selected Doctor is unavailable' })
    .waitFor();
  await heading(recovery, 'Choose Doctor preference').waitFor();
  assert(await button(recovery, 'Continue').isDisabled());
  await recovery.getByRole('radio', { name: /Any available Doctor/ }).check();
  await next(recovery);
  await review(recovery);
  await DoctorProfile.updateOne(
    { _id: fixture.doctorTwo._id },
    { $set: { scheduleReviewRequired: true } },
  );
  await button(recovery, 'Submit appointment request').click();
  await recovery
    .getByRole('alert')
    .filter({ hasText: 'That time is no longer available' })
    .waitFor();
  await heading(recovery, 'Select date and time').waitFor();
  assert(await button(recovery, 'Continue').isDisabled());
  await button(recovery, 'Discard draft').click();
  const discard = recovery.getByRole('dialog');
  await discard.getByRole('button', { name: 'Keep draft' }).click();
  await heading(recovery, 'Select date and time').waitFor();
  await button(recovery, 'Discard draft').click();
  await discard.getByRole('link', { name: 'Back to My Appointments' }).click();
  await heading(recovery, 'My Appointments').waitFor();
  await recovery.close();
  process.stdout.write(
    'Booking Chromium keyboard, step focus, changed duration, unavailable Doctor and stale slot recovery workflow passed.\n',
  );
}
