import assert from 'node:assert/strict';
import { browserOrigin, login } from './records.browser.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true });
const path = '/admin/services';
async function confirm(page, label, fill) {
  await button(page, label).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  if (fill) await fill(dialog);
  else await dialog.getByLabel('Reason').selectOption('OTHER');
  await button(dialog, 'Confirm').click();
  await dialog.waitFor({ state: 'hidden' });
}
export async function serviceBrowser(browser, fixture) {
  const page = await login(
    browser,
    fixture.username,
    fixture.password,
    fixture.code,
    'admin',
  );
  await page.goto(browserOrigin + '/admin/service-categories');
  await button(page, 'Add category').click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Category code').fill('BROWSER_53');
  await form.getByLabel('Name').fill('Synthetic browser category');
  await button(form, 'Save').click();
  await form.waitFor({ state: 'hidden' });
  const category = page.locator('li').filter({ hasText: 'BROWSER_53' });
  await button(category, 'Edit category').click();
  await form.getByLabel('Name').fill('Synthetic renamed category');
  await form.getByLabel('Status').selectOption('ACTIVE');
  await button(form, 'Save').click();
  await form.waitFor({ state: 'hidden' });
  await page.goto(browserOrigin + path);
  await page
    .getByRole('heading', { name: 'Current Services', exact: true })
    .waitFor();
  if (process.env.MANITO_UI_REVIEW_DIR) {
    const { mkdir } = await import('node:fs/promises');
    const { join } = await import('node:path');
    await mkdir(process.env.MANITO_UI_REVIEW_DIR, { recursive: true });
    await page.screenshot({
      path: join(
        process.env.MANITO_UI_REVIEW_DIR,
        'administrator-services.png',
      ),
      fullPage: true,
    });
  }
  await button(page, 'Add service').click();
  await form.getByLabel('Name').fill('Synthetic browser service');
  await button(form, 'Synthetic renamed category').click();
  await form.getByLabel('Description').fill('Synthetic browser description');
  await form.getByLabel('Estimated duration in minutes').fill('27');
  await form
    .getByLabel('Preparation instructions')
    .fill('Synthetic preparation');
  await button(form, 'Save').click();
  await page.waitForURL(/\/admin\/services\/[0-9a-f]{24}$/);
  await page
    .getByRole('heading', { level: 1, name: 'Healthcare Service Details' })
    .waitFor();
  await text(page, 'Inactive').waitFor();
  await confirm(page, 'Activate service');
  await text(
    page,
    'This service is active and has no currently eligible Doctor.',
  ).waitFor();
  await button(page, 'Assigned Doctors').click();
  const candidate = page
    .locator('li')
    .filter({ hasText: 'Synthetic Provider' });
  await button(candidate, 'Assign Doctor').click();
  await form.getByLabel('Reason').selectOption('CARE_ASSIGNMENT');
  await button(form, 'Confirm').click();
  await form.waitFor({ state: 'hidden' });
  await button(page, 'Overview').click();
  await text(page, 'Currently deliverable').waitFor();
  await button(page, 'Assigned Doctors').click();
  await confirm(page, 'Revoke assignment');
  await page.getByText(/Revoked · Assignment is inactive/).waitFor();
  await confirm(page, 'Reassign Doctor');
  await button(page, 'Service Details').click();
  await button(page, 'Edit service').click();
  await form.getByLabel('Estimated duration in minutes').fill('31');
  await button(form, 'Save').click();
  await form.waitFor({ state: 'hidden' });
  await button(page, 'Activity').click();
  await text(page, 'Doctor reassigned').waitFor();
  await button(page, 'Overview').click();
  await confirm(page, 'Archive service');
  await page.getByText(/Archived ·/).waitFor();
  await page
    .getByRole('link', { name: 'Back to services', exact: true })
    .click();
  await button(page, 'Archived').click();
  await page
    .getByRole('link', {
      name: 'View service Synthetic browser service',
      exact: true,
    })
    .click();
  await confirm(page, 'Restore service');
  await text(page, 'Inactive').waitFor();
  await goCategories(page);
  await confirmCategory(page, category, 'Archive category');
  await button(page, 'Archived').click();
  await confirmCategory(page, category, 'Restore category');

  await page.goto(browserOrigin + path);
  await page
    .getByLabel('Search by name or ID')
    .fill('Synthetic browser service');
  await button(page, 'Apply filters').click();
  await page
    .getByRole('link', {
      name: 'View service Synthetic browser service',
      exact: true,
    })
    .waitFor();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('heading', { name: 'Service directory' }).waitFor();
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
    .getByRole('heading', { name: 'Mga Serbisyong Pangkalusugan', exact: true })
    .waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'fil');
  await page.getByLabel('Wika ng interface').selectOption('en');
  await button(page, 'Add service').focus();
  await page.keyboard.press('Enter');
  await form.waitFor();
  await page.keyboard.press('Escape');
  await button(page, 'Add service').and(page.locator(':focus')).waitFor();
  assert(
    !(await page.locator('body').innerText()).includes(
      'SYNTHETIC-LICENSE-TEST',
    ),
  );
  await page.close();
  console.log(
    'Healthcare service Chromium workflow passed: catalog setup, service lifecycle, assignments, activity, bilingual reflow and focus.',
  );
}
const goCategories = (page) =>
  page.goto(browserOrigin + '/admin/service-categories');
async function confirmCategory(page, row, label) {
  await button(row, label).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').selectOption('OTHER');
  await button(dialog, 'Confirm').click();
  await dialog.waitFor({ state: 'hidden' });
}

export async function serviceGuardsBrowser(browser, fixture) {
  const signIn = () =>
    login(
      browser,
      'fixture.admin',
      fixture.password,
      fixture.nextAdminCode(),
      'admin',
    );
  const first = await signIn();
  const second = await signIn();
  const doctor = await login(
    browser,
    fixture.doctor.username,
    fixture.password,
    fixture.nextDoctorCode(),
    'doctor',
  );
  await doctor.goto(browserOrigin + fixture.servicePath);
  await doctor
    .getByRole('heading', { name: 'Access restricted', exact: true })
    .waitFor();
  await doctor.close();

  for (const page of [first, second]) {
    await page.goto(browserOrigin + fixture.servicePath);
    await button(page, 'Service Details').click();
    await button(page, 'Edit service').click();
    await page.getByRole('dialog').waitFor();
  }
  const firstForm = first.getByRole('dialog');
  await firstForm.getByLabel('Estimated duration in minutes').fill('0');
  await button(firstForm, 'Save').click();
  assert.equal(
    await firstForm
      .getByLabel('Estimated duration in minutes')
      .evaluate((element) => element.validity.rangeUnderflow),
    true,
  );
  await firstForm.getByLabel('Estimated duration in minutes').fill('43');
  await button(firstForm, 'Save').click();
  await firstForm.waitFor({ state: 'hidden' });
  const secondForm = second.getByRole('dialog');
  await secondForm.getByLabel('Estimated duration in minutes').fill('44');
  await button(secondForm, 'Save').click();
  await secondForm.getByRole('alert').waitFor();
  assert(
    (await secondForm.getByRole('alert').innerText()).includes(
      'record changed',
    ),
  );
  await second.close();

  await button(first, 'Assigned Doctors').click();
  await first.getByLabel('Search Doctors').fill('Synthetic');
  await first
    .getByRole('button', { name: 'Apply filters', exact: true })
    .click();
  const candidate = first
    .locator('li')
    .filter({ hasText: 'Synthetic Provider' });
  await button(candidate, 'Assign Doctor').click();
  await firstForm.getByLabel('Reason').selectOption('OTHER');
  await button(firstForm, 'Confirm').click();
  await firstForm.waitFor({ state: 'hidden' });
  await first.goto(browserOrigin + fixture.doctorPath);
  await confirm(first, 'Change operational status', async (dialog) => {
    await dialog.getByLabel('Operational status').selectOption('UNAVAILABLE');
  });
  await first.goto(browserOrigin + fixture.servicePath);
  await text(first, 'Not currently deliverable').waitFor();
  await button(first, 'Assigned Doctors').click();
  await first
    .getByText(/Active · Doctor is not operationally active/)
    .waitFor();

  await goCategories(first);
  const category = first.locator('li').filter({ hasText: 'FIXTURE_CARE' });
  await category
    .getByRole('link', { name: 'View dependent services' })
    .waitFor();
  assert.equal(await button(category, 'Archive category').isDisabled(), true);
  await button(first, 'Add category').click();
  await firstForm.getByLabel('Category code').fill('fixture_care');
  await firstForm.getByLabel('Name').fill('Synthetic duplicate');
  await button(firstForm, 'Save').click();
  await firstForm.getByRole('alert').waitFor();
  first.once('dialog', (dialog) => dialog.accept());
  await button(firstForm, 'Cancel').click();
  await firstForm.waitFor({ state: 'hidden' });

  await fixture.dropIndex();
  try {
    await first.goto(browserOrigin + path);
    await text(
      first,
      'Service management changes require verified database indexes.',
    ).waitFor();
    assert.equal(await button(first, 'Add service').isDisabled(), true);
  } finally {
    await fixture.restoreIndex();
  }
  await first.close();
  console.log(
    'Healthcare service Chromium guards passed: role denial, duration, stale edit, dynamic eligibility, dependency protection, duplicate category and index gating.',
  );
}
