import { inspectView } from './route-review.browser.js';
import assert from 'node:assert/strict';
import { browserOrigin } from './records.browser.js';

async function tabTo(page, locator) {
  await locator.waitFor({ timeout: 8000 });
  for (let index = 0; index < 70; index += 1) {
    if (
      await locator.evaluate(
        (node) => node === globalThis.document.activeElement,
      )
    )
      return;
    await page.keyboard.press('Tab');
  }
  assert.fail('Keyboard did not reach ' + locator);
}

async function activate(page, locator) {
  await tabTo(page, locator);
  await page.keyboard.press('Enter');
}

export async function reportingKeyboard(browser, cookie) {
  const context = await browser.newContext({
    timezoneId: 'Asia/Manila',
    viewport: { width: 1280, height: 960 },
    acceptDownloads: true,
    reducedMotion: 'reduce',
  });
  try {
    const [name, value] = cookie.split('=', 2);
    await context.addCookies([{ name, value, url: browserOrigin }]);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const tab = (name) => page.getByRole('tab', { name, exact: true });
    await page.goto(browserOrigin + '/admin/dashboard');
    await activate(
      page,
      page.getByRole('link', { name: 'Reports & Analytics', exact: true }),
    );
    await page.waitForURL('**/admin/reports');
    await tabTo(page, tab('Overview'));
    await inspectView(page, 'admin-reports');
    for (const name of ['Patients', 'Appointments']) {
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        (node) => node === globalThis.document.activeElement,
        await tab(name).elementHandle(),
      );
    }
    await page.keyboard.press('Enter');
    await tab('Appointments')
      .and(page.locator('[aria-selected="true"]'))
      .waitFor();

    const report = page.getByRole('combobox', { name: 'Report', exact: true });
    await tabTo(page, report);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal(await report.inputValue(), 'appointment_request_activity');

    const preset = page.getByLabel('Period preset', { exact: true });
    await tabTo(page, preset);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    const start = page.getByLabel('Start date', { exact: true });
    await tabTo(page, start);
    const prior = await start.inputValue();
    await page.keyboard.press('ArrowUp');
    assert.notEqual(await start.inputValue(), prior);
    await page.keyboard.press('ArrowDown');
    assert.equal(await start.inputValue(), prior);
    const grouping = page.getByLabel('Group by', { exact: true });
    await tabTo(page, grouping);
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    assert.equal(await grouping.inputValue(), 'week');
    await activate(page, button('Apply filters'));
    const trend = page
      .locator('summary')
      .filter({ hasText: /^Trend data table$/ });
    await tabTo(page, trend);
    assert.equal(await trend.evaluate((node) => node.parentElement.open), true);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.equal(await trend.evaluate((node) => node.parentElement.open), true);

    const trigger = button('Export report');
    for (const [format, keys] of [
      ['csv', []],
      ['pdf', ['ArrowDown']],
      ['print', ['ArrowDown', 'ArrowDown']],
    ]) {
      await activate(page, trigger);
      const dialog = page.getByRole('dialog');
      const formatControl = dialog.getByLabel('Export format', { exact: true });
      await tabTo(page, formatControl);
      assert(
        await dialog.evaluate((node) =>
          node.contains(globalThis.document.activeElement),
        ),
      );
      await page.keyboard.press('Home');
      for (const key of keys) await page.keyboard.press(key);
      assert.equal(await formatControl.inputValue(), format);
      if (format === 'print') {
        await activate(page, button('Prepare report'));
        const frame = page.locator('iframe[title="Printable report"]');
        await frame.waitFor();
        assert.equal(
          await frame.getAttribute('sandbox'),
          'allow-same-origin allow-modals',
        );
        await page
          .frameLocator('iframe[title="Printable report"]')
          .getByRole('table')
          .first()
          .waitFor();
        const capabilities = await frame.evaluate((node) => {
          const policy = node.contentDocument.querySelector(
            'meta[http-equiv="Content-Security-Policy"]',
          ).content;
          const executable = node.contentDocument.querySelector(
            'script, form, object, embed, iframe, a',
          );
          const resources = [
            ...node.contentDocument.querySelectorAll('[src]'),
          ].map((resource) => resource.getAttribute('src').startsWith('data:'));
          let invoked = false;
          node.contentWindow.print = () => {
            invoked = true;
          };
          node.addEventListener('synthetic-check-print', () =>
            node.setAttribute('data-print-invoked', String(invoked)),
          );
          return { policy, executable: Boolean(executable), resources };
        });
        assert.match(capabilities.policy, /default-src 'none'/);
        assert.match(capabilities.policy, /form-action 'none'/);
        assert.equal(capabilities.executable, false);
        assert(
          capabilities.resources.length > 0 &&
            capabilities.resources.every(Boolean),
        );
        await activate(page, button('Print'));
        await frame.evaluate((node) =>
          node.dispatchEvent(new globalThis.Event('synthetic-check-print')),
        );
        assert.equal(await frame.getAttribute('data-print-invoked'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await frame.count(), 0);
      } else {
        const downloading = page.waitForEvent('download');
        await activate(page, button('Prepare report'));
        const download = await downloading;
        assert(download.suggestedFilename().endsWith('.' + format));
        await download.delete();
      }
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(
        (node) => node === globalThis.document.activeElement,
        await trigger.elementHandle(),
      );
    }
    await page.setViewportSize({ width: 640, height: 960 });
    await page.evaluate(() => {
      globalThis.document.documentElement.style.fontSize = '150%';
    });
    await page.waitForFunction(
      () =>
        globalThis.document.documentElement.scrollWidth <=
        globalThis.innerWidth,
    );
    assert(await trigger.isVisible());
    await page.evaluate(() => {
      globalThis.document.documentElement.style.removeProperty('font-size');
    });
    await page.setViewportSize({ width: 1280, height: 960 });
    const account = page.getByRole('button', { name: /^Account menu\s*·/ });
    await activate(page, account);
    const signOut = page.getByRole('menuitem', {
      name: 'Sign out',
      exact: true,
    });
    await signOut.waitFor();
    await page.waitForFunction(
      () =>
        globalThis.document.activeElement?.closest('[role="menu"]') !== null,
    );
    await page.keyboard.press('End');
    await page.waitForFunction(
      (node) => node === globalThis.document.activeElement,
      await signOut.elementHandle(),
    );
    const signedOut = page.waitForResponse((response) =>
      response.url().endsWith('/api/auth/logout'),
    );
    await page.keyboard.press('Enter');
    assert.equal((await signedOut).status(), 204);
    await page.waitForURL('**/login');
    assert.equal(await trigger.count(), 0);
  } finally {
    await context.close();
  }
}
