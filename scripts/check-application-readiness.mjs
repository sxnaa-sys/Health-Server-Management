import { mongo } from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import {
  defenseEnabled,
  verifyDefenseDatabase,
} from '../server/src/config/defense.js';
import { inspectDefenseIndexes } from '../server/src/config/defense-indexes.js';
import { doctorAppointmentIndexesReady } from '../server/src/appointments/doctor/indexes.js';
import { availabilityDatabaseAllowed } from '../server/src/appointments/availability/service.js';
import { catalogReadiness } from '../server/src/catalog/indexes.js';

// Metadata only. Do not open a model connection, initialize indexes or print
// driver diagnostics, which may contain user or deployment identifiers.
let client;
let stage = 'configuration';
try {
  const env = loadEnv();
  if (!defenseEnabled(env) || process.argv.length !== 2) throw new Error();
  stage = 'connection';
  client = new mongo.MongoClient(env.MONGODB_URI, {
    tls: true,
    maxPoolSize: 4,
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    socketTimeoutMS: 6000,
    waitQueueTimeoutMS: 5000,
  });
  await client.connect();
  const db = client.db(env.MONGODB_DB_NAME);
  stage = 'target and role';
  if (!(await verifyDefenseDatabase(env, db))) throw new Error();
  stage = 'index metadata';
  const inventory = await inspectDefenseIndexes(db);
  const summary = {
    required: inventory.length,
    incompatible: inventory
      .filter((row) => row.status !== 'compatible')
      .map(({ definition, status }) => ({ name: definition.name, status })),
    catalog: (await catalogReadiness(db)).ready,
    appointmentAccess: availabilityDatabaseAllowed(env, db),
    assigned: await doctorAppointmentIndexesReady(db, 'directory'),
    consultation: await doctorAppointmentIndexesReady(db, 'consultation'),
  };
  console.log(JSON.stringify(summary));
  if (summary.incompatible.length || Object.values(summary).includes(false))
    process.exitCode = 1;
} catch {
  console.error('Application readiness check stopped during ' + stage + '.');
  process.exitCode = 1;
} finally {
  await client?.close();
}
