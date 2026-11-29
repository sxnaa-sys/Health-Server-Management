import mongoose from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/database.js';
import {
  applyPatientMigration,
  inspectPatientMigration,
} from '../server/src/patients/migration.js';

try {
  const args = process.argv.slice(2);
  const mode = args[0] ?? '--dry-run';
  const env = loadEnv();
  if (!(
    (mode === '--dry-run' && args.length <= 1) ||
    (mode === '--apply' && args.length === 2 && args[1] === env.MONGODB_DB_NAME)
  )) {
    throw new Error('Invalid migration invocation');
  }
  await connectDatabase(env);
  const { db } = mongoose.connection;
  console.log(
    'Patient migration inspection',
    await inspectPatientMigration(db),
  );
  if (mode === '--apply')
    console.log(
      'Patient migration completed',
      await applyPatientMigration(mongoose.connection),
    );
} catch {
  console.error(
    'Patient migration stopped. Verify database connectivity and resolve any reported conflicts before applying.',
  );
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
