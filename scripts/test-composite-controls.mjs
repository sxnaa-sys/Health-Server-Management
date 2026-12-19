import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:27348';
const output = '.tmp/final/controls';
await mkdir(output, { recursive: true });
const server = await createServer({
  root: 'client',
  server: { host: '127.0.0.1', port: 27348, strictPort: true, hmr: false },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  for (const width of [1366, 768, 360, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(6000);
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/'))
        return route.fulfill({
          status: 503,
          json: { ok: false, error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      return route.continue();
    });
    const visit = async (path) => {
      await page.goto(origin + path, { waitUntil: 'networkidle' });
      await page.evaluate(() => globalThis.document.fonts.ready);
      assert(
        await page.evaluate(
          () =>
            globalThis.document.documentElement.scrollWidth <=
            globalThis.innerWidth,
        ),
        path,
      );
    };
    const capture = async (control, name) => {
      await control.evaluate((node) =>
        node.scrollIntoView({ block: 'center' }),
      );
      const rect = await control.boundingBox();
      const x = Math.max(0, rect.x - 7),
        y = Math.max(0, rect.y - 7);
      await page.screenshot({
        path: output + '/' + name + '-' + width + '.png',
        clip: {
          x,
          y,
          width: Math.min(width - x, rect.width + 14),
          height: rect.height + 14,
        },
      });
    };
    const style = (target, prop) =>
      target.evaluate((el, key) => globalThis.getComputedStyle(el)[key], prop);
    const language = page.locator('.language:visible').first();
    const select = language.locator('select');
    await visit('/');
    await capture(language, 'language');
    const focused = (el) =>
      el.evaluate((node) => node === node.ownerDocument.activeElement);
    async function checkLanguage() {
      assert.equal(await style(language, 'borderTopWidth'), '0px');
      assert.equal(await style(select, 'borderTopWidth'), '1px');
      assert((await select.boundingBox()).height >= 44);
      assert(
        await select.evaluate((node) => {
          const box = node.getBoundingClientRect();
          return [6, box.width - 6].every(
            (dx) =>
              node.ownerDocument.elementFromPoint(
                box.x + dx,
                box.y + box.height / 2,
              ) === node,
          );
        }),
      );
    }
    await checkLanguage();
    assert.equal(
      await page.getByRole('combobox', { name: 'Interface language' }).count(),
      1,
    );
    await select.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    assert(await focused(select));
    assert.equal(await style(select, 'outlineWidth'), '2px');
    await capture(language, 'language-focus');
    await select.press('End');
    await page.locator('html[lang="fil"]').waitFor();
    await visit('/login');
    await checkLanguage();
    assert.equal(await select.inputValue(), 'fil');
    await page.getByRole('combobox', { name: 'Wika ng interface' }).waitFor();
    await capture(language, 'login-fil');
    await select.press('Home');
    await page.locator('html[lang="en"]').waitFor();
    await visit('/dev/components');
    for (const type of ['search', 'password']) {
      const input = page
        .locator(
          type === 'password'
            ? '.mh-input-wrap input[autocomplete=new-password]'
            : '.mh-input-wrap input[type=search]',
        )
        .first();
      const wrapper = input.locator('..');
      if (type === 'search') await input.fill('Demo');
      await input.focus();
      assert.equal(await style(input, 'borderTopWidth'), '0px');
      assert.equal(await style(wrapper, 'borderTopWidth'), '1px');
      assert.equal(await style(wrapper, 'outlineWidth'), '2px');
      await capture(wrapper, type);
      const action = wrapper.locator('button');
      await page.keyboard.press('Tab');
      await capture(wrapper, type + '-action');
      assert(await focused(action));
      assert.equal(await style(wrapper, 'outlineStyle'), 'none');
      assert.equal(await style(action, 'outlineWidth'), '2px');
      assert(parseFloat(await style(action, 'outlineOffset')) < 0);
      await action.press('Enter');
      if (type === 'search') {
        assert.equal(await input.inputValue(), '');
        assert(await focused(input));
      } else {
        assert.equal(await action.getAttribute('aria-pressed'), 'true');
        await action.press('Space');
        assert.equal(await action.getAttribute('aria-pressed'), 'false');
      }
    }
    const dropdown = page.locator('select.mh-select').first();
    await dropdown.focus();
    assert.equal(await style(dropdown, 'borderTopWidth'), '1px');
    assert.equal(await style(dropdown.locator('..'), 'borderTopWidth'), '0px');
    await capture(dropdown, 'dropdown');
    const picker = page
      .locator('button[aria-haspopup="dialog"]:has(svg.lucide-calendar-days)')
      .first();
    await picker.focus();
    assert.equal(await style(picker, 'borderTopWidth'), '1px');
    assert.equal(await style(picker.locator('..'), 'borderTopWidth'), '0px');
    await capture(picker, 'date-picker');
    await picker.press('Enter');
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    assert(await focused(picker));
    for (const role of ['admin', 'patient', 'doctor']) {
      await visit(
        '/dev/' + role + (role === 'doctor' ? '/appointments' : '/dashboard'),
      );
      await checkLanguage();
      await capture(language, role);
      await select.press('End');
      await page.locator('html[lang="fil"]').waitFor();
      await checkLanguage();
      assert(await focused(select));
      assert.equal(await style(select, 'outlineStyle'), 'solid');
      await capture(language, role + '-fil-focus');
      await select.press('Home');
      await page.locator('html[lang="en"]').waitFor();
    }
    const date = page.locator('input[type="date"]').first();
    assert.equal(await style(date, 'borderTopWidth'), '0px');
    assert.equal(await style(date.locator('..'), 'borderTopWidth'), '1px');
    await date.focus();
    await capture(date.locator('..'), 'native-date');
    console.log(width, 'composite controls passed');
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
