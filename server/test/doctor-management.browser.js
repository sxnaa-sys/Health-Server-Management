import { inspectRoutes, inspectView } from './route-review.browser.js';
import assert from 'node:assert/strict';
import { browserOrigin, captureUiReview, login } from './records.browser.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const exact = (page, label) => page.getByText(label, { exact: true });
const go = (page, path) => page.goto(browserOrigin + path);

async function confirmation(page, action, fields) {
  await button(page, action).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await fields?.(dialog);
  await button(dialog, 'Confirm').click();
  try {
    await dialog.waitFor({ state: 'hidden' });
  } catch (error) {
    process.stderr.write(
      `Doctor management dialog remained open: ${(await dialog.innerText()).replaceAll(/\s+/g, ' ').slice(0, 500)}\n`,
    );
    throw error;
  }
}

export async function doctorManagementBrowser(
  browser,
  { password, trainee, clock },
) {
  const signIn = () =>
    login(browser, 'fixture.admin', password, clock(), 'admin');
  const page = await signIn();
  const detail = '/admin/doctors/' + trainee.id;
  await inspectRoutes(page, '/admin', [
    'doctors',
    'specialties',
    ['doctor', detail],
    ['invite', '/admin/doctors/invitations?action=add'],
  ]);
  await go(page, '/admin/doctors');
  await page
    .getByRole('heading', { name: 'Current Doctors', exact: true })
    .waitFor();
  if (process.env.MANITO_UI_REVIEW_DIR) {
    const { mkdir } = await import('node:fs/promises');
    const { join } = await import('node:path');
    await mkdir(process.env.MANITO_UI_REVIEW_DIR, { recursive: true });
    await page.screenshot({
      path: join(
        process.env.MANITO_UI_REVIEW_DIR,
        'administrator-doctor-directory.png',
      ),
      fullPage: true,
    });
  }
  await page.getByLabel('Search by name or code').fill('Browser Legacy');
  await page.getByLabel('Profile completeness').selectOption('incomplete');
  await button(page, 'Apply filters').click();
  await page
    .getByRole('link', { name: 'View profile for Synthetic Browser Legacy' })
    .click();
  await button(page, 'Professional Details').click();
  await button(page, 'Complete profile').click();
  await page.getByLabel('Professional title').fill('Synthetic browser title');
  await button(page, 'Synthetic edited specialty').first().click();
  await page
    .getByLabel('Professional license number')
    .fill('SYNTHETIC-BROWSER-LICENSE');
  await button(page, 'Save').click();
  await exact(page, 'Changes saved.').waitFor();
  await exact(page, '••••••••').waitFor();
  assert(
    !(await page.locator('body').innerText()).includes(
      'SYNTHETIC-BROWSER-LICENSE',
    ),
  );
  await button(page, 'Reveal license number').click();
  await exact(page, 'SYNTHETIC-BROWSER-LICENSE').waitFor();
  await page.keyboard.press('Escape');
  await exact(page, 'SYNTHETIC-BROWSER-LICENSE').waitFor({ state: 'hidden' });
  await button(page, 'Reveal license number')
    .and(page.locator(':focus'))
    .waitFor();
  if (process.env.MANITO_PHASE5_LICENSE_TIMER === '1') {
    await page.clock.install();
    await button(page, 'Reveal license number').click();
    await exact(page, 'SYNTHETIC-BROWSER-LICENSE').waitFor();
    await page.clock.fastForward(20_001);
    await exact(page, 'SYNTHETIC-BROWSER-LICENSE').waitFor({ state: 'hidden' });
    await button(page, 'Reveal license number')
      .and(page.locator(':focus'))
      .waitFor();
    console.log('Doctor license reveal expired and restored focus.');
  }

  await button(page, 'Verification').click();
  await confirmation(page, 'Submit for review', (dialog) =>
    dialog.getByLabel('Restricted review reason').fill('Synthetic submission'),
  );
  await confirmation(page, 'Approve verification', (dialog) =>
    dialog.getByLabel('Restricted review reason').fill('Synthetic decision'),
  );
  await button(page, 'Overview').click();
  await confirmation(page, 'Change operational status', (dialog) =>
    dialog.getByLabel('Operational status').selectOption('ACTIVE'),
  );
  await button(page, 'Publication').click();
  await page
    .getByRole('heading', { name: 'Administrator-only publication preview' })
    .waitFor();
  assert(
    !(await page.locator('body').innerText()).includes(
      'SYNTHETIC-BROWSER-LICENSE',
    ),
  );
  await confirmation(page, 'Approve publication');
  await confirmation(page, 'Withdraw publication');
  await button(page, 'Professional Details').click();
  await button(page, 'Edit').click();
  await page
    .getByLabel('New license number')
    .fill('SYNTHETIC-BROWSER-REPLACEMENT');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Save').click();
  await exact(page, '••••••••').waitFor();
  await button(page, 'Verification').click();
  await button(page, 'Submit for review').waitFor();

  const second = await signIn();
  await go(second, detail);
  for (const session of [page, second]) {
    await button(session, 'Professional Details').click();
    await button(session, 'Edit').click();
  }
  await page.getByLabel('Professional title').fill('Synthetic first edit');
  await button(page, 'Save').click();
  await exact(page, 'Synthetic first edit').waitFor();
  await second.getByLabel('Professional title').fill('Synthetic stale edit');
  await button(second, 'Save').click();
  await second
    .getByRole('alert')
    .getByText(/current record or eligibility has changed/)
    .waitFor();
  await second.close();
  clock(330_000);
  await button(page, 'Reveal license number').click();
  await page
    .getByRole('alert')
    .getByText(/recent staff MFA/)
    .waitFor();
  await page.close();

  const fresh = await signIn();
  await go(fresh, detail);
  await button(fresh, 'Professional Details').click();
  await button(fresh, 'Reveal license number').click();
  await exact(fresh, 'SYNTHETIC-BROWSER-REPLACEMENT').waitFor();
  await captureUiReview(fresh, 'administrator-doctor-profile');
  await fresh.keyboard.press('Escape');
  await button(fresh, 'Overview').click();
  await confirmation(fresh, 'Archive profile or entry', (dialog) =>
    dialog.getByLabel('Reason').selectOption('OTHER'),
  );
  await link(fresh, 'Back to Doctor directory').click();
  await button(fresh, 'Archived').click();
  await fresh
    .getByRole('link', { name: 'View profile for Synthetic Browser Legacy' })
    .click();
  await confirmation(fresh, 'Restore profile or entry', (dialog) =>
    dialog.getByLabel('Reason').selectOption('OTHER'),
  );
  await fresh.getByText('Inactive', { exact: true }).waitFor();

  await fresh.close();
  console.log(
    'Doctor management Chromium workflow passed: directory, legacy completion, MFA reveal, verification, publication, conflicts, archive and restoration.',
  );
}

export async function specialtyManagementBrowser(
  browser,
  { password, trainee, clock, doctorCode },
) {
  const fresh = await login(
    browser,
    'fixture.admin',
    password,
    clock(),
    'admin',
  );
  const clinician = await login(
    browser,
    trainee.username,
    password,
    doctorCode(),
    'doctor',
  );
  await go(fresh, '/admin/doctors/' + trainee.id);
  await button(fresh, 'Authentication Account').click();
  await confirmation(fresh, 'Suspend account', (dialog) =>
    dialog.getByLabel('Reason').selectOption('ACCESS_REVIEW'),
  );
  await go(clinician, '/doctor/dashboard');
  await clinician.waitForURL('**/login');
  await clinician.close();
  await confirmation(fresh, 'Reactivate account', (dialog) =>
    dialog.getByLabel('Reason').selectOption('ACCESS_REVIEW'),
  );
  const reactivated = await browser.newPage();
  await go(reactivated, '/login');
  await reactivated.locator('[autocomplete=username]').fill(trainee.username);
  await reactivated.locator('[autocomplete=current-password]').fill(password);
  await button(reactivated, 'Sign in').click();
  await reactivated.locator('#staff-code').waitFor();
  await reactivated.close();

  await go(fresh, '/admin/specialties');
  await confirmation(fresh, 'Add specialty', async (dialog) => {
    await dialog.getByLabel('Specialty code').fill('FIXTURE_BROWSER');
    await dialog.getByLabel('Name').fill('Synthetic browser specialty');
  });
  const row = fresh.locator('li').filter({ hasText: 'FIXTURE_BROWSER' });
  await row.waitFor();
  await button(row, 'Edit').click();
  const editor = fresh.getByRole('dialog');
  await editor.getByLabel('Name').fill('Synthetic renamed specialty');
  await button(editor, 'Confirm').click();
  await editor.waitFor({ state: 'hidden' });
  await button(row, 'Archive profile or entry').click();
  const archive = fresh.getByRole('dialog');
  await archive.getByLabel('Reason').selectOption('OTHER');
  await button(archive, 'Confirm').click();
  await archive.waitFor({ state: 'hidden' });
  await button(fresh, 'Archived').click();
  await button(row, 'Restore profile or entry').click();
  await archive.getByLabel('Reason').selectOption('OTHER');
  const restoration = fresh.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/api\/auth\/admin\/specialties\/.+\/restore$/.test(response.url()),
  );
  await button(archive, 'Confirm').click();
  const restored = await restoration;
  assert.equal(restored.status(), 200, (await restored.json()).error?.code);
  await archive.waitFor({ state: 'hidden' });

  await go(fresh, '/admin/doctors');
  for (const width of [390, 1280]) {
    await fresh.setViewportSize({ width, height: 900 });
    await fresh.getByRole('heading', { name: 'Doctor directory' }).waitFor();
    assert.equal(
      await fresh.evaluate(
        () =>
          globalThis.document.documentElement.scrollWidth >
          globalThis.innerWidth,
      ),
      false,
    );
  }
  await fresh.getByLabel('Interface language').selectOption('fil');
  await fresh
    .getByRole('heading', { name: 'Pamamahala ng mga Doktor' })
    .waitFor();
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'fil');
  await fresh.getByLabel('Wika ng interface').selectOption('en');
  await link(fresh, 'Invite Doctor').click();
  await fresh
    .getByRole('heading', { level: 1, name: 'Invite Doctor' })
    .waitFor();

  await fresh.locator('input[name=username]').fill('fixture.browser.invite');
  await fresh.locator('input[name=firstName]').fill('Synthetic');
  await fresh.locator('input[name=lastName]').fill('Invitation');
  await button(fresh, 'Create invitation').click();
  const firstLink = await fresh.getByLabel('Secure setup link').inputValue();
  const firstToken = new URLSearchParams(new URL(firstLink).hash.slice(1)).get(
    'invite',
  );
  await fresh.getByRole('button', { name: /^Account menu\s*·/ }).click();
  await fresh.getByRole('menuitem', { name: 'Sign out' }).click();
  await fresh.waitForURL('**/login');
  await fresh.close();
  const reopened = await login(
    browser,
    'fixture.admin',
    password,
    clock(),
    'admin',
  );
  await go(reopened, '/admin/doctors/invitations');
  const pending = reopened
    .locator('li')
    .filter({ hasText: 'fixture.browser.invite' });
  await pending.getByText('Invited').waitFor();
  await pending.getByText('Created', { exact: true }).waitFor();
  await pending.getByText('Expires', { exact: true }).waitFor();
  await captureUiReview(reopened, 'administrator-doctor-invitations');
  await inspectRoutes(reopened, '/admin', ['doctors/invitations']);
  assert.equal(await reopened.getByLabel('Secure setup link').count(), 0);
  await reopened.reload();
  await pending.getByText('Invited').waitFor();
  assert.equal(await reopened.getByLabel('Secure setup link').count(), 0);
  await button(pending, 'Regenerate link').click();
  const regenerate = reopened.getByRole('dialog');
  await regenerate.waitFor();
  await button(regenerate, 'Regenerate link').click();
  const regeneratedLink = await reopened
    .getByLabel('Secure setup link')
    .inputValue();
  const regeneratedToken = new URLSearchParams(
    new URL(regeneratedLink).hash.slice(1),
  ).get('invite');
  assert.notEqual(regeneratedToken, firstToken);
  const recipient = await browser.newPage();
  await recipient.goto(regeneratedLink);
  await recipient.locator('#staff-password').waitFor({ timeout: 8000 });
  assert.equal(new URL(recipient.url()).hash, '');
  await inspectView(recipient, 'doctor-setup');
  await recipient.getByLabel('Interface language').selectOption('fil');
  await inspectView(recipient, 'doctor-setup');
  await recipient.close();
  await button(reopened, 'Copy invitation link').click();
  await reopened.getByRole('status').waitFor();
  await reopened.close();
  console.log(
    'Doctor specialty Chromium workflow passed: account lifecycle, specialty management, invitations, bilingual reflow and keyboard focus.',
  );
}
