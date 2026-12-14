import assert from 'node:assert/strict';
import { readFile, readlink, stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { AuditLog } from '../src/auth/models.js';

async function processInfo(pid) {
  try {
    const [statLine, status, args] = await Promise.all([
      readFile('/proc/' + pid + '/stat', 'utf8'),
      readFile('/proc/' + pid + '/status', 'utf8'),
      readFile('/proc/' + pid + '/cmdline', 'utf8'),
    ]);
    const fields = statLine.slice(statLine.lastIndexOf(')') + 2).split(' ');
    const field = (name) =>
      status.match(new RegExp('^' + name + ':\\s*([0-9]+)', 'm'))?.[1];
    return {
      pid,
      parent: Number(fields[1]),
      creation: fields[19],
      state: fields[0],
      seccomp: Number(field('Seccomp')),
      noNewPrivileges: Number(field('NoNewPrivs')),
      rssKiB: Number(field('VmRSS')) || 0,
      command: args.replaceAll('\0', ' ').trim(),
    };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ESRCH') return null;
    throw error;
  }
}

async function descendsFrom(pid, parent) {
  for (
    let current = await processInfo(pid);
    current?.parent > 1;
    current = await processInfo(current.parent)
  )
    if (current.parent === parent) return true;
  return false;
}

async function observe(browser) {
  const inspector = await browser.newBrowserCDPSession();
  try {
    const { processInfo: entries } = await inspector.send(
      'SystemInfo.getProcessInfo',
    );
    const owner = await processInfo(
      entries.find(({ type }) => type === 'browser').id,
    );
    assert(owner?.creation);
    assert(
      await descendsFrom(owner.pid, process.pid),
      'Renderer must belong to this test process',
    );
    const profile = owner.command.match(
      /(?:^|\s)--user-data-dir=(.+?)(?=\s--|$)/,
    )?.[1];
    assert(
      profile &&
        dirname(profile) === tmpdir() &&
        basename(profile).startsWith('playwright_chromiumdev_profile-'),
    );
    const descendants = (
      await Promise.all(
        entries
          .filter(({ type }) => type !== 'browser')
          .map(async ({ id, type }) => {
            const info = await processInfo(id);
            if (!info || !(await descendsFrom(id, owner.pid))) return null;
            return { ...info, type };
          }),
      )
    ).filter(Boolean);
    const renderers = descendants.filter(({ type }) => type === 'renderer');
    assert(renderers.length);
    for (const child of renderers) {
      assert(await descendsFrom(child.pid, owner.pid));
      assert.equal(child.seccomp, 2);
      assert.equal(child.noNewPrivileges, 1);
    }
    const forbidden = [
      '--no-sandbox',
      '--disable-seccomp-filter-sandbox',
      '--disable-namespace-sandbox',
    ];
    for (const entry of [owner, ...renderers])
      assert(
        forbidden.every((flag) => !entry.command.split(/\s+/).includes(flag)),
      );
    const namespace = await readlink(
      '/proc/' + renderers[0].pid + '/ns/pid',
    ).then(
      () => 'observable',
      (error) => error.code,
    );
    return {
      owner,
      renderers,
      descendants,
      profile,
      namespace,
      contexts: browser.contexts().length,
      pages: browser
        .contexts()
        .reduce((count, context) => count + context.pages().length, 0),
    };
  } finally {
    await inspector.detach();
  }
}

async function cleanup({ owner, descendants, profile }) {
  const started = performance.now();
  for (let attempt = 0; attempt < 100; attempt++) {
    const same = await Promise.all(
      [owner, ...descendants].map(async (entry) => {
        const current = await processInfo(entry.pid);
        return Boolean(
          current?.creation === entry.creation && current.state !== 'Z',
        );
      }),
    );
    const exists = await stat(profile).then(
      () => true,
      (error) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    if (!same.some(Boolean) && !exists)
      return Math.round(performance.now() - started);
    await wait(20);
  }
  assert.fail(
    'Owned live Chromium processes or its dedicated profile survived cleanup',
  );
}

function requestAudit(requestId) {
  return AuditLog.find(
    {
      requestId,
      'reportingAccess.operation': 'REPORT_EXPORT',
    },
    'outcome reportingAccess',
  ).lean();
}

export async function exerciseActualRenderer({
  render,
  agent,
  registration,
  startRequest,
  advance,
}) {
  if (process.platform !== 'linux')
    return {
      status: 'unexecuted',
      reason: 'Linux /proc identity and sandbox evidence unavailable',
    };
  const originalLaunch = chromium.launch;
  const observations = [];
  let mode = 'crash';
  let current;
  let cancelRequest;
  let timeoutReached;
  let observationFailure;
  try {
    chromium.launch = async function (...args) {
      const browser = await originalLaunch.apply(this, args);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (...options) => {
        const context = await newContext(...options);
        const unauthorizedProtocols = [];
        context.on('request', (resource) => {
          const scheme = new URL(resource.url()).protocol;
          if (['http:', 'https:', 'file:'].includes(scheme))
            unauthorizedProtocols.push(scheme);
        });
        const newPage = context.newPage.bind(context);
        context.newPage = async (...config) => {
          const page = await newPage(...config);
          const print = page.pdf.bind(page);
          page.pdf = async (...printOptions) => {
            const active = await observe(browser).catch((error) => {
              observationFailure = error;
              throw error;
            });
            const started = performance.now();
            current = { mode, active, started, unauthorizedProtocols };
            observations.push(current);
            if (mode === 'crash') {
              const identity = await processInfo(active.owner.pid);
              assert.equal(identity.creation, active.owner.creation);
              assert(await descendsFrom(identity.pid, process.pid));
              const pending = print(...printOptions);
              const disconnected = new Promise((resolve) =>
                browser.once('disconnected', resolve),
              );
              process.kill(identity.pid, 'SIGKILL');
              return Promise.all([pending, disconnected]).then(
                ([file]) => file,
              );
            }
            if (mode === 'cancel') {
              const duplicate = await render(
                agent,
                '/export/csv',
                registration,
              );
              assert.equal(duplicate.status, 429);
              assert(!duplicate.headers['content-disposition']);
              current.duplicateStatus = duplicate.status;
              const closed = new Promise((_, reject) =>
                page.once('close', () =>
                  reject(new Error('Fixture page closed')),
                ),
              );
              cancelRequest();
              return closed;
            }
            if (mode === 'timeout') {
              timeoutReached = true;
              return new Promise((_, reject) =>
                page.once('close', () =>
                  reject(new Error('Fixture page closed')),
                ),
              );
            }
            return print(...printOptions);
          };
          return page;
        };
        return context;
      };
      return browser;
    };

    const crashed = await render(agent, '/export/pdf', registration);
    if (observationFailure) throw observationFailure;
    assert(current?.mode === 'crash');
    assert.equal(crashed.status, 503, crashed.body.toString());
    assert.equal(
      JSON.parse(crashed.body).error.code,
      'REPORTING_EXPORT_GENERATION',
    );
    assert(!crashed.headers['content-disposition']);
    const crashAudits = await requestAudit(crashed.headers['x-request-id']);
    assert.equal(crashAudits.length, 1);
    assert.equal(crashAudits[0].outcome, 'FAILURE');
    assert.equal(
      crashAudits[0].reportingAccess.failure,
      'REPORTING_EXPORT_GENERATION',
    );
    current.status = crashed.status;
    current.audit = 'FAILURE';
    current.elapsedMs = Math.round(performance.now() - current.started);
    current.cleanupMs = await cleanup(current.active);

    mode = 'recovery';
    const recovered = await render(agent, '/export/pdf', registration);
    assert.equal(
      recovered.status,
      200,
      recovered.body.subarray(0, 150).toString(),
    );
    assert.equal(recovered.body.subarray(0, 5).toString(), '%PDF-');
    assert.notEqual(observations[0].active.owner.pid, current.active.owner.pid);
    const recoveryAudits = await requestAudit(
      recovered.headers['x-request-id'],
    );
    assert.equal(recoveryAudits.length, 1);
    assert.equal(recoveryAudits[0].outcome, 'SUCCESS');
    current.status = recovered.status;
    current.audit = 'SUCCESS';
    current.outputBytes = recovered.body.length;
    current.elapsedMs = Math.round(performance.now() - current.started);
    current.cleanupMs = await cleanup(current.active);

    mode = 'timeout';
    const timed = await render(agent, '/export/pdf', registration);
    assert(timeoutReached && current.mode === 'timeout');
    assert.equal(timed.status, 503);
    assert.equal(JSON.parse(timed.body).error.code, 'REPORTING_TIMEOUT');
    assert(!timed.headers['content-disposition']);
    current.status = timed.status;
    current.elapsedMs = Math.round(performance.now() - current.started);
    current.cleanupMs = await cleanup(current.active);

    advance();
    mode = 'cancel';
    const { submission: pending } = await startRequest(
      agent,
      '/export/pdf',
      registration,
    );
    cancelRequest = () => pending.abort();
    await new Promise((resolve, reject) => {
      pending.end((error, response) => {
        if (error?.code === 'ABORTED' || pending._aborted) return resolve();
        reject(
          error ??
            new Error(
              'Cancelled request unexpectedly returned ' + response?.status,
            ),
        );
      });
      pending.once('abort', resolve);
    });
    assert(current.mode === 'cancel');
    current.cleanupMs = await cleanup(current.active);
    let cancelAudit;
    for (let attempt = 0; attempt < 100 && !cancelAudit; attempt++) {
      cancelAudit = await AuditLog.findOne({
        'reportingAccess.operation': 'REPORT_EXPORT',
        'reportingAccess.failure': 'REPORTING_EXPORT_CANCELLED',
      }).lean();
      if (!cancelAudit) await wait(20);
    }
    assert.equal(cancelAudit?.outcome, 'FAILURE');
    current.audit = 'FAILURE';
    current.elapsedMs = Math.round(performance.now() - current.started);
  } finally {
    chromium.launch = originalLaunch;
  }
  assert(observations.every((row) => row.unauthorizedProtocols.length === 0));
  return {
    status: 'passed',
    observations: observations.map(({ active, started: _started, ...row }) => ({
      ...row,
      browserPid: active.owner.pid,
      browserStart: active.owner.creation,
      browserParent: active.owner.parent,
      rendererPids: active.renderers.map((child) => child.pid),
      descendantCount: active.descendants.length,
      rendererSeccomp: active.renderers.map((child) => child.seccomp),
      rendererNoNewPrivileges: active.renderers.map(
        (child) => child.noNewPrivileges,
      ),
      pidNamespace: active.namespace,
      contexts: active.contexts,
      pages: active.pages,
      residentKiB: [active.owner, ...active.descendants].reduce(
        (total, entry) => total + entry.rssKiB,
        0,
      ),
    })),
  };
}
