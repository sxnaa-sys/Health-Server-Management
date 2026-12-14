import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { printableReport } from '../src/reporting/export-formats.js';

const folder = await mkdtemp(join(tmpdir(), 'manito-report-resource-test-'));
const source = join(folder, 'fixture.svg');
const label = {
  en: 'Synthetic resource-policy verification <sample>',
  fil: 'Sintetikong pagsusuri',
};
const report = {
  title: label,
  definitionVersion: 1,
  timezone: 'Asia/Manila',
  generatedAt: '2026-12-13T02:00:00.000Z',
  period: null,
  summary: [{ state: 'available', value: 1, unit: 'count', label }],
  timeSeries: [],
};
let connections = 0;
const sentinel = createServer((socket) => {
  connections++;
  socket.destroy();
});
let browser;
try {
  await writeFile(
    source,
    '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2"/></svg>',
  );
  sentinel.listen(0, '127.0.0.1');
  await once(sentinel, 'listening');
  const port = sentinel.address().port;
  const html = (await printableReport(report, 'en')).toString('utf8');
  assert.match(html, /verification &lt;sample&gt;/);
  const fixture = html.replace(
    '</body>',
    `
    <link rel="stylesheet" href="http://127.0.0.1:${port}/fixture.css">
    <style>@font-face { font-family: FixtureRemote; src: url(https://127.0.0.1:${port}/fixture.woff2); } .fixture-text { font-family: FixtureRemote, sans-serif; }</style>
    <p class="fixture-text">A fictional font request</p>
    <img id="fixture-http" src="http://127.0.0.1:${port}/fixture.svg" alt="">
    <img id="fixture-https" src="https://127.0.0.1:${port}/fixture.svg" alt="">
    <img id="fixture-file" src="${pathToFileURL(source).href}" alt="">
    </body>`,
  );
  browser = await chromium.launch({
    chromiumSandbox: true,
    timeout: 5000,
    args: ['--disable-background-networking'],
  });
  const context = await browser.newContext({
    javaScriptEnabled: false,
    serviceWorkers: 'block',
  });
  const escaping = [];
  await context.route('**/*', (route) => {
    const scheme = new URL(route.request().url()).protocol;
    if (['http:', 'https:', 'file:'].includes(scheme)) escaping.push(scheme);
    return route.abort();
  });
  const page = await context.newPage();
  await page.setContent(fixture, { waitUntil: 'load', timeout: 5000 });
  await page.evaluate(() => globalThis.document.fonts.ready.then(() => true));
  const images = await page
    .locator('#fixture-http, #fixture-https, #fixture-file')
    .evaluateAll((nodes) => nodes.map((node) => node.naturalWidth));
  assert.deepEqual(images, [0, 0, 0]);
  assert.equal(
    await page.locator('header img').evaluate((node) => node.naturalWidth > 0),
    true,
  );
  assert.deepEqual(escaping, []);
  assert.equal(connections, 0);
  assert.equal(
    (await page.pdf({ format: 'A4', timeout: 5000 })).subarray(0, 5).toString(),
    '%PDF-',
  );
  const previewContext = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
  });
  const preview = await previewContext.newPage();
  await preview.setContent(
    '<main><iframe title="Isolated report preview" sandbox="allow-same-origin allow-modals"></iframe></main>',
  );
  const previewFixture = html.replace(
    '</body>',
    `
    <p id="sentinel">Original test marker</p>
    <script>document.querySelector('#sentinel').textContent = 'script ran';</script>
    <button type="button" onclick="document.querySelector('#sentinel').textContent = 'handler ran'">Test preview control</button>
    </body>`,
  );
  await preview.locator('iframe').evaluate((frame, content) => {
    frame.srcdoc = content;
  }, previewFixture);
  const frame = preview.frameLocator('iframe');
  const message = frame.locator('#sentinel');
  await message.waitFor();
  await frame.getByRole('button', { name: 'Test preview control' }).click();
  assert.equal(await message.textContent(), 'Original test marker');
  assert.equal(
    await preview.locator('iframe').getAttribute('sandbox'),
    'allow-same-origin allow-modals',
  );
  await previewContext.close();
  console.log(
    'Static print preview sentinel: inline script and control handler were blocked while parent access to the printable document remained available.',
  );

  console.log(
    'Report resource policy: local HTTP and HTTPS images, stylesheet, font, and synthetic file were blocked before network routing. Local branding rendered. Zero loopback connections.',
  );
} finally {
  await browser?.close();
  if (sentinel.listening)
    await new Promise((resolve) => sentinel.close(resolve));
  await rm(folder, { recursive: true, force: true });
}
