import { inspectRoutes } from './route-review.browser.js';
/* global document, innerWidth */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { browserOrigin, login } from './records.browser.js';
import { shiftDay } from '../src/scheduling/rules.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const line = (page, value) => page.getByText(value, { exact: true });
const heading = (page, value) =>
  page.getByRole('heading', { name: value, exact: true });
const go = (page, path) => page.goto(browserOrigin + path);
const own = '/doctor/availability-requests';
const admin = '/admin/availability-requests';

export async function serviceAccessBrowser(browser, fixture) {
  const patient = await login(
    browser,
    fixture.mobile,
    fixture.password,
    undefined,
    'patient',
  );
  await go(patient, '/patient/services');
  await patient
    .getByLabel('Search by service name')
    .fill('Synthetic directory');
  await patient
    .getByRole('combobox', { name: /Category/ })
    .selectOption('Synthetic care category');
  await button(patient, 'Apply filters').click();
  await patient
    .getByRole('link', { name: 'Synthetic directory service', exact: true })
    .click();
  await line(patient, 'Currently unavailable').waitFor();
  const servicePath = new URL(patient.url()).pathname;
  await line(patient, '<b>Synthetic preparation</b>').waitFor();
  assert.equal(
    await patient
      .locator('b')
      .filter({ hasText: 'Synthetic preparation' })
      .count(),
    0,
  );
  assert.equal(
    await patient.getByRole('button', { name: /Book|Appointment/ }).count(),
    0,
  );
  await patient
    .getByRole('navigation', { name: 'Healthcare Services', exact: true })
    .getByRole('link', { name: 'Doctors', exact: true })
    .click();
  await patient
    .getByRole('link', { name: 'Synthetic Clinician', exact: true })
    .click();
  await line(patient, 'Synthetic pending biography').waitFor();
  await inspectRoutes(patient, '/patient', [
    'services',
    'services/services',
    'services/doctors',
    ['service', servicePath],
    ['doctor', new URL(patient.url()).pathname],
  ]);
  await go(patient, '/patient/services');
  assert.equal(
    await patient
      .getByRole('combobox', { name: /Active patient profile|Choose a child/ })
      .count(),
    0,
  );
  await patient.getByLabel('Search by service name').fill('Synthetic');
  await button(patient, 'Apply filters').click();
  await fixture.revoke();
  await patient
    .getByRole('link', { name: 'Synthetic directory service', exact: true })
    .waitFor();
  for (const width of [390, 1280]) {
    await patient.setViewportSize({ width, height: 900 });
    assert.equal(
      await patient.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
  }
  await patient.getByLabel('Interface language').selectOption('fil');
  await heading(patient, 'Mga Serbisyong Pangkalusugan').waitFor();
  await patient.setViewportSize({ width: 390, height: 900 });
  const appointmentLabel = patient.locator(
    '.patient-bottom a[href="/patient/appointments"] span',
  );
  assert.equal(await appointmentLabel.isVisible(), true);
  if (process.env.MANITO_PHASE5_REVIEW_DIR) {
    await patient.setViewportSize({ width: 390, height: 900 });
    await patient.screenshot({
      path: join(
        process.env.MANITO_PHASE5_REVIEW_DIR,
        'patient-directory-390-fil.png',
      ),
      fullPage: true,
    });
  }
  await patient.close();
  console.log(
    'Service access Chromium directory passed: Patient search and detail, unavailable status, account-level directory after Guardian revocation and bilingual reflow.',
  );

  const doctor = await login(
    browser,
    fixture.username,
    fixture.password,
    fixture.doctorCode,
    'doctor',
  );
  await go(doctor, '/doctor/profile');
  await heading(doctor, 'My Profile').waitFor();
  await line(doctor, '••••TEST').waitFor();
  await button(doctor, 'Edit biography').click();
  await doctor
    .getByLabel('Professional biography')
    .fill('Synthetic browser revision');
  assert.equal(
    await doctor
      .getByRole('textbox', { name: /license|specialty|professional title/i })
      .count(),
    0,
  );
  await button(doctor, 'Save').click();
  await line(doctor, 'Private or awaiting publication review').waitFor();
  await go(doctor, '/doctor/schedule');
  await heading(doctor, 'My Schedule').waitFor();
  const local = doctor.getByLabel('Manila date', { exact: true });
  await local.fill(fixture.future);
  await line(doctor, '08:00–12:00, 13:00–16:00').first().waitFor();
  await button(doctor, 'Next').click();
  assert.notEqual(await local.inputValue(), fixture.future);
  await button(doctor, 'Today').click();
  await go(doctor, '/doctor/services');
  await heading(doctor, 'My Services').waitFor();
  await line(doctor, 'Assignment is inactive').waitFor();
  assert.equal(
    await doctor
      .getByRole('button', { name: /Assign Doctor|Revoke assignment/ })
      .count(),
    0,
  );

  async function request(date) {
    await go(doctor, own);
    await button(doctor, 'New availability request').click();
    await doctor
      .getByRole('combobox', { name: /Request type/ })
      .first()
      .selectOption('PARTIAL_DAY');
    await doctor.getByLabel('Start date', { exact: true }).fill(date);
    await doctor
      .getByLabel('Start time (HH:mm)', { exact: true })
      .fill('08:00');
    await doctor.getByLabel('End time (HH:mm)', { exact: true }).fill('09:00');
    await doctor
      .getByLabel('Submission reason')
      .fill('Synthetic browser request');
    await button(doctor, 'Review proposal').click();
    await heading(doctor, 'Proposed change').waitFor();
    await doctor.getByLabel('I reviewed and confirm this action.').check();
    await button(doctor, 'Submit request').click();
    await line(doctor, 'Availability request submitted.').waitFor();
    const details = doctor
      .getByRole('link', { name: /Partial-day unavailability ·/ })
      .first();
    return (await details.getAttribute('href')).split('/').at(-1);
  }
  const withdrawn = await request(fixture.future);
  await go(doctor, own + '/' + withdrawn);
  await button(doctor, 'Withdraw request').focus();
  await doctor.keyboard.press('Enter');
  let dialog = doctor.getByRole('dialog');
  await dialog.waitFor();
  await doctor.keyboard.press('Escape');
  await button(doctor, 'Withdraw request')
    .and(doctor.locator(':focus'))
    .waitFor();
  await button(doctor, 'Withdraw request').click();
  await dialog.getByLabel('I reviewed and confirm this action.').check();
  await button(dialog, 'Confirm').click();
  await doctor.getByText(/Withdrawn ·/).waitFor();

  const approveId = await request(fixture.future);
  await inspectRoutes(doctor, '/doctor', [
    'profile',
    'schedule',
    'services',
    'availability-requests',
    ['request', own + '/' + approveId],
  ]);
  const rejectId = await request(shiftDay(fixture.future, 1));
  await go(doctor, '/doctor/schedule');
  await doctor.getByLabel('Manila date', { exact: true }).fill(fixture.future);
  await line(doctor, '08:00–12:00, 13:00–16:00').first().waitFor();

  const reviewer = await login(
    browser,
    'fixture.admin',
    fixture.password,
    fixture.adminCode,
    'admin',
  );
  await go(reviewer, admin);
  await inspectRoutes(reviewer, '/admin', [
    'availability-requests',
    ['request', admin + '/' + approveId],
    'services',
    'service-categories',
    ['service', '/admin/services/' + fixture.serviceId],
  ]);
  await heading(reviewer, 'Availability Requests').waitFor();
  await reviewer
    .getByLabel('Search by Doctor name or request ID')
    .fill(approveId);
  await button(reviewer, 'Apply filters').click();
  await reviewer.locator('a[href="' + admin + '/' + approveId + '"]').click();
  await heading(reviewer, 'Approved schedule').waitFor();
  await heading(reviewer, 'Proposed change').waitFor();
  if (process.env.MANITO_PHASE5_REVIEW_DIR) {
    await reviewer.setViewportSize({ width: 1280, height: 900 });
    await reviewer.screenshot({
      path: join(
        process.env.MANITO_PHASE5_REVIEW_DIR,
        'administrator-request-1280-en.png',
      ),
      fullPage: true,
    });
  }
  await button(reviewer, 'Approve request').click();
  dialog = reviewer.getByRole('dialog');
  await dialog.getByLabel('I reviewed and confirm this action.').check();
  await button(dialog, 'Confirm').click();
  await reviewer.getByText(/Approved ·/).waitFor();
  await go(reviewer, admin + '/' + rejectId);
  await button(reviewer, 'Reject request').click();
  await dialog
    .getByRole('combobox', { name: /Decision reason/ })
    .selectOption('OTHER');
  await dialog.getByLabel('I reviewed and confirm this action.').check();
  await button(dialog, 'Confirm').click();
  await reviewer.getByText(/Rejected ·/).waitFor();
  await go(doctor, '/doctor/schedule');
  await doctor.getByLabel('Manila date', { exact: true }).fill(fixture.future);
  await line(doctor, '09:00–12:00, 13:00–16:00').first().waitFor();
  await go(reviewer, '/admin/services/' + fixture.serviceId);
  await button(reviewer, 'Withdraw service publication').click();
  await dialog.getByLabel('I reviewed and confirm this action.').check();
  await button(dialog, 'Confirm').click();
  await button(reviewer, 'Approve service publication').click();
  await dialog.getByLabel('I reviewed and confirm this action.').check();
  await button(dialog, 'Confirm').click();
  await button(reviewer, 'Withdraw service publication').waitFor();
  await reviewer.close();
  await doctor.close();
  console.log(
    'Service access Chromium staff passed: masked profile, biography review, approved schedule, requests, withdrawal, approval, rejection, assignment history, and keyboard dialogs.',
  );
}
