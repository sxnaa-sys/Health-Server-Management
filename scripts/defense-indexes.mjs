import mongoose from 'mongoose';
import { loadEnv } from '../server/src/config/env.js';
import {
  defenseDatabaseName,
  verifyDefenseDatabase,
} from '../server/src/config/defense.js';
import { inspectDefenseIndexes } from '../server/src/config/defense-indexes.js';
import { installIndexPlan } from '../server/src/auth/indexes.js';
import { hasDuplicateIndexKeys } from '../server/src/catalog/indexes.js';

async function run() {
  const [action, ...rest] = process.argv.slice(2);
  if (rest.length || !['inspect', 'install'].includes(action))
    throw new Error('Expected inspect or install.');
  const env = loadEnv();
  const operatorUri = process.env.MANITO_INDEX_OPERATOR_URI;
  if (!operatorUri)
    throw new Error('Operator URI must be supplied explicitly.');
  const client = new mongoose.mongo.MongoClient(operatorUri, {
    tls: true,
    tlsAllowInvalidCertificates: false,
    tlsAllowInvalidHostnames: false,
    serverSelectionTimeoutMS: 5000,
  });
  try {
    const db = client.db(defenseDatabaseName);
    if (
      !env.DEFENSE_MODE ||
      !(await verifyDefenseDatabase({ ...env, MONGODB_URI: operatorUri }, db, {
        application: false,
      }))
    )
      throw new Error('Unexpected defense database target.');
    const inventory = await inspectDefenseIndexes(db);
    const summary = (rows) =>
      Object.fromEntries(
        ['compatible', 'missing', 'conflicting'].map((status) => [
          status,
          rows.filter((row) => row.status === status).length,
        ]),
      );
    process.stdout.write(
      JSON.stringify({ database: defenseDatabaseName, ...summary(inventory) }) +
        '\n',
    );
    if (action === 'inspect') return;
    if (inventory.some(({ status }) => status === 'conflicting'))
      throw new Error('Index conflict requires review.');
    const collections = await db
      .listCollections({}, { nameOnly: true, maxTimeMS: 4000 })
      .toArray();
    for (const { name, type } of collections) {
      if (
        type !== 'collection' ||
        (await db
          .collection(name)
          .countDocuments({}, { limit: 1, maxTimeMS: 4000 }))
      )
        throw new Error('The defense target is not empty.');
    }
    const authorization = await db.command(
      { connectionStatus: 1 },
      { timeoutMS: 3000 },
    );
    const roles = authorization.authInfo?.authenticatedUserRoles ?? [];
    if (
      !roles.some(
        ({ role, db: scope }) =>
          role === 'atlasAdmin' ||
          (scope === defenseDatabaseName &&
            ['dbAdmin', 'dbOwner'].includes(role)),
      )
    )
      throw new Error('A separately authorized index operator is required.');
    const existingCollections = new Set(collections.map(({ name }) => name));
    const missing = new Map();
    for (const { collection, definition, status } of inventory) {
      if (status !== 'missing') continue;
      if (
        definition.unique &&
        existingCollections.has(collection) &&
        (await hasDuplicateIndexKeys(db, collection, definition))
      )
        throw new Error('A duplicate key requires review.');
      if (!missing.has(collection)) missing.set(collection, []);
      missing.get(collection).push(definition);
    }
    await installIndexPlan(db, [...missing]);
    const verified = await inspectDefenseIndexes(db);
    process.stdout.write(
      JSON.stringify({ database: defenseDatabaseName, ...summary(verified) }) +
        '\n',
    );
    if (verified.some(({ status }) => status !== 'compatible'))
      throw new Error('Defense index verification incomplete.');
  } finally {
    await client.close();
  }
}

run().catch(() => {
  process.stderr.write(
    'Defense index operation stopped. Verify the target, operator authority, and the read-only index inventory.\n',
  );
  process.exitCode = 1;
});
