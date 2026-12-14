import mongoose from 'mongoose';
import { verifySyntheticNotificationDatabase } from '../server/src/notifications/indexes.js';
import { notificationScheduler } from '../server/src/notifications/scheduler.js';
import { deliverySettings } from '../server/src/notifications/delivery-policy.js';
import { reminderSettings } from '../server/src/notifications/reminder-policy.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
const dbName = process.argv[2];
const allowed = [
  ...deliverySettings,
  ...Object.keys(reminderSettings),
  'NOTIFICATION_SMS_MODE',
  'NOTIFICATION_LIVE_SMS_ENABLED',
  'APPOINTMENT_EVENT_NOTIFICATIONS_ENABLED',
  'SESSION_SECRET',
  'GUARDIAN_REVIEW_ENABLED',
];

async function main() {
  if (
    process.env.NODE_ENV !== 'test' ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    [27017, 27655].includes(port) ||
    !/^manito_appointment_test_[a-f0-9]{32}$/.test(dbName ?? '')
  )
    throw new Error('Isolated test database configuration required.');
  const uri = `mongodb://127.0.0.1:${port}/?replicaSet=manitoTest&directConnection=true`;
  const env = {
    ...Object.fromEntries(allowed.map((key) => [key, process.env[key]])),
    NODE_ENV: 'development',
    MONGODB_URI: uri,
    MONGODB_DB_NAME: 'manito_health_registration_dev',
    STAFF_MFA_ENABLED: 'true',
    LOGIN_ENABLED: 'true',
    REGISTRATION_ENABLED: 'true',
    OTP_PROVIDER: 'simulation',
    CLIENT_URL: 'http://127.0.0.1:5173',
  };
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
    throw new Error('Isolated fixture session secret required.');
  const scheduler = notificationScheduler(env, {
    onCycle: (counts) =>
      process.stdout.write(
        JSON.stringify({ mode: 'simulation', counts }) + '\n',
      ),
  });
  if (!scheduler) throw new Error('Explicit scheduler activation required.');
  const options = { serverSelectionTimeoutMS: 4000 };
  const probe = new mongoose.mongo.MongoClient(uri, options);
  try {
    if (!(await verifySyntheticNotificationDatabase(probe.db(dbName))))
      throw new Error('Unexpected database topology.');
  } finally {
    await probe.close();
  }
  await mongoose.connect(uri, {
    ...options,
    dbName,
    autoCreate: false,
    autoIndex: false,
    bufferCommands: false,
  });
  let shutdown;
  const stop = () => {
    shutdown ??= (async () => {
      const deadline = setTimeout(() => process.exit(1), 15_000);
      deadline.unref();
      try {
        await scheduler.stop();
        await mongoose.disconnect();
      } finally {
        clearTimeout(deadline);
      }
    })();
    return shutdown;
  };
  process.once('SIGTERM', () =>
    stop().catch(() => {
      process.exitCode = 1;
    }),
  );
  process.once('SIGINT', () =>
    stop().catch(() => {
      process.exitCode = 1;
    }),
  );
  await scheduler.start();
}

main().catch(async () => {
  process.stderr.write('Isolated notification scheduler could not start.\n');
  process.exitCode = 1;
  await mongoose.disconnect();
});
