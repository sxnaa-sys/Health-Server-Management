import { inspectPhase5Inventory } from './phase5-index-inventory.mjs';
import {
  directoryReadiness,
  installServiceAccessIndexes,
  requestReadiness,
} from '../server/src/service-access/indexes.js';
import {
  installScheduleIndexes,
  scheduleReadiness,
} from '../server/src/scheduling/indexes.js';
import mongoose from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/database.js';
import { isolatedAdminEnvironment } from '../server/src/auth/staff/local-admin.js';
import {
  catalogReadiness,
  installCatalogIndexes,
} from '../server/src/catalog/indexes.js';

// Emit only fixed labels. MongoDB exceptions can contain deployment addresses.
function connectionIssue(error) {
  const pending = [error];
  const seen = new Set();
  const labels = new Set();
  while (pending.length && seen.size < 40) {
    const current = pending.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    if (
      ['ENOTFOUND', 'EAI_AGAIN', 'ENODATA', 'ESERVFAIL', 'EREFUSED'].includes(
        current.code,
      )
    )
      labels.add('DNS_RESOLUTION');
    if (
      current.name === 'MongoParseError' ||
      current.name === 'MongoInvalidArgumentError'
    )
      labels.add('INVALID_CONNECTION_CONFIGURATION');
    if (['ENETUNREACH', 'EHOSTUNREACH'].includes(current.code))
      labels.add('NETWORK_UNREACHABLE');
    if (current.code === 'ECONNREFUSED') labels.add('CONNECTION_REFUSED');
    if (
      ['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(current.code) ||
      current.name === 'MongoNetworkTimeoutError'
    )
      labels.add('NETWORK_TIMEOUT');
    if (current.code === 18 || current.codeName === 'AuthenticationFailed')
      labels.add('AUTHENTICATION_FAILED');
    if (current.code === 13 || current.codeName === 'Unauthorized')
      labels.add('DATABASE_AUTHORIZATION');
    if (
      typeof current.code === 'string' &&
      /^(ERR_TLS_|CERT_|UNABLE_TO_VERIFY_)/.test(current.code)
    )
      labels.add('TLS_VALIDATION');
    pending.push(current.cause, current.reason);
    if (current.servers instanceof Map)
      pending.push(...[...current.servers.values()].map(({ error }) => error));
  }
  return labels.size ? [...labels] : ['NO_SPECIFIC_CAUSE_CONFIRMED'];
}

let stage = 'configuration';
try {
  const args = process.argv.slice(2);
  const env = loadEnv();
  const apply =
    args.length === 2 &&
    args[0] === '--apply' &&
    args[1] === env.MONGODB_DB_NAME &&
    isolatedAdminEnvironment(env);
  if (
    !apply &&
    (args.length > 1 || (args.length === 1 && args[0] !== '--dry-run'))
  )
    throw new Error('Invalid catalog index invocation');
  console.log({
    targetDatabase: env.MONGODB_DB_NAME,
    environment: env.NODE_ENV,
    isolatedStaffPilot: isolatedAdminEnvironment(env),
  });
  stage = 'database connection';
  if (!env.MONGODB_URI) {
    stage = 'missing database connection configuration';
    throw new Error('Unavailable');
  }
  await connectDatabase(env);
  if (mongoose.connection.readyState !== 1) throw new Error('Unavailable');
  const { db } = mongoose.connection;
  stage = 'read-only index and duplicate inspection';
  const result = await catalogReadiness(db, { scan: true });
  const schedules = await scheduleReadiness(db);
  const requests = await requestReadiness(db);
  const directory = await directoryReadiness(db, { scan: true });
  const inventory = await inspectPhase5Inventory(db);
  console.log(
    JSON.stringify(
      {
        database: db.databaseName,
        catalog: result,
        schedules,
        requests,
        directory,
        inventory,
      },
      null,
      2,
    ),
  );
  if (apply) {
    if (
      [
        ...result.issues,
        ...schedules.issues,
        ...requests.issues,
        ...directory.issues,
      ].some(({ issue }) => issue !== 'MISSING')
    )
      throw new Error('Resolve catalog conflicts before installation');
    stage = 'approved index installation';
    await installCatalogIndexes(db);
    await installScheduleIndexes(db);
    await installServiceAccessIndexes(db);
    console.log({
      catalog: await catalogReadiness(db),
      schedules: await scheduleReadiness(db),
      requests: await requestReadiness(db),
      directory: await directoryReadiness(db),
    });
  }
} catch (error) {
  if (
    stage === 'database connection' ||
    stage === 'read-only index and duplicate inspection'
  )
    console.error({ diagnosis: connectionIssue(error) });
  console.error('Catalog index review stopped during ' + stage + '.');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
