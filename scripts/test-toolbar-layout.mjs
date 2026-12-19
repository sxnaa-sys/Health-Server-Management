import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const origin = 'http://127.0.0.1:27348';
const output = '.tmp/final/toolbar-check';
const service = 'admin/services/' + 'b'.repeat(24);
await mkdir(output, { recursive: true });
const server = await createServer({
  root: 'client',
  server: { host: '127.0.0.1', port: 27348, strictPort: true, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({
    reducedMotion: 'reduce',
    timezoneId: 'Asia/Manila',
  });
  page.setDefaultTimeout(4500);
  let role = 'DOCTOR';
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (!path.startsWith('/api/')) return route.continue();
    const ok = (data) => route.fulfill({ json: { ok: true, data } });
    const now = Date.now();
    if (path === '/api/auth/me')
      return ok({
        authenticationState: 'AUTHENTICATED',
        user: {
          role,
          id: 'a'.repeat(24),
          displayName: 'Demo',
          maskedMobile: null,
          emailVerified: true,
        },
        session: {
          serverTime: now,
          idleExpiresAt: now + 1800000,
          absoluteExpiresAt: now + 43200000,
        },
      });
    if (path.endsWith('/specialties') && url.searchParams.get('search')) {
      const page = Number(url.searchParams.get('page'));
      return ok({
        rows: [{ _id: String(page), name: 'Synthetic ' + page }],
        page,
        size: 1,
        total: 2,
      });
    }
    if (path.endsWith('/calendar')) return ok({ rows: [] });
    if (path.endsWith('/profiles'))
      return ok([
        { id: 'c'.repeat(24), kind: 'own', displayName: 'Synthetic patient' },
      ]);
    if (path.endsWith('/booking-options')) return ok({ maxDays: 14 });
    if (path.endsWith('/' + service))
      return ok({
        name: 'Synthetic service',
        status: 'ACTIVE',
        durationMinutes: 20,
        serviceId: 'Synthetic',
      });
    if (
      [
        '/daily',
        '/patient/appointments',
        '/candidates',
        '/assignments',
        '/directory/services',
        '/specialties',
        '/schedules',
      ].some((suffix) => path.endsWith(suffix))
    )
      return ok({ rows: [], total: 0, page: 1, size: 20 });
    if (
      ['/accounts', '/security/sessions', '/security/activity'].some((suffix) =>
        path.endsWith(suffix),
      )
    )
      return ok([]);
    return route.fulfill({
      status: 409,
      json: { ok: false, error: { code: 'PROFILE_INCOMPLETE' } },
    });
  });
  for (const lang of ['en', 'fil']) {
    await page.goto(origin);
    await page.evaluate(
      (l) => globalThis.localStorage.setItem('manito-health-language', l),
      lang,
    );
    for (const user of ['DOCTOR', 'ADMIN', 'PATIENT']) {
      role = user;
      await checkSettings(page, lang, role.toLowerCase());
    }
    if (process.argv.includes('--settings')) continue;
    for (const [route, selector] of [
      ['doctor/schedule', 'main section'],
      ['doctor/appointments/weekly', 'main section:has(input[type=date])'],
      ['admin/schedules', 'main section'],
      ['doctor/appointments/daily', 'main section:has(input[type=date])'],
      [service, 'main form.mh-field-toolbar'],
      ['patient/appointments/new', 'main form.mh-field-toolbar'],
      ['admin/users', 'main form'],
      ['patient/appointments', 'main .patient-appointments-filters'],
      ['dev/patient/appointments', 'main .mh-inline:has(.patient-filter)'],
    ]) {
      role = route.startsWith('admin')
        ? 'ADMIN'
        : route.startsWith('patient')
          ? 'PATIENT'
          : 'DOCTOR';
      await page.goto(origin + '/' + route, { waitUntil: 'networkidle' });
      if (route === service)
        await page.locator('main nav button[aria-pressed]').nth(2).click();
      if (route === 'patient/appointments/new')
        await page.locator('.booking-actions button').click();
      if (route === 'admin/schedules') {
        await page.locator('main button[aria-pressed]').nth(1).click();
        await page.locator('main summary').first().click();
      }
      const panel = page.locator(selector).first();
      await panel.waitFor();
      for (const width of [1366, 768, 360, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => globalThis.document.fonts.ready);
        const name = route.replaceAll('/', '-') + '-' + lang + '-' + width;
        await panel.screenshot({
          path: output + '/' + name + '.png',
          animations: 'disabled',
        });
        assert.equal(await page.locator('html').getAttribute('lang'), lang);
        assert(
          await page.evaluate(
            () =>
              globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
          ),
          name,
        );
        const dates = panel.locator('.mh-date-toolbar');
        if (await dates.count()) {
          const positions = await dates
            .locator('input,button')
            .evaluateAll((nodes) =>
              nodes.map((n) => {
                const { bottom, height } = n.getBoundingClientRect();
                return {
                  bottom,
                  height,
                  clipped: n.scrollWidth > n.clientWidth + 1,
                };
              }),
            );
          assert.equal(positions.length, 4);
          assert(
            positions.every((p) => p.height >= 44 && !p.clipped),
            name,
          );
          const [field, ...buttons] = positions;
          assert(
            buttons.every((p) => Math.abs(p.bottom - buttons[0].bottom) < 1),
            name,
          );
          if (width >= 768)
            assert(Math.abs(field.bottom - buttons[0].bottom) < 2, name);
          else assert(buttons[0].bottom - field.bottom >= 52, name);
        }
        for (const row of await panel
          .locator('details[open] .mh-field-toolbar')
          .all())
          await checkFields(row, name);
        if (!(await dates.count())) await checkFields(panel, name);
      }
      if (route === 'doctor/schedule') {
        const field = panel.locator('input[type=date]');
        const buttons = panel.locator('.mh-date-actions button');
        await field.fill('2026-12-19');
        // Chromium tabs through the individual native date segments.
        await field.focus();
        for (
          let i = 0;
          i < 5 &&
          (await field.evaluate(
            (node) => node === node.ownerDocument.activeElement,
          ));
          i++
        )
          await page.keyboard.press('Tab');
        assert(
          await buttons
            .first()
            .evaluate((node) => node === node.ownerDocument.activeElement),
        );
        await page.keyboard.press('Enter');
        assert.equal(await field.inputValue(), '2026-12-12');
        await buttons.last().click();
        assert.equal(await field.inputValue(), '2026-12-19');
      }
      if (route === 'admin/schedules') {
        const details = panel.locator('details[open]');
        assert.equal(await panel.locator('nav').count(), 1);
        const search = details.getByRole('textbox');
        await search.fill('Synthetic');
        await search.press('Enter');
        const pager = details.getByRole('navigation').getByRole('button');
        await details.getByText('Synthetic 1', { exact: true }).waitFor();
        await pager.last().click();
        await details.getByText('Synthetic 2', { exact: true }).waitFor();
        assert(await pager.last().isDisabled());
        await pager.first().click();
        await details.getByText('Synthetic 1', { exact: true }).waitFor();
      }
      console.log(lang, route, 'passed');
    }
  }
} finally {
  await browser?.close();
  await server.close();
}

async function checkFields(row, name) {
  const fields = await row
    .locator('input:not([type=hidden]), select, button, a.action')
    .evaluateAll((nodes) =>
      nodes.map((n) => {
        const { top, bottom } = n.getBoundingClientRect();
        return { top, bottom };
      }),
    );
  assert(fields.length >= 2, name);
  for (const a of fields)
    for (const b of fields)
      if (a.top < b.bottom && a.bottom > b.top)
        assert(Math.abs(a.bottom - b.bottom) < 3, name);
}

async function checkSettings(page, lang, role) {
  const staff = role !== 'patient';
  for (const path of staff
    ? ['settings', 'settings/security']
    : ['settings/security']) {
    await page.goto(origin + '/' + role + '/' + path, {
      waitUntil: 'networkidle',
    });
    const main = page.locator('main');
    const groups = main.locator('.security-section');
    await groups.first().waitFor();
    // Patient contact simulation is development-only.
    await groups.nth(1).waitFor();
    assert.equal(await groups.count(), 2);
    const panel = main.locator('.security-settings');
    const name = role + '-' + path.replace('/', '-') + '-' + lang;
    const buttons = panel.locator('.security-actions button');
    assert.equal(await buttons.count(), staff ? 6 : 4);
    for (const width of [1366, 1152, 768, 360, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => globalThis.document.fonts.ready);
      await panel.screenshot({
        path: output + '/' + name + '-' + width + '.png',
        animations: 'disabled',
      });
      const boxes = await buttons.evaluateAll((nodes) =>
        nodes.map((n) => {
          const { x, width, height } = n.getBoundingClientRect();
          return {
            x,
            width,
            height,
            overflow: n.scrollWidth > n.clientWidth + 1,
          };
        }),
      );
      assert(
        boxes.every(
          (b) =>
            !b.overflow &&
            b.height >= 44 &&
            Math.abs(b.width - boxes[0].width) < 1,
        ),
        name,
      );
      assert(
        boxes.every((b, i) => Math.abs(b.x - boxes[i % 2].x) < 1),
        name,
      );
      if (width <= 360) assert.equal(boxes[0].x, boxes[1].x);
      assert(
        await panel.evaluate(
          (n) =>
            n.scrollWidth <= n.clientWidth + 1 &&
            globalThis.document.documentElement.scrollWidth <=
              globalThis.innerWidth,
        ),
        name,
      );
    }
    const open = async (group, index) => {
      const button = group.locator('.security-actions button').nth(index);
      await button.press('Enter');
      const form = group.locator('form').first();
      await form.waitFor();
      assert(
        await form.evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
        name,
      );
      await form.locator('button[type=button]').last().click();
      await form.waitFor({ state: 'hidden' });
    };
    await open(groups.first(), 0);
    await open(groups.first(), 1);
    if (staff) {
      await open(groups.last(), 0);
      await open(groups.last(), 1);
    }
    console.log(name, 'passed');
  }
}
