import { inspectView } from './route-review.browser.js';
import { inspectRoutes } from './route-review.browser.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../src/app.js';

export const browserEnabled = process.env.MANITO_RECORD_BROWSER === '1';
export const browserOrigin = 'http://127.0.0.1:27347';

export async function captureUiReview(page, name) {
  const directory = process.env.MANITO_UI_REVIEW_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, name + '.png'),
    fullPage: true,
  });
}

export async function withRecordBrowser(auth, workflow) {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(auth.origin, browserOrigin);
  const server = createApp({
    serveClient: true,
    auth,
    // Long browser workflows intentionally make more calls than the production
    // per-minute API budget; that limit is covered separately by app tests.
    apiRequestLimit: 500,
  }).listen(27347, '127.0.0.1');
  try {
    await once(server, 'listening');
    const browser = await chromium.launch();
    try {
      await workflow(browser);
    } finally {
      await browser.close();
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true });
const goto = (page, path) => page.goto(browserOrigin + path);

export async function login(
  browser,
  identifier,
  password,
  code,
  role,
  options,
) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(10_000);
  await goto(page, '/login');
  await page.locator('[autocomplete=username]').fill(identifier);
  await page.locator('[autocomplete=current-password]').fill(password);
  await button(page, 'Sign in').click();
  if (code) {
    await page.locator('#staff-code').fill(code);
    await button(page, 'Verify').click();
  }
  await page.waitForURL('**/' + role + '/dashboard');
  await captureUiReview(page, role + '-dashboard');
  return page;
}

export async function exerciseRecordBrowser(browser, fixture) {
  const { password, adminCode, doctorCode, profile, mobile, draft } = fixture;
  const admin = await login(
    browser,
    'directory.admin',
    password,
    adminCode,
    'admin',
  );
  await goto(admin, '/admin/patients/' + profile.patientId);
  const patientPath = '/admin/patients/' + profile.patientId;
  await inspectRoutes(admin, '/admin', [
    'patients',
    'patients/duplicates',
    ['patient', patientPath],
    ['patient-edit', patientPath + '/edit'],
    'guardian-requests',
    'record-corrections',
    'users',
    'audit-logs',
    'settings',
    'settings/security',
    'profile',
  ]);
  await text(admin, profile.patientId).first().waitFor();
  assert.equal(await text(admin, 'Synthetic corrected assessment').count(), 0);
  await admin.close();

  const doctor = await login(
    browser,
    'records.doctor',
    password,
    doctorCode,
    'doctor',
  );
  await goto(doctor, '/doctor/patients/' + profile.patientId);
  await doctor
    .getByRole('heading', {
      name: profile.firstName + ' ' + profile.lastName,
      exact: true,
    })
    .waitFor();
  const consultation = '/doctor/consultations/' + draft;
  const recordPath = '/doctor/patients/' + profile.patientId;
  await inspectRoutes(doctor, '/doctor', [
    'patients',
    ['patient', recordPath],
    ...[
      'overview',
      'allergies',
      'conditions',
      'medications',
      'vitals',
      'history',
    ].map((section) => ['patient-' + section, recordPath + '/' + section]),
    'consultations',
    [
      'new-consultation',
      '/doctor/consultations/new?patient=' + profile.patientId,
    ],
    ['edit', consultation + '/edit'],
    'record-corrections',
    'settings',
    'settings/security',
  ]);
  await goto(doctor, consultation + '/edit');
  await doctor.locator('[name=encounteredAt]').fill('2020-05-10T10:30');
  await doctor.locator('[name=concern]').fill('Synthetic browser concern');
  await doctor.locator('[name=assessment]').fill('Synthetic browser original');
  await button(doctor, 'Review consultation').click();
  await doctor.waitForURL('**' + consultation + '/review');
  await inspectRoutes(doctor, '/doctor', [
    ['review', consultation + '/review'],
  ]);
  await doctor
    .getByRole('checkbox', { name: /I reviewed the patient/ })
    .check();
  await button(doctor, 'Finalize consultation').click();
  await doctor.waitForURL('**' + consultation);

  await doctor
    .getByLabel('Summary title', { exact: true })
    .fill('Synthetic browser release');
  await doctor
    .getByLabel('Summary text', { exact: true })
    .fill('Synthetic patient-facing browser summary');
  await button(doctor, 'Save private summary draft').click();
  await button(doctor, 'Review and release summary').waitFor();
  const patient = await login(browser, mobile, password, undefined, 'patient');
  await goto(patient, '/patient/records/consultations');
  await text(
    patient,
    'No patient-facing records have been released yet.',
  ).waitFor();
  assert.equal(await link(patient, 'Synthetic browser release').count(), 0);

  await button(doctor, 'Review and release summary').click();
  await button(doctor, 'Release summary').click();
  await goto(patient, '/patient/records/consultations');
  await link(patient, 'Synthetic browser release').click();
  const firstRelease = patient.url();
  await text(patient, 'Synthetic patient-facing browser summary').waitFor();
  await inspectRoutes(patient, '/patient', [
    'records',
    ...[
      'personal',
      'consultations',
      'history',
      'vitals',
      'follow-up',
      'corrections',
    ].map((section) => 'records/' + section),
    ['release', new URL(firstRelease).pathname],
  ]);
  assert.equal(await text(patient, 'Synthetic browser original').count(), 0);
  await link(patient, 'Request a correction').click();
  await patient
    .getByLabel('Describe the correction needed')
    .fill('Synthetic browser correction request');
  await button(patient, 'Send request').click();
  await text(patient, 'Correction request sent.').waitFor();

  await link(doctor, 'Record an amendment').click();
  await doctor.locator('[name=assessment]').fill('Synthetic browser amendment');
  await doctor
    .locator('[name=reason]')
    .fill('Synthetic documentation clarification');
  await button(doctor, 'Review amendment').click();
  await button(doctor, 'Confirm amendment').click();
  await doctor.waitForURL('**' + consultation);
  await link(doctor, 'Version history').click();
  await text(doctor, 'Synthetic browser original').waitFor();
  await text(doctor, 'Synthetic browser amendment').waitFor();
  await inspectRoutes(doctor, '/doctor', [
    ['consultation', consultation],
    ['amend', consultation + '/amend'],
    ['versions', consultation + '/amendments'],
  ]);
  await goto(doctor, consultation);
  await doctor
    .getByLabel('Summary title', { exact: true })
    .fill('Synthetic revised browser release');
  await doctor
    .getByLabel('Summary text', { exact: true })
    .fill('Synthetic patient-facing browser revision');
  await button(doctor, 'Save private summary draft').click();
  await button(doctor, 'Review and release summary').click();
  await button(doctor, 'Release summary').click();
  await patient.goto(firstRelease);
  await patient.getByRole('alert').waitFor();
  await goto(patient, '/patient/records/consultations');
  await link(patient, 'Synthetic revised browser release').click();
  const revision = patient.url();
  await text(patient, 'Synthetic patient-facing browser revision').waitFor();

  await button(doctor, 'Withdraw released summary').click();
  await doctor
    .getByRole('dialog')
    .getByLabel('Reason')
    .selectOption('CLINICAL_CORRECTION');
  await button(doctor, 'Withdraw summary').click();
  await button(doctor, 'Withdraw released summary').waitFor({
    state: 'hidden',
  });
  await patient.goto(revision);
  await patient.getByRole('alert').waitFor();
  assert.equal(
    await text(patient, 'Synthetic patient-facing browser revision').count(),
    0,
  );
  await patient.close();
  await doctor.close();
  console.log(
    'Browser: Administrator MFA and directory, Doctor MFA and consultation lifecycle, Patient visibility and correction.',
  );
}

export async function exerciseGuardianBrowser(browser, fixture, revoke) {
  const page = await login(
    browser,
    fixture.mobile,
    fixture.password,
    undefined,
    'patient',
  );
  const root = '/patient/records';
  await goto(page, root);
  const picker = page.getByLabel('View records for');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(
      () =>
        globalThis.document.documentElement.scrollWidth > globalThis.innerWidth,
    );
    assert.equal(overflow, false);
  }
  await picker.focus();
  await page.keyboard.press('Tab');
  assert.equal(
    await picker.evaluate(
      (element) => element === globalThis.document.activeElement,
    ),
    false,
  );
  await page.getByLabel('Interface language').selectOption('fil');
  await page.getByLabel('Tingnan ang rekord ni').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'fil');
  await page.getByLabel('Wika ng interface').selectOption('en');
  const dependent = 'Synthetic Dependent';
  await picker.selectOption(fixture.dependentId);
  await page.getByRole('heading', { name: dependent, exact: true }).waitFor();
  await picker.selectOption(fixture.ownId);
  await page
    .getByRole('heading', { name: 'Synthetic Personal', exact: true })
    .waitFor();
  await page
    .getByRole('heading', { name: dependent, exact: true })
    .waitFor({ state: 'hidden' });
  await picker.selectOption(fixture.dependentId);
  await page.getByRole('heading', { name: dependent, exact: true }).waitFor();
  await revoke();
  await page.reload();
  await page
    .getByRole('heading', { name: 'Synthetic Personal', exact: true })
    .waitFor();
  assert.equal(
    await picker.locator('option').filter({ hasText: dependent }).count(),
    0,
  );
  assert.equal(await page.getByRole('heading', { name: dependent }).count(), 0);
  await page.close();
  console.log(
    'Browser: Guardian selection, dependent state clearing and immediate denial after revocation.',
  );
}

export async function exerciseAdultEnrollmentBrowser(
  browser,
  { mobile, password },
) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  page.setDefaultTimeout(10_000);
  await goto(page, '/register');
  await inspectRoutes(
    page,
    '',
    [
      'login',
      'register',
      'verify-account',
      'forgot-password',
      'reset-password',
      'staff/setup',
      'privacy',
      'terms',
      ['landing', '/'],
      ['not-found', '/missing-page'],
    ],
    { anonymous: true },
  );
  await page.getByText(/use Child Appointments to register a child/).waitFor();
  assert.equal(
    await page.getByRole('radio', { name: /Register for a minor/ }).count(),
    0,
  );
  await button(page, 'Continue').click();
  await page.locator('#auth-patientfirst').fill('Synthetic');
  await page.locator('#auth-patientlast').fill('Browseradult');
  await page.locator('#auth-patientbirth').fill('1990-04-21');
  await button(page, 'Continue').click();
  await page.locator('#auth-phone').fill(mobile);
  await page.locator('#auth-homeregion').selectOption('0500000000');
  await page.locator('#auth-homeprovince').selectOption('0500500000');
  await page.locator('#auth-homemunicipality').selectOption('0500511000');
  await page.locator('#auth-homebarangay').selectOption('0500511001');
  await button(page, 'Continue').click();
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-confirmation').fill(password);
  await button(page, 'Continue').click();
  await page.getByRole('checkbox', { name: /read the Privacy Notice/ }).check();
  await page.getByRole('checkbox', { name: /agree to the Terms/ }).check();
  await button(page, 'Continue to verification').click();
  await page.waitForURL('**/verify-account');
  await inspectView(page, 'verification-challenge');
  const draft = await page.request.get(
    browserOrigin + '/api/auth/registration',
  );
  assert.equal(draft.status(), 200);
  const { csrfToken, challengeId } = (await draft.json()).data;
  const simulation = await page.request.post(
    browserOrigin + '/api/auth/registration/simulation',
    {
      headers: { Origin: browserOrigin, 'X-CSRF-Token': csrfToken },
      data: { challengeId },
    },
  );
  assert.equal(simulation.status(), 200);
  const { code } = (await simulation.json()).data;
  assert.match(code, /^\d{6}$/);
  await page.getByRole('textbox', { name: 'Six-digit code' }).fill(code);
  await button(page, 'Verify code').click();
  await page
    .getByRole('heading', { name: 'Patient registration complete' })
    .waitFor();
  await page.close();

  const adult = await login(browser, mobile, password, undefined, 'patient');
  await goto(adult, '/patient/child-appointments');
  await button(adult, 'Register a child').waitFor();
  await adult.close();
  console.log(
    'Browser: adult-account-first enrollment, simulated OTP, sign-in and child registration entry.',
  );
}
