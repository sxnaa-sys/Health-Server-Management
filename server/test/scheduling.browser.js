import { inspectRoutes } from './route-review.browser.js';
import assert from 'node:assert/strict';
import { browserOrigin, captureUiReview, login } from './records.browser.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true });

export async function scheduleBrowser(browser, fixture) {
  const page = await login(
    browser,
    'fixture.admin',
    fixture.password,
    fixture.code,
    'admin',
  );
  await page.goto(browserOrigin + '/admin/schedules');
  await page
    .getByLabel('Search by Doctor name or ID')
    .fill('Synthetic Browser Schedule');
  await button(page, 'Apply filters').click();
  await captureUiReview(page, 'administrator-schedules');
  await page.getByRole('link', { name: 'Synthetic Browser Schedule' }).click();
  await page
    .getByText('No configured schedule', { exact: true })
    .first()
    .waitFor();
  await captureUiReview(page, 'administrator-schedule-detail');
  await inspectRoutes(page, '/admin', [
    'schedules',
    ['schedule', new URL(page.url()).pathname],
  ]);
  await button(page, 'Weekly schedules').click();
  await button(page, 'Add weekly schedule').click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Start date').fill(fixture.from);
  const monday = form
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: 'Monday' }) });
  await button(monday, 'Add working interval').click();
  await monday
    .getByLabel('Start time (HH:mm)', { exact: true })
    .nth(0)
    .fill('08:00');
  await monday
    .getByLabel('End time (HH:mm)', { exact: true })
    .nth(0)
    .fill('12:00');
  await button(monday, 'Add working interval').click();
  await monday
    .getByLabel('Start time (HH:mm)', { exact: true })
    .nth(1)
    .fill('13:00');
  await monday
    .getByLabel('End time (HH:mm)', { exact: true })
    .nth(1)
    .fill('16:00');
  await button(monday, 'Add break').click();
  await monday
    .getByLabel('Start time (HH:mm)', { exact: true })
    .nth(2)
    .fill('08:30');
  await monday
    .getByLabel('End time (HH:mm)', { exact: true })
    .nth(2)
    .fill('09:00');
  await form.getByLabel('Copy from day').selectOption('mon');
  await form.getByLabel('Copy to day').selectOption('tue');
  page.once('dialog', (dialog) => dialog.accept());
  await button(form, 'Copy working intervals').click();
  await form
    .locator('summary')
    .filter({ hasText: /Tuesday.*2 working interval/ })
    .waitFor();
  await form
    .getByLabel('I reviewed the effective dates and recurring hours.')
    .check();
  await button(form, 'Save').click();
  await text(page, 'Changes saved.').waitFor();
  await button(page, 'Create successor version').click();
  await form.getByLabel('Start date').fill(fixture.future);
  await monday
    .getByLabel('End time (HH:mm)', { exact: true })
    .nth(0)
    .fill('11:30');

  await form
    .getByLabel('I reviewed the effective dates and recurring hours.')
    .check();
  await button(form, 'Save').click();
  await page.getByText(/Superseded/).waitFor();
  const configured = page.locator('details').filter({
    has: page
      .locator('summary')
      .filter({ hasText: 'Configured working hours' }),
  });
  await page
    .locator('summary')
    .filter({ hasText: 'Configured working hours' })
    .first()
    .click();
  await configured
    .first()
    .getByText(/08:00–11:30/)
    .first()
    .waitFor();
  await page
    .locator('summary')
    .filter({ hasText: 'Configured working hours' })
    .last()
    .click();
  await configured
    .last()
    .getByText(/08:00–12:00/)
    .first()
    .waitFor();

  await button(page, 'Weekly calendar').click();
  await page.getByLabel('Manila date', { exact: true }).fill(fixture.from);
  await page.getByText('Non-working', { exact: true }).first().waitFor();
  await button(page, 'Exceptions').click();

  async function prepareException(type, from, fill) {
    await button(page, 'Add schedule exception').click();
    await form.getByLabel('Exception type').selectOption(type);
    await form.getByLabel('Start date').fill(from);
    await fill(form);
    await form
      .getByLabel('Reason category')
      .selectOption(type === 'FULL_DAY' ? 'LEAVE' : 'SCHEDULE_CHANGE');
    await form
      .getByLabel('I reviewed the dates and the effect on the working hours.')
      .check();
  }
  async function exception(type, from, fill) {
    await prepareException(type, from, fill);
    await button(form, 'Save').click();
    await form.waitFor({ state: 'hidden' });
  }
  await exception('REPLACEMENT', fixture.from, async (dialog) => {
    await button(dialog, 'Add working interval').click();
    await dialog
      .getByLabel('Start time (HH:mm)', { exact: true })
      .fill('08:00');
    await dialog.getByLabel('End time (HH:mm)', { exact: true }).fill('14:00');
  });
  await exception('PARTIAL_DAY', fixture.from, async (dialog) => {
    await dialog
      .getByLabel('Start time (HH:mm)', { exact: true })
      .fill('10:00');
    await dialog.getByLabel('End time (HH:mm)', { exact: true }).fill('11:00');
    await dialog
      .getByLabel('Restricted administrative notes')
      .fill('SYNTHETIC BROWSER NOTE');
  });
  await prepareException('PARTIAL_DAY', fixture.from, async (dialog) => {
    await dialog
      .getByLabel('Start time (HH:mm)', { exact: true })
      .fill('10:30');
    await dialog.getByLabel('End time (HH:mm)', { exact: true }).fill('10:00');
  });
  await button(form, 'Save').click();
  await form
    .getByRole('alert')
    .getByText(/Check dates, minute values/)
    .waitFor();
  await form.getByLabel('End time (HH:mm)', { exact: true }).fill('11:30');
  await button(form, 'Save').click();
  await form
    .getByRole('alert')
    .getByText(/dates, hours or record version conflict/)
    .waitFor();
  page.once('dialog', (dialog) => dialog.accept());
  await button(form, 'Cancel').click();
  await form.waitFor({ state: 'hidden' });
  await exception('FULL_DAY', fixture.from, async (dialog) => {
    await dialog.getByLabel('End date (inclusive)').fill(fixture.until);
    await dialog.getByLabel(/Confirm that full-day/).check();
  });
  await button(page, 'Weekly calendar').click();
  await page
    .getByText(/Leave or full-day unavailability/)
    .first()
    .waitFor();
  assert(
    !(await page.locator('body').innerText()).includes(
      'SYNTHETIC BROWSER NOTE',
    ),
  );
  await button(page, 'Exceptions').click();
  const leave = page.locator('li').filter({
    has: page.getByText('Full-day unavailability', { exact: true }),
  });
  await button(leave, 'Cancel exception').click();
  await form.getByLabel('Reason category').selectOption('OTHER');
  await button(form, 'Confirm').click();
  await page.getByText(/Cancellation effective from/).waitFor();
  await button(page, 'Schedule activity').click();
  await text(page, 'Exception cancelled').waitFor();
  await button(page, 'Weekly calendar').click();
  await page.getByText('08:00–10:00, 11:00–14:00', { exact: true }).waitFor();

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth >
          globalThis.innerWidth,
      ),
      false,
    );
  }
  await page.getByLabel('Interface language').selectOption('fil');
  await page
    .getByRole('heading', { name: 'Mga Iskedyul ng Doktor', exact: true })
    .waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'fil');
  await page.getByLabel('Wika ng interface').selectOption('en');
  await button(page, 'Weekly schedules').click();
  await button(page, 'Add weekly schedule').focus();
  await page.keyboard.press('Enter');
  await form.waitFor();
  await page.keyboard.press('Escape');
  await button(page, 'Add weekly schedule')
    .and(page.locator(':focus'))
    .waitFor();
  await page.close();
  console.log(
    'Scheduling Chromium workflow passed: weekly versions, replacement, partial and full-day exceptions, cancellation, notes isolation, bilingual reflow and keyboard focus.',
  );
}

export async function scheduleSecurityBrowser(browser, fixture) {
  const admin = await login(
    browser,
    'fixture.admin',
    fixture.password,
    fixture.code,
    'admin',
  );
  const clinician = await login(
    browser,
    fixture.physician.username,
    fixture.password,
    fixture.physicianCode,
    'doctor',
  );
  const directory = '/admin/schedules';
  const doctor = '/admin/doctors/' + fixture.physician.id;
  const calendar =
    directory +
    '/' +
    fixture.doctorId +
    '?' +
    new URLSearchParams({ date: fixture.date, service: fixture.serviceId });
  await clinician.goto(browserOrigin + calendar);
  await clinician
    .getByRole('heading', { name: 'Access restricted', exact: true })
    .waitFor();
  await clinician.close();
  const patient = await login(
    browser,
    fixture.patientMobile,
    fixture.password,
    undefined,
    'patient',
  );
  await patient.goto(browserOrigin + calendar);
  await patient
    .getByRole('heading', { name: 'Access restricted', exact: true })
    .waitFor();
  await patient.close();
  await admin.goto(browserOrigin + calendar);
  await admin
    .getByText('Not eligible for the selected service.', { exact: true })
    .first()
    .waitFor();

  await admin.goto(browserOrigin + doctor);
  const transition = async (action) => {
    await button(admin, action).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel('Reason').selectOption('OTHER');
    await button(dialog, 'Confirm').click();
    await dialog.waitFor({ state: 'hidden' });
  };
  await transition('Archive profile or entry');
  await admin.goto(browserOrigin + calendar);
  await text(admin, 'Doctor profile is archived').first().waitFor();
  await button(admin, 'Weekly schedules').click();
  assert.equal(await button(admin, 'Add weekly schedule').isDisabled(), true);
  await admin.goto(browserOrigin + doctor);
  await transition('Restore profile or entry');
  await admin.goto(browserOrigin + calendar);
  await text(admin, 'The restored Doctor’s schedule requires review.')
    .first()
    .waitFor();
  await button(admin, 'Confirm schedule review').click();
  const dialog = admin.getByRole('dialog');
  await button(dialog, 'Confirm').click();
  await dialog.waitFor({ state: 'hidden' });
  await text(admin, 'Doctor is not operationally active').first().waitFor();
  await text(admin, 'The restored Doctor’s schedule requires review.')
    .first()
    .waitFor({ state: 'hidden' });
  await admin.goto(
    browserOrigin +
      directory +
      '?' +
      new URLSearchParams({ service: fixture.serviceId }),
  );
  await button(admin, 'Daily availability overview').click();
  await admin.getByLabel('Manila date', { exact: true }).fill(fixture.date);
  await admin
    .getByRole('combobox', { name: /Service eligibility/ })
    .selectOption('ineligible');
  await admin
    .getByLabel('Search by Doctor name or ID')
    .fill('Synthetic Schedule');
  await button(admin, 'Apply filters').click();
  await admin
    .getByRole('link', { name: 'Synthetic Schedule', exact: true })
    .waitFor();
  await admin.close();
  console.log(
    'Scheduling Chromium guards passed: Doctor and Patient denial, service filter, archival, restoration review, and daily overview.',
  );
}
