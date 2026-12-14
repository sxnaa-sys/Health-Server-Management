import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import mongoose from 'mongoose';
import { Secret, TOTP } from 'otpauth';
import { createApp } from '../server/src/app.js';
import { createLoginRoutes } from '../server/src/auth/login.js';
import { configureRegistration } from '../server/src/auth/registration/runtime.js';
import { createRecoveryRoutes } from '../server/src/auth/recovery/routes.js';
import {
  createMongoSessionStore,
  sessionMiddleware,
} from '../server/src/auth/session.js';
import { parseEnv } from '../server/src/config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/database.js';
import { installCatalogIndexes } from '../server/src/catalog/indexes.js';
import { installScheduleIndexes } from '../server/src/scheduling/indexes.js';
import { installServiceAccessIndexes } from '../server/src/service-access/indexes.js';
import { seedAcceptanceFixtures } from './phase5-acceptance-fixtures.mjs';

const folder = '/tmp/manito-phase5-acceptance-';
const database = 'manito_health_registration_dev';
const replicaSet = 'manitoPhase5Acceptance';
const port = 27655;
const host = '127.0.0.1';
const origin = 'http://127.0.0.1:5175';
const mongo = 'mongodb://' + host + ':' + port;
const uri = mongo + '/?replicaSet=' + replicaSet;
const direct = mongo + '/?directConnection=true';
const assetIndex = fileURLToPath(
  new URL('../client/dist/index.html', import.meta.url),
);
const secretKeys = [
  'SESSION_SECRET',
  'OTP_HMAC_SECRET',
  'STAFF_MFA_ENCRYPTION_KEY',
  'STAFF_RECOVERY_KEY',
  'STAFF_INVITATION_KEY',
];

function config(keys) {
  return parseEnv({
    NODE_ENV: 'development',
    MONGODB_DB_NAME: database,
    MONGODB_URI: uri,
    CLIENT_URL: origin,
    REGISTRATION_ENABLED: 'true',
    LOGIN_ENABLED: 'true',
    STAFF_MFA_ENABLED: 'true',
    GUARDIAN_REVIEW_ENABLED: 'true',
    OTP_PROVIDER: 'simulation',
    SMS_MODE: 'simulation',
    AUTH_EMAIL_MODE: 'disabled',
    SESSION_COOKIE_NAME: 'manito.phase5.acceptance',
    PASSWORD_RECOVERY_ENABLED: 'true',
    ...Object.fromEntries(secretKeys.map((key) => [key, keys[key]])),
  });
}

async function privateJson(path, data) {
  await writeFile(path, JSON.stringify(data, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  });
}
async function runFolder(path) {
  if (!path)
    throw new Error('Supply the private run directory printed by prepare.');
  const location = await realpath(resolve(path));
  if (!/^\/tmp\/manito-phase5-acceptance-[A-Za-z0-9]{6}$/.test(location))
    throw new Error('This is not a Phase 5 acceptance run directory.');
  return location;
}

async function attest(client, location) {
  const { parsed } = await client
    .db('admin')
    .command({ getCmdLineOpts: 1 }, { timeoutMS: 3000 });
  if (
    parsed.storage?.dbPath !== join(location, 'mongo') ||
    parsed.net?.port !== port ||
    parsed.net?.bindIp !== host ||
    parsed.replication?.replSet !== replicaSet
  )
    throw new Error(
      'Loopback MongoDB does not match this private acceptance run.',
    );
}
async function withMongo(location, callback) {
  const client = new mongoose.mongo.MongoClient(direct, {
    serverSelectionTimeoutMS: 3000,
    socketTimeoutMS: 4000,
  });
  try {
    await client.connect();
    await attest(client, location);
    return await callback(client.db('admin'));
  } finally {
    await client.close();
  }
}

async function startMongo(location) {
  await mkdir(join(location, 'mongo'), { mode: 0o700 });
  const result = spawnSync(
    'mongod',
    [
      '--fork',
      '--bind_ip',
      host,
      '--port',
      String(port),
      '--dbpath',
      join(location, 'mongo'),
      '--replSet',
      replicaSet,
      '--logpath',
      join(location, 'mongo.log'),
    ],
    { stdio: 'ignore', timeout: 15000 },
  );
  if (result.status !== 0)
    throw new Error(
      'Acceptance MongoDB failed to start. Check that mongod is installed and port 27655 is available.',
    );
  await withMongo(location, async (admin) => {
    await admin.command(
      {
        replSetInitiate: {
          _id: replicaSet,
          members: [{ _id: 0, host: host + ':' + port }],
        },
      },
      { timeoutMS: 6000 },
    );
    for (let attempt = 0; attempt < 40; attempt++) {
      const state = await admin.command({ hello: 1 }, { timeoutMS: 1500 });
      if (state.isWritablePrimary && state.setName === replicaSet) return;
      await pause(250);
    }
    throw new Error('The acceptance replica set did not elect a primary.');
  });
}

async function connectRun(location, env) {
  await withMongo(location, async (admin) => {
    const state = await admin.command({ hello: 1 }, { timeoutMS: 3000 });
    if (state.setName !== replicaSet || !state.isWritablePrimary)
      throw new Error('The acceptance replica set is not writable.');
  });
  await connectDatabase(env);
  await attest(mongoose.connection.getClient(), location);
  if (mongoose.connection.db.databaseName !== database)
    throw new Error('Unexpected acceptance database name.');
}
async function application(env, clock) {
  const sessions = sessionMiddleware(
    env,
    createMongoSessionStore(mongoose.connection, env),
  );
  const registration = await configureRegistration(env, mongoose.connection);
  const login = await createLoginRoutes({ env, ...(clock && { clock }) });
  const recovery = createRecoveryRoutes({ env });
  return () =>
    createApp({
      serveClient: true,
      auth: { origin, sessions, registration, login, recovery },
    });
}

async function prepare() {
  const location = await mkdtemp(folder);
  const keys = Object.fromEntries(
    secretKeys.map((key) => [key, randomBytes(32).toString('base64url')]),
  );
  const env = config(keys);
  try {
    await startMongo(location);
    await connectRun(location, env);
    const db = mongoose.connection.db;
    await installCatalogIndexes(db);
    await installScheduleIndexes(db);
    await installServiceAccessIndexes(db);
    let now = Date.now() - 120_000;
    const clock = () => now;
    const newApp = await application(env, clock);
    const fixture = await seedAcceptanceFixtures({
      newApp,
      origin,
      clock,
      advanceClock: () => {
        now += 30_000;
      },
    });
    await privateJson(join(location, 'runtime.local.json'), keys);
    await privateJson(join(location, 'accounts.local.json'), fixture);
    console.log('Acceptance run: ' + location);
    console.log('Application URL after serve: ' + origin);
    console.log('Local account file: ' + join(location, 'accounts.local.json'));
  } catch (error) {
    console.error('Incomplete private acceptance run: ' + location);
    throw error;
  } finally {
    await disconnectDatabase();
  }
}

async function serve(location) {
  await access(assetIndex);
  const keys = JSON.parse(
    await readFile(join(location, 'runtime.local.json'), 'utf8'),
  );
  const env = config(keys);
  await connectRun(location, env);
  const newApp = await application(env);
  const server = newApp().listen(5175, host);
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  console.log('Isolated Phase 5 acceptance: ' + origin);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () =>
      server.close(() => {
        void disconnectDatabase();
      }),
    );
  }
}

try {
  const [command, path, role] = process.argv.slice(2);
  if (command === 'prepare' && !path) {
    await prepare();
  } else if (command === 'serve' && !role) {
    await serve(await runFolder(path));
  } else if (command === 'stop' && !role) {
    const location = await runFolder(path);
    await withMongo(location, async (admin) => {
      await admin
        .command({ shutdown: 1 }, { timeoutMS: 3500 })
        .catch((error) => {
          if (!(error instanceof mongoose.mongo.MongoNetworkError)) throw error;
        });
    });
    console.log(
      'Stopped the verified acceptance replica set. Its private files were retained.',
    );
  } else if (
    command === 'code' &&
    ['admin', 'doctor', 'otherDoctor'].includes(role)
  ) {
    const location = await runFolder(path);
    const { accounts } = JSON.parse(
      await readFile(join(location, 'accounts.local.json'), 'utf8'),
    );
    const totp = new TOTP({
      secret: Secret.fromBase32(accounts[role].authenticatorSecret),
    });
    console.log(totp.generate());
  } else {
    throw new Error(
      'Use prepare, serve RUN, stop RUN, or code RUN admin|doctor|otherDoctor.',
    );
  }
} catch (error) {
  const message =
    /^(Fixture API |Incomplete private|Supply the private|This is not a Phase 5|Loopback MongoDB|Acceptance MongoDB|The acceptance replica|Unexpected acceptance|Use prepare)/.test(
      error.message,
    )
      ? error.message
      : 'Acceptance command failed. Check the prerequisites and private run logs.';
  console.error(message);
  await disconnectDatabase().catch(() => {});
  process.exitCode = 1;
}
