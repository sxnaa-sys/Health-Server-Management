import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 27017) {
  process.stderr.write(
    'Set MANITO_TEST_MONGO_PORT to a dedicated loopback test replica set port.\n',
  );
  process.exit(1);
}

for (const name of [
  'auth-mongo',
  'registration-mongo',
  'login-mongo',
  'staff-bootstrap',
  'account-security',
  'guardian-mongo',
  'patient-records',
  'doctor-records',
]) {
  process.stdout.write(`Running ${name}\n`);
  const run = spawnSync(
    process.execPath,
    [
      fileURLToPath(
        new URL(`../server/test/${name}.integration.js`, import.meta.url),
      ),
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        MANITO_TEST_MONGO_PORT: String(port),
      },
      stdio: 'inherit',
    },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
}
