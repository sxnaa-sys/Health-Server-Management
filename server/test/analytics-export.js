import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import mongoose from 'mongoose';
import { chromium } from 'playwright';
import { AuditLog, PatientProfile } from '../src/auth/models.js';
import { HealthcareService } from '../src/catalog/models.js';
import { manilaDate } from '../src/auth/policy.js';
import { shiftDay } from '../src/scheduling/rules.js';
import { browserOrigin, withRecordBrowser } from './records.browser.js';
import { reportingKeyboard } from './reporting-keyboard.browser.js';
import { exerciseActualRenderer } from './reporting-renderer.js';
import { exerciseCriticalSnapshots } from './reporting-snapshot-closure.js';
import { exerciseDeliveryClosure } from './reporting-delivery-closure.js';

const root = '/admin/reporting';
const bytes = (res, done) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.once('error', done);
  res.once('end', () => done(null, Buffer.concat(chunks)));
};

export async function exerciseAnalyticsExport({
  exportReportingApp,
  snapshotReportingApp,
  faultReportingApp,
  disabledApp,
  browserAuth,
  env,
  ownerAgent,
  guardianAgent,
  adminContext,
  read,
  post,
  username,
  password,
  clock,
  setClock,
  code,
  result,
}) {
  const advance = (seconds = 61) => setClock(clock() + seconds * 1000);
  async function signIn(target = exportReportingApp) {
    const agent = request.agent(target);
    result(await post(agent, '/login', { identifier: username, password }));
    await read(agent, root + '/metrics').expect(401);
    const proof = await post(agent, '/mfa/verify', { code: code() });
    result(proof);
    const cookie = proof.headers['set-cookie']
      .find((item) => item.startsWith(env.SESSION_COOKIE_NAME + '='))
      .split(';')[0];
    return { agent, cookie };
  }
  const startRequest = async (agent, path, input, raw = false) => {
    const { csrfToken } = result(await read(agent, '/csrf').expect(200));
    const submission = agent
      .post('/api/auth' + root + path)
      .set('Origin', env.CLIENT_URL)
      .set('X-CSRF-Token', csrfToken);
    if (raw) submission.type('json');
    return { submission: submission.send(input).buffer(true).parse(bytes) };
  };
  const render = async (...args) => (await startRequest(...args)).submission;
  const endDate = shiftDay(
    manilaDate(new Date(clock())).slice(0, 7) + '-01',
    -1,
  );
  const scope = {
    startDate: endDate.slice(0, 7) + '-01',
    endDate,
    granularity: 'month',
  };
  const registration = {
    ...scope,
    report: 'patient_registration_trend',
    locale: 'fil',
  };
  const withheld = { ...scope, report: 'doctor_workload', locale: 'fil' };
  const cases = [];
  for (const agent of [
    request.agent(exportReportingApp),
    ownerAgent,
    guardianAgent,
  ]) {
    const attempt = await render(agent, '/export/csv', registration);
    assert([401, 403].includes(attempt.status));
    assert(!attempt.headers['content-disposition']);
  }
  const disabled = await render(
    request.agent(disabledApp),
    '/export/csv',
    registration,
  );
  assert.equal(disabled.status, 404);
  cases.push('Anonymous, Patient, Guardian, and disabled export denied');
  advance();
  let { agent, cookie } = await signIn();
  const authenticatedAt = clock();
  await agent
    .post('/api/auth' + root + '/export/csv')
    .set('Origin', env.CLIENT_URL)
    .send(registration)
    .expect(403);
  for (const input of [
    { ...registration, columns: ['value'] },
    { ...registration, granularity: 'hour' },
    { ...registration, report: 'patient_id' },
    { ...registration, locale: 'unsupported' },
    { ...registration, startDate: '2026-02-30' },
    { ...registration, granularity: { unexpected: 'day' } },
  ]) {
    const invalid = await render(agent, '/export/csv', input);
    assert.equal(invalid.status, 400);
    assert(!invalid.headers['content-disposition']);
  }
  const duplicate = await render(
    agent,
    '/export/csv',
    JSON.stringify(registration).replace(/}$/, ',"locale":"en"}'),
    true,
  );
  assert.equal(duplicate.status, 400);
  cases.push(
    'CSRF and strict report, column, duplicate-field and granularity validation',
  );
  const original = result(
    await read(agent, root + '/patients/registrations')
      .query(scope)
      .expect(200),
  );
  assert.equal(original.availability, 'available');
  const csv = await render(agent, '/export/csv', registration);
  assert.equal(csv.status, 200, csv.body.toString());
  assert.equal(csv.headers['cache-control'], 'no-store');
  assert.match(
    csv.headers['content-disposition'],
    /manito-patient_registration_trend\.csv/,
  );
  assert(csv.body.toString().includes(',' + original.result + ',"available",'));
  const pdf = await render(agent, '/export/pdf', registration);
  assert.equal(pdf.status, 200, pdf.body.subarray(0, 250).toString());
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  const text = execFileSync('pdftotext', ['-', '-'], {
    input: pdf.body,
  }).toString();
  assert.match(text, /Sintetikong ulat/);
  assert.match(text, /Pahina\s+1\s*\/\s*1/);
  assert.match(text, new RegExp('\\b' + original.result + ' Bilang'));
  const print = await render(agent, '/print', registration);
  assert.equal(print.status, 200, print.body.subarray(0, 250).toString());
  assert.match(print.body.toString(), /lang="fil"/);
  assert.match(print.body.toString(), /<th scope="col">/);
  assert(print.body.toString().includes('>' + original.result + ' Bilang<'));
  const limited = await render(agent, '/export/csv', registration);
  assert.equal(limited.status, 429);
  cases.push(
    'Released Filipino CSV, PDF and A4 print agree with the authenticated API',
    'Export formats share a bounded quota',
  );
  advance();
  const withheldCsv = await render(agent, '/export/csv', withheld);
  assert.equal(withheldCsv.status, 200, withheldCsv.body.toString());
  assert(withheldCsv.body.toString().includes(',"withheld",,,'));
  assert(!withheldCsv.body.toString().includes(',"available",'));
  const withheldPdf = await render(agent, '/export/pdf', {
    ...withheld,
    granularity: 'day',
  });
  assert.equal(
    withheldPdf.status,
    200,
    withheldPdf.body.subarray(0, 250).toString(),
  );
  const withheldText = execFileSync('pdftotext', ['-', '-'], {
    input: withheldPdf.body,
  }).toString();
  assert.match(withheldText, /Hindi inilalabas para\s+sa pagkapribado/);
  assert.match(withheldText, /Pahina\s+2\s*\//);
  assert.doesNotMatch(withheldText, /SYNTHETIC_PRIVATE|passwordHash|claimId/i);
  const withheldPrint = await render(agent, '/print', withheld);
  assert.equal(withheldPrint.status, 200);
  assert.match(
    withheldPrint.body.toString().split('<main>')[1],
    /Hindi inilalabas para sa pagkapribado/,
  );
  if (process.env.MANITO_SYNTHETIC_EXPORT_ARTIFACTS) {
    const dir = process.env.MANITO_SYNTHETIC_EXPORT_ARTIFACTS;
    await writeFile(join(dir, 'registration.pdf'), pdf.body);
    await writeFile(join(dir, 'withheld.pdf'), withheldPdf.body);
    await writeFile(join(dir, 'print.html'), print.body);
  }
  cases.push(
    'Withheld numerics remain absent in CSV, multi-page Filipino PDF and print',
  );

  setClock(authenticatedAt + 299_000);
  assert.equal((await render(agent, '/export/csv', registration)).status, 200);
  setClock(authenticatedAt + 300_000);
  for (const path of ['/export/csv', '/export/pdf', '/print']) {
    const stale = await render(agent, path, registration);
    assert.equal(stale.status, 403);
    assert.equal(JSON.parse(stale.body).error.code, 'MFA_REQUIRED');
    assert(!stale.headers['content-disposition']);
  }
  advance();
  ({ agent, cookie } = await signIn());
  const create = AuditLog.create;
  try {
    AuditLog.create = async function (rows, options) {
      if (rows[0]?.reportingAccess?.operation === 'REPORT_EXPORT')
        throw new Error('Synthetic audit failure');
      return create.call(this, rows, options);
    };
    for (const path of ['/export/csv', '/export/pdf', '/print']) {
      const closed = await render(agent, path, registration);
      assert.equal(closed.status, 503);
      assert.equal(
        JSON.parse(closed.body).error.code,
        'REPORTING_AUDIT_UNAVAILABLE',
      );
      assert(!closed.headers['content-disposition']);
    }
  } finally {
    AuditLog.create = create;
  }
  const audits = await AuditLog.find(
    { 'reportingAccess.operation': 'REPORT_EXPORT' },
    'reportingAccess outcome',
  ).lean();
  for (const format of ['csv', 'pdf', 'print'])
    assert(
      audits.some(
        ({ reportingAccess, outcome }) =>
          outcome === 'SUCCESS' &&
          reportingAccess.format === format &&
          reportingAccess.locale === 'fil',
      ),
    );
  assert.doesNotMatch(
    JSON.stringify(audits),
    /SYNTHETIC_PRIVATE|passwordHash|claimId/,
  );
  cases.push('Stale MFA and mandatory-audit failures yield no file');
  advance();
  const launch = chromium.launch;
  try {
    chromium.launch = async () => {
      throw new Error('Synthetic renderer failure');
    };
    const failure = await render(agent, '/export/pdf', registration);
    assert.equal(failure.status, 503);
    assert.equal(
      JSON.parse(failure.body).error.code,
      'REPORTING_EXPORT_GENERATION',
    );
    assert(!failure.headers['content-disposition']);
  } finally {
    chromium.launch = launch;
  }
  cases.push(
    'Renderer failure withheld the attachment and returned a sanitized response',
  );
  advance();
  const startSession = mongoose.connection.startSession;
  try {
    mongoose.connection.startSession = async function (...args) {
      const session = await startSession.apply(this, args);
      session.commitTransaction = async () => {
        throw new Error('Synthetic commit failure');
      };
      return session;
    };
    const failedCommit = await render(agent, '/print', registration);
    assert.equal(failedCommit.status, 503);
    assert(!failedCommit.headers['content-disposition']);
    assert.equal(
      JSON.parse(failedCommit.body).error.code,
      'REPORTING_UNAVAILABLE',
    );
  } finally {
    mongoose.connection.startSession = startSession;
  }
  cases.push(
    'Commit failure rolled back prepared content and prevented response',
  );
  const timezones = [];
  if (browserAuth)
    await withRecordBrowser(browserAuth, async (browser) => {
      const outputs = [];
      for (const timezoneId of ['Asia/Manila', 'America/Los_Angeles']) {
        const context = await browser.newContext({
          timezoneId,
          viewport: { width: 390, height: 844 },
          acceptDownloads: true,
        });
        try {
          const [name, value] = cookie.split('=', 2);
          await context.addCookies([{ name, value, url: browserOrigin }]);
          const page = await context.newPage();
          await page.goto(browserOrigin + '/admin/reports');
          await page.getByRole('tab', { name: 'Overview' }).waitFor();
          await page.getByRole('table', { name: 'Current overview' }).waitFor();
          const patientTab = page.getByRole('tab', {
            name: 'Patients',
            exact: true,
          });
          await page
            .getByRole('tab', { name: 'Overview', exact: true })
            .press('ArrowRight');
          await patientTab.press('Enter');
          assert.equal(await patientTab.getAttribute('aria-selected'), 'true');
          const startDate = page.locator('input[type="date"]').first();
          await startDate.waitFor({ timeout: 5000 });
          outputs.push([
            await startDate.inputValue(),
            await page.locator('input[type="date"]').nth(1).inputValue(),
          ]);
          const trigger = page.getByRole('button', { name: 'Export report' });
          await trigger.waitFor();
          for (const width of [320, 390, 768, 1280]) {
            await page.setViewportSize({ width, height: 844 });
            try {
              await page.waitForFunction(
                () =>
                  globalThis.document.documentElement.scrollWidth <=
                  globalThis.innerWidth,
                undefined,
                { timeout: 3000 },
              );
            } catch {
              const elements = await page.evaluate(() =>
                [...globalThis.document.querySelectorAll('*')]
                  .filter((el) => {
                    const rect = el.getBoundingClientRect();
                    return rect.right > globalThis.innerWidth && rect.width > 2;
                  })
                  .slice(0, 10)
                  .map((el) => [
                    el.tagName,
                    el.getAttribute('class'),
                    el.getBoundingClientRect().right,
                  ]),
              );
              assert.fail(
                `Viewport ${width} horizontally overflows: ${JSON.stringify(elements)}`,
              );
            }
          }
          await page.setViewportSize({ width: 390, height: 844 });
          if (timezoneId === 'Asia/Manila') {
            await trigger.focus();
            await page.keyboard.press('Enter');
            await page.getByRole('dialog').waitFor();
            await page.keyboard.press('Escape');
            await page.waitForFunction(
              (el) => el === globalThis.document.activeElement,
              await trigger.elementHandle(),
            );
            await trigger.click();
            const downloading = page.waitForEvent('download');
            await page.getByRole('button', { name: 'Prepare report' }).click();
            assert.equal(
              (await downloading).suggestedFilename(),
              'manito-patient_registration_trend.csv',
            );
            await trigger.click();
            await page.getByLabel('Export format').selectOption('print');
            await page.getByRole('button', { name: 'Prepare report' }).click();
            await page
              .frameLocator('iframe[title="Printable report"]')
              .getByRole('table')
              .first()
              .waitFor();
            await page.emulateMedia({ media: 'print' });
            if (process.env.MANITO_SYNTHETIC_EXPORT_ARTIFACTS)
              await page.screenshot({
                path: join(
                  process.env.MANITO_SYNTHETIC_EXPORT_ARTIFACTS,
                  'print-preview.png',
                ),
              });
            await page.emulateMedia({ media: 'screen' });
            await page.keyboard.press('Escape');
            await page.getByLabel('Interface language').selectOption('fil');
            const translatedTable = page.getByRole('table', {
              name: 'Takbo ng paglikha ng profile ng pasyente',
              exact: true,
            });
            await translatedTable.waitFor();
            await translatedTable
              .getByRole('cell', { name: String(original.result), exact: true })
              .waitFor();
            assert.equal(
              await page.locator('html').getAttribute('lang'),
              'fil',
            );
          }
          if (timezoneId === 'America/Los_Angeles') {
            await page.route('**/api/auth/admin/reporting/metrics', (route) =>
              route.fulfill({
                status: 404,
                json: { ok: false, error: { code: 'NOT_FOUND' } },
              }),
            );
            await page.reload();
            await page
              .getByText('Reporting unavailable', { exact: true })
              .waitFor();
            assert.equal(await page.getByRole('tab').count(), 0);
          }
          timezones.push(timezoneId);
        } finally {
          await context.close();
        }
      }
      assert.deepEqual(outputs, [
        [scope.startDate, scope.endDate],
        [scope.startDate, scope.endDate],
      ]);
      cases.push(
        'Mobile Chromium, keyboard tabs and focus, CSV download, print preview and Manila-equivalent periods',
      );
      advance();
      const keyboardSession = await signIn();
      await reportingKeyboard(browser, keyboardSession.cookie);
      cases.push(
        'Keyboard-only shell navigation, filters, report table, three export preparations, and sign out',
      );
    });
  advance();
  ({ agent } = await signIn());
  const writeAudit = AuditLog.create;
  try {
    AuditLog.create = async function (rows, options) {
      if (rows[0]?.reportingAccess?.operation === 'REPORT_EXPORT') {
        const logout = await post(agent, '/logout', {});
        assert.equal(logout.status, 204);
      }
      return writeAudit.call(this, rows, options);
    };
    const revoked = await render(agent, '/export/csv', registration);
    assert.equal(revoked.status, 403, revoked.body.toString());
    assert(!revoked.headers['content-disposition']);
    assert.equal(
      JSON.parse(revoked.body).error.code,
      'REPORTING_EXPORT_DENIED',
    );
  } finally {
    AuditLog.create = writeAudit;
  }
  cases.push('Logout after generation and before audit prevents delivery');
  advance();
  ({ agent } = await signIn());
  const patient = await PatientProfile.collection.findOne({
    status: { $in: ['ACTIVE', null] },
    archivedAt: { $exists: false },
  });
  const service = await HealthcareService.collection.findOne({
    status: 'ACTIVE',
    archivedAt: { $exists: false },
  });
  assert(patient && service);
  const archive = async () => {
    await PatientProfile.collection.updateOne(
      { _id: patient._id },
      {
        $set: { status: 'ARCHIVED', archivedAt: new Date(clock()) },
      },
    );
    await HealthcareService.collection.updateOne(
      { _id: service._id },
      {
        $set: { status: 'INACTIVE' },
      },
    );
  };
  const restore = async () => {
    await PatientProfile.collection.updateOne(
      { _id: patient._id },
      {
        $unset: {
          archivedAt: '',
          ...(!Object.hasOwn(patient, 'status') && { status: '' }),
        },
        ...(Object.hasOwn(patient, 'status') && {
          $set: { status: patient.status },
        }),
      },
    );
    await HealthcareService.collection.updateOne(
      { _id: service._id },
      {
        $set: { status: 'ACTIVE' },
      },
    );
  };
  const overview = { report: 'overview_current', locale: 'en' };
  const readCsv = async () => {
    const response = await render(agent, '/export/csv', overview);
    assert.equal(response.status, 200, response.body.toString());
    return response.body
      .toString()
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, 'GENERATED_AT');
  };
  async function withMutationAfterFirstSource(change) {
    const aggregate = PatientProfile.aggregate;
    let changed = false;
    try {
      PatientProfile.aggregate = function (...args) {
        const query = aggregate.apply(this, args);
        const execute = query.exec.bind(query);
        query.exec = async () => {
          const rows = await execute();
          if (!changed) {
            changed = true;
            await change();
          }
          return rows;
        };
        return query;
      };
      const file = await readCsv();
      assert(changed);
      return file;
    } finally {
      PatientProfile.aggregate = aggregate;
    }
  }
  try {
    const before = await readCsv();
    assert.equal(await withMutationAfterFirstSource(archive), before);
    const archived = await readCsv();
    assert.notEqual(archived, before);
    advance();
    assert.equal(await withMutationAfterFirstSource(restore), archived);
    assert.equal(await readCsv(), before);
  } finally {
    await restore();
  }
  cases.push(
    'CSV overview held one snapshot through synchronized Patient archival and restoration and service-status changes',
  );
  advance();
  const rendererServer = exportReportingApp.listen(0, '127.0.0.1');
  let renderer;
  try {
    await once(rendererServer, 'listening');
    ({ agent } = await signIn(rendererServer));
    renderer = await exerciseActualRenderer({
      render,
      agent,
      registration,
      startRequest,
      advance,
    });
  } finally {
    await new Promise((resolve) => rendererServer.close(resolve));
  }
  if (renderer.status === 'passed')
    cases.push(
      'Actual sandboxed Chromium process crash, recovery, deadline and disconnected-client cleanup',
    );
  const snapshots = await exerciseCriticalSnapshots({
    read,
    result,
    render,
    signIn: () => signIn(snapshotReportingApp),
    advance,
    scope,
  });
  const deliveryFailureMatrix = await exerciseDeliveryClosure({
    signIn: () => signIn(faultReportingApp),
    advance,
    render,
    registration,
    adminId: adminContext.principal.userId,
  });
  return { cases, timezones, renderer, snapshots, deliveryFailureMatrix };
}
