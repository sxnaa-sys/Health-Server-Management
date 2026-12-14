import { inspectIndexPlan, installIndexPlan } from '../../auth/indexes.js';
import { AuditLog } from '../../auth/models.js';
import { matchesCatalogIndex } from '../../catalog/indexes.js';
import { syntheticAppointmentDatabase } from '../indexes.js';
import { Appointment } from '../models.js';

const queue = [
  [
    Appointment.collection.name,
    [
      { key: { status: 1, createdAt: 1, _id: 1 } },
      { key: { 'scheduled.date': 1 } },
      { key: { 'requested.date': 1 } },
    ],
  ],
];
const commands = [
  [
    AuditLog.collection.name,
    [
      {
        key: {
          actorAccountId: 1,
          targetReference: 1,
          appointmentCommandKey: 1,
        },
        unique: true,
        partialFilterExpression: {
          resourceType: 'APPOINTMENT',
          appointmentCommandKey: { $type: 'string' },
        },
      },
    ],
  ],
];

export const managementAppointmentIndexPlan = [...queue, ...commands];

export function installSyntheticManagementIndexes(db) {
  if (!syntheticAppointmentDatabase(db))
    throw new Error('Dedicated loopback appointment tests required.');
  return installIndexPlan(db, managementAppointmentIndexPlan);
}
export async function managementIndexesReady(db, write = false) {
  const inventory = await inspectIndexPlan(db, write ? commands : queue, {
    maxTimeMS: 2000,
  });
  return inventory.every(({ existing, planned }) =>
    planned.every((index) =>
      existing.some((entry) => matchesCatalogIndex(entry, index)),
    ),
  );
}
