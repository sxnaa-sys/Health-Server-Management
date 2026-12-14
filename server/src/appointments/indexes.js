import { inspectIndexPlan, installIndexPlan } from '../auth/indexes.js';
import { matchesCatalogIndex } from '../catalog/indexes.js';
import { Appointment, appointmentHistoryIndex } from './models.js';

const plan = [
  [
    Appointment.collection.name,
    Appointment.schema
      .indexes()
      .filter(([, options]) => options.name !== appointmentHistoryIndex)
      .map(([key, options]) => ({ key, ...options })),
  ],
];
export const inspectAppointmentIndexes = (db) => inspectIndexPlan(db, plan);
export function syntheticAppointmentDatabase(db) {
  const port = Number(process.env.MANITO_TEST_MONGO_PORT);
  return (
    process.env.NODE_ENV === 'test' &&
    Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535 &&
    port !== 27017 &&
    port !== 27655 &&
    /^manito_appointment_test_[a-f0-9]{32}$/.test(db.databaseName) &&
    db.client.options.hosts.length === 1 &&
    db.client.options.hosts.every(
      (address) => address.host === '127.0.0.1' && address.port === port,
    ) &&
    db.client.options.replicaSet === 'manitoTest'
  );
}
export function installSyntheticAppointmentIndexes(db) {
  if (!syntheticAppointmentDatabase(db))
    throw new Error('Dedicated loopback appointment tests required.');
  return installIndexPlan(db, plan);
}
export async function appointmentReadiness(db) {
  const [{ collection, existing, planned }] =
    await inspectAppointmentIndexes(db);
  const issues = planned
    .filter(
      (index) => !existing.some((actual) => matchesCatalogIndex(actual, index)),
    )
    .map((index) => ({
      collection,
      index: index.name,
      issue: existing.some(
        (actual) =>
          actual.name === index.name ||
          JSON.stringify(actual.key) === JSON.stringify(index.key),
      )
        ? 'CONFLICT'
        : 'MISSING',
    }));
  return { ready: issues.length === 0, issues };
}
