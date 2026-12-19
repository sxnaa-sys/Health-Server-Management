/* global document, innerWidth */
import assert from 'node:assert/strict';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const directory = process.env.MANITO_ROUTE_REVIEW_DIR;
const origin = 'http://127.0.0.1:27347';

// Capture only explicitly selected synthetic views, never authentication
// material, API bodies, session state or query strings in the inventory.
export async function inspectView(page, name) {
  if (!directory) return;
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(
    new URL(page.url()).origin,
    name.startsWith('dev-') ? 'http://127.0.0.1:27348' : origin,
  );
  assert.match(name, /^[a-z0-9-]+$/);
  await mkdir(directory, { recursive: true });
  const original = page.viewportSize();
  await page.locator('main').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1366, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          globalThis.requestAnimationFrame(() =>
            globalThis.requestAnimationFrame(resolve),
          ),
        ),
    );
    const snapshot = await page.evaluate(() => {
      const visible = (selector) =>
        [...document.querySelectorAll(selector)].filter(
          (node) =>
            node.checkVisibility({ visibilityProperty: true }) &&
            node.getClientRects().length,
        );
      const named = (node) =>
        node.labels?.length ||
        node.getAttribute('aria-label') ||
        node.getAttribute('aria-labelledby') ||
        node.title ||
        node.innerText?.trim() ||
        node.querySelector('img[alt]');
      return {
        lang: document.documentElement.lang,
        overflow: Math.max(
          0,
          document.documentElement.scrollWidth - innerWidth,
        ),
        h1: visible('h1').length,
        alerts: visible('[role=alert]').length,
        unlabeled: visible(
          'button,input:not([type=hidden]),select,textarea,a[href]',
        )
          .filter((node) => !named(node))
          .map((node) => node.localName + ' ' + (node.name || node.className))
          .slice(0, 8),
        missingAlt: visible('img:not([alt])').length,
        api: performance
          .getEntriesByType('resource')
          .filter((entry) => entry.name.includes('/api/')).length,
        untranslated: [
          ...new Set(
            document.body.innerText.match(
              /\b(?:healthRecords|adminAppointments|doctorAppointments|patientLive|staffAuth|patientDirectory|doctorRecords|consultations|notificationManagement|serviceAccess|guardianAccess|patientBooking)\.[\w.-]+/g,
            ) ?? [],
          ),
        ],
        heapMiB: Math.round(performance.memory.usedJSHeapSize / 1048576),
      };
    });
    const file = name + '-' + snapshot.lang + '-' + width;
    await page.screenshot({
      path: join(directory, file + '.png'),
      fullPage: true,
      animations: 'disabled',
      mask: [
        page.locator('input[type=password], input[autocomplete=one-time-code]'),
      ],
    });
    await appendFile(
      join(directory, 'checks.jsonl'),
      JSON.stringify({ name, width, ...snapshot }) + '\n',
    );
  }
  await page.setViewportSize(original);
}

export async function inspectRoutes(
  source,
  prefix,
  routes,
  { anonymous = false, child = false, agendaDate } = {},
) {
  if (!directory) return;
  assert.equal(process.env.NODE_ENV, 'test');
  const browser = source.context().browser();
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    timezoneId: 'Asia/Manila',
  });
  try {
    if (!anonymous)
      await context.addCookies(await source.context().cookies(origin));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', () => {
      throw new Error('Uncaught script error during route review');
    });
    for (const language of ['fil', 'en']) {
      await page.goto(origin + '/');
      await page.evaluate(
        (lang) => localStorage.setItem('manito-health-language', lang),
        language,
      );
      for (const entry of routes) {
        const [name, path] =
          typeof entry === 'string'
            ? [entry.replaceAll('/', '-'), prefix + '/' + entry]
            : entry;
        assert(path.startsWith('/') && !path.startsWith('//'));
        await page.goto(origin + path);
        if (
          agendaDate &&
          ['appointments/daily', 'appointments/weekly'].includes(entry)
        ) {
          await page.locator('main input[type="date"]').fill(agendaDate);
        }
        if (child) {
          await page
            .locator('main select[aria-labelledby=child-appointment-recipient]')
            .selectOption({ index: 1 });
          if (path !== '/patient/child-appointments')
            await page
              .locator('main a[href="' + path + '"]')
              .first()
              .click();
        }
        await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('html').getAttribute('lang'), language);
        assert.equal(
          new URL(page.url()).pathname,
          new URL(path, origin).pathname,
        );
        await inspectView(page, (prefix ? prefix.slice(1) + '-' : '') + name);
      }
    }
  } finally {
    await context.close();
  }
}
