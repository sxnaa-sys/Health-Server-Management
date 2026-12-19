import { createServer } from 'vite';
import { chromium } from 'playwright';
import { inspectView } from '../server/test/route-review.browser.js';
import assert from 'node:assert/strict';
assert.equal(process.env.NODE_ENV, 'test');
assert(process.env.MANITO_ROUTE_REVIEW_DIR);
const server = await createServer({
  root: 'client',
  server: { host: '127.0.0.1', port: 27348, strictPort: true, hmr: false },
});
await server.listen();
const origin = 'http://127.0.0.1:27348';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.route('**/*', (route) => {
    const addr = new URL(route.request().url());
    if (addr.pathname.startsWith('/api/'))
      return route.fulfill({
        status: 503,
        json: { ok: false, error: { code: 'SERVICE_UNAVAILABLE' } },
      });
    return addr.origin === origin ? route.continue() : route.abort();
  });
  const screens = [
    '',
    'brand',
    'components',
    'auth',
    ...[
      'dashboard',
      'appointments',
      'patients',
      'doctors',
      'services',
      'sms',
      'reports',
      'users',
      'audit-logs',
      'settings',
      'profile',
    ].map((x) => 'admin/' + x),
    ...[
      'dashboard',
      'appointments',
      'appointments/APT-DEMO-004',
      'schedule',
      'patients',
      'patients/PAT-DEMO-001',
      'consultations',
      'consultations/CON-DEMO-001',
      'profile',
      'settings',
    ].map((x) => 'doctor/' + x),
    ...[
      'dashboard',
      'appointments',
      'appointments/new',
      'appointments/APT-DEMO-001',
      'records',
      'records/REC-DEMO-001',
      'child-appointments',
      'notifications',
      'profile',
      'settings',
      'settings/reminders',
      'help',
    ].map((x) => 'patient/' + x),
  ];
  for (const lang of ['en', 'fil']) {
    await page.goto(origin);
    await page.evaluate(
      (lang) => localStorage.setItem('manito-health-language', lang),
      lang,
    );
    for (const section of screens) {
      const path = '/dev' + (section ? '/' + section : '');
      await page.goto(origin + path);
      await page.waitForLoadState('networkidle');
      assert.equal(new URL(page.url()).pathname, path);
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      await inspectView(
        page,
        'dev-' + (section.toLowerCase().replaceAll('/', '-') || 'home'),
      );
    }
  }
} finally {
  await browser.close();
  await server.close();
}
