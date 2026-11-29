import assert from 'node:assert/strict';

const backend = process.env.MANITO_CHECK_API_ORIGIN ?? 'http://127.0.0.1:5000';
const frontend = process.env.MANITO_CHECK_WEB_ORIGIN ?? 'http://127.0.0.1:5173';

async function check(origin, path) {
  const response = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(8000),
  });
  return { status: response.status, body: await response.json() };
}

const home = await fetch(frontend, { signal: AbortSignal.timeout(8000) });
assert.equal(home.status, 200);
assert.match(
  await home.text(),
  /<title>Manito Health \| Rural Health Unit<\/title>/,
);

const directHealth = await check(backend, '/api/health');
assert.deepEqual(directHealth, {
  status: 200,
  body: { ok: true, data: { status: 'operational' } },
});
assert.deepEqual(await check(frontend, '/api/health'), directHealth);

const directReady = await check(backend, '/api/ready');
if (directReady.status === 200) {
  assert.deepEqual(directReady.body, { ok: true, data: { status: 'ready' } });
} else {
  assert.equal(directReady.status, 503);
  assert.equal(directReady.body.ok, false);
  assert.equal(directReady.body.error.code, 'DATABASE_UNAVAILABLE');
}
assert.deepEqual(await check(frontend, '/api/ready'), directReady);
console.log(
  `Frontend HTTP 200. Direct and proxied health HTTP 200, readiness HTTP ${directReady.status}.`,
);
