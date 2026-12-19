// An opt-in local drill. Never accepts database names, credentials or an Atlas URI.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mongo } from 'mongoose';
import { assignedAppointmentIndex } from '../server/src/appointments/models.js';

const port = Number(process.env.MANITO_TEST_MONGO_PORT);
assert(process.env.NODE_ENV === 'test' && process.env.DEFENSE_MODE !== 'true');
assert(
  Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    ![27017, 27655].includes(port),
);
const host = '127.0.0.1:' + port;
const uri =
  'mongodb://' + host + '/?directConnection=true&replicaSet=manitoTest';
const client = new mongo.MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
const source = 'manito_restore_test_' + randomUUID().replaceAll('-', '');
const destination = source + '_copy';
const run = (tool, args, input) => {
  const result = spawnSync(tool, ['--host', host, '--archive', ...args], {
    env: { PATH: process.env.PATH },
    timeout: 30000,
    input,
  });
  assert.equal(result.status, 0, tool + ' failed');
  return result.stdout;
};
try {
  const hello = await client.db('admin').command({ hello: 1 });
  assert.equal(hello.setName, 'manitoTest');
  assert.equal(hello.isWritablePrimary, true);
  assert.deepEqual(hello.hosts, [host]);
  assert(!hello.passives?.length && !hello.arbiters?.length);
  const original = client.db(source);
  const restored = client.db(destination);
  for (const db of [original, restored])
    assert.equal(await db.listCollections().hasNext(), false);
  const rows = original.collection('appointments');
  const doctorId = new mongo.ObjectId();
  await rows.createIndexes([
    assignedAppointmentIndex,
    { key: { appointmentId: 1 }, unique: true, name: 'unique_reference' },
  ]);
  await rows.insertMany(
    Array.from({ length: 128 }, (_, i) => ({
      appointmentId: 'MH-A-' + String(i + 1).padStart(6, '0'),
      doctorId,
      status: 'CONFIRMED',
      scheduled: { start: new Date(1800000000000 + i * 900000) },
    })),
  );
  await original.collection('audit_logs').insertOne({
    eventType: 'SYNTHETIC_RESTORE',
    occurredAt: new Date(),
    rows: 128,
  });
  const archive = run('mongodump', ['--db', source]);
  run(
    'mongorestore',
    [
      '--nsInclude',
      source + '.*',
      '--nsFrom',
      source + '.*',
      '--nsTo',
      destination + '.*',
      '--stopOnError',
    ],
    archive,
  );
  for (const name of ['appointments', 'audit_logs']) {
    const read = (db) =>
      db.collection(name).find({}).sort({ _id: 1 }).toArray();
    assert.deepEqual(await read(restored), await read(original));
  }
  const copy = restored.collection('appointments');
  const definitions = async (collection) =>
    (await collection.listIndexes().toArray())
      .map((item) => ({ ...item, key: Object.entries(item.key) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(await definitions(copy), await definitions(rows));
  await assert.rejects(copy.insertOne({ appointmentId: 'MH-A-000001' }), {
    code: 11000,
  });
  const plan = await copy
    .find({ doctorId, status: 'CONFIRMED' })
    .sort({ 'scheduled.start': 1 })
    .limit(20)
    .explain('executionStats');
  assert.equal(plan.executionStats.nReturned, 20);
  console.log({
    restored: 128,
    unique: true,
    archiveBytes: archive.length,
    examined: plan.executionStats.totalDocsExamined,
    keys: plan.executionStats.totalKeysExamined,
  });
} finally {
  await client.close();
}
