import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mongo } from 'mongoose';

if (
  process.env.MANITO_CONFIG_PROFILE === 'defense' ||
  process.env.DEFENSE_MODE === 'true'
) {
  process.stderr.write('Run tests outside the Atlas defense profile.\n');
  process.exit(1);
}
const testEnvironment = { ...process.env };
delete testEnvironment.MONGODB_URI;
delete testEnvironment.MONGODB_DB_NAME;
delete testEnvironment.MANITO_CONFIG_PROFILE;

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
if (
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  [27017, 27655].includes(port)
) {
  process.stderr.write(
    'Set MANITO_TEST_MONGO_PORT to a dedicated loopback test replica set port.\n',
  );
  process.exit(1);
}

const browser = process.argv.includes('--records-browser');
const notificationDemo = process.argv.includes('--notification-demonstration');
const reportingDemo = process.argv.includes('--reporting-demonstration');
if (
  browser &&
  !existsSync(new URL('../client/dist/index.html', import.meta.url))
) {
  process.stderr.write(
    'Run npm run build before running the patient record browser suites.\n',
  );
  process.exit(1);
}
const host = '127.0.0.1:' + port;
const client = new mongo.MongoClient(
  'mongodb://' + host + '/?directConnection=true&replicaSet=manitoTest',
  { serverSelectionTimeoutMS: 4000 },
);
try {
  const topology = await client.db('admin').command({ hello: 1 });
  if (
    topology.setName !== 'manitoTest' ||
    topology.isWritablePrimary !== true ||
    topology.hosts?.length !== 1 ||
    topology.hosts[0] !== host ||
    topology.passives?.length ||
    topology.arbiters?.length
  )
    throw new Error('Unexpected isolated test topology.');
  process.stdout.write('Verified dedicated loopback test primary.\n');
} catch {
  process.stderr.write(
    'The test runner requires a writable single-node manitoTest replica set on the configured loopback port.\n',
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
if (process.exitCode) process.exit(process.exitCode);
const fullSuites = browser
  ? [
      'guardian-mongo',
      'doctor-records',
      'booking',
      'appointment-management',
      'notification-management',
      'doctor-appointments',
      'doctor-management',
      'service-management',
      'scheduling',
      'service-access',
    ]
  : [
      'auth-mongo',
      'registration-mongo',
      'login-mongo',
      'staff-bootstrap',
      'account-security',
      'guardian-mongo',
      'patient-records',
      'doctor-records',
      'catalog',
      'appointments',
      'appointment-availability',
      'booking',
      'appointment-management',
      'appointment-notification-events',
      'appointment-reminders',
      'notification-management',
      'doctor-appointments',
      'notification-foundation',
      'reporting',
      'doctor-management',
      'service-management',
      'scheduling',
      'service-access',
    ];
const notificationGroups = [
  'notification-foundation',
  'appointment-notification-events',
  'appointment-reminders',
  'notification-management',
];
const suites = reportingDemo
  ? ['reporting']
  : notificationDemo
    ? browser
      ? ['notification-management']
      : notificationGroups
    : fullSuites;
for (const name of suites) {
  process.stdout.write(`Running ${name}\n`);
  const run = spawnSync(
    process.execPath,
    [
      fileURLToPath(
        new URL(
          `../server/test/${['appointment-notification-events', 'appointment-reminders', 'notification-management', 'reporting'].includes(name) ? 'appointment-management' : name}.integration.js`,
          import.meta.url,
        ),
      ),
      ...(name === 'appointment-notification-events' ? ['--event-demo'] : []),
      ...(name === 'appointment-reminders' ? ['--reminder-demo'] : []),
      ...(name === 'reporting' ? ['--reporting-demo'] : []),
      ...(name === 'notification-management'
        ? ['--management-demo', ...(!browser ? ['--security-regression'] : [])]
        : []),
    ],
    {
      env: {
        ...testEnvironment,
        NODE_ENV: 'test',
        ...([
          'scheduling',
          'service-access',
          'appointments',
          'appointment-availability',
          'booking',
          'appointment-management',
          'doctor-appointments',
          'notification-foundation',
        ].includes(name) && {
          TZ: 'America/Los_Angeles',
        }),
        MANITO_RECORD_BROWSER: browser ? '1' : '0',
        MANITO_TEST_MONGO_PORT: String(port),
      },
      stdio: 'inherit',
    },
  );
  if (run.status !== 0) process.exit(run.status ?? 1);
}
