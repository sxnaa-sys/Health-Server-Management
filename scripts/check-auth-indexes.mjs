import mongoose from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
} from '../server/src/config/database.js';
import { inspectAuthIndexes } from '../server/src/auth/indexes.js';

try {
  await connectDatabase(loadEnv());
  if (mongoose.connection.readyState !== 1) throw new Error('Unavailable');
  for (const { collection, existing, planned } of await inspectAuthIndexes(
    mongoose.connection.db,
  )) {
    console.log(collection, {
      existing: existing.map(({ name }) => name),
      planned: planned.map(({ name }) => name),
    });
  }
} catch {
  console.error('Authentication index inspection failed.');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
