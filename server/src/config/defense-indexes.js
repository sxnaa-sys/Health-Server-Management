import {
  authIndexPlan,
  staffIndexPlan,
  inspectIndexPlan,
} from '../auth/indexes.js';
import { DoctorProfile } from '../auth/models.js';
import { catalogModels } from '../catalog/models.js';
import { matchesCatalogIndex } from '../catalog/indexes.js';
import { scheduleModels } from '../scheduling/models.js';
import { requestPlan, directoryIndexPlan } from '../service-access/indexes.js';
import { Appointment } from '../appointments/models.js';
import { managementAppointmentIndexPlan } from '../appointments/admin/indexes.js';
import { doctorAppointmentIndexPlan } from '../appointments/doctor/indexes.js';
import {
  notificationIndexPlan,
  deliveryIndexPlan,
  appointmentNotificationEventIndexPlan,
  reminderIndexPlan,
  inboxIndexPlan,
  adminIndexPlan,
} from '../notifications/indexes.js';
import {
  reportingIndexPlan,
  existingAuditReportingIndexes,
  doctorReportIndexDependencies,
} from '../reporting/indexes.js';

const modelPlan = (models) =>
  models.map((model) => [
    model.collection.name,
    model.schema.indexes().map(([key, settings]) => ({ key, ...settings })),
  ]);

function requiredDefenseIndexes() {
  const plan = new Map();
  for (const [collection, definitions] of [
    ...authIndexPlan,
    ...staffIndexPlan,
    ...modelPlan([
      DoctorProfile,
      ...catalogModels,
      ...scheduleModels,
      Appointment,
    ]),
    ...requestPlan,
    ...directoryIndexPlan,
    ...managementAppointmentIndexPlan,
    ...doctorAppointmentIndexPlan,
    ...notificationIndexPlan,
    ...deliveryIndexPlan,
    ...appointmentNotificationEventIndexPlan,
    ...reminderIndexPlan,
    ...inboxIndexPlan,
    ...adminIndexPlan,
    ...reportingIndexPlan,
    existingAuditReportingIndexes,
    ...doctorReportIndexDependencies,
  ]) {
    const collectionPlan = plan.get(collection) ?? new Map();
    for (const definition of definitions) {
      const name =
        definition.name ??
        Object.entries(definition.key)
          .map(([field, order]) => field + '_' + order)
          .join('_');
      const prior = collectionPlan.get(name);
      if (prior && !matchesCatalogIndex(prior, definition))
        throw new Error('Conflicting defense index definitions');
      collectionPlan.set(name, { ...definition, name });
    }
    plan.set(collection, collectionPlan);
  }
  return Array.from(plan, ([collection, definitions]) => [
    collection,
    [...definitions.values()],
  ]);
}

export async function inspectDefenseIndexes(db) {
  const inventory = await inspectIndexPlan(db, requiredDefenseIndexes(), {
    maxTimeMS: 4500,
  });
  return inventory.flatMap(({ collection, existing, planned }) =>
    planned.map((definition) => {
      const exact = existing.some(
        (index) =>
          index.name === definition.name &&
          matchesCatalogIndex(index, definition),
      );
      const clash = existing.some(
        (index) =>
          index.name === definition.name ||
          JSON.stringify(index.key) === JSON.stringify(definition.key),
      );
      return {
        collection,
        definition,
        status: exact ? 'compatible' : clash ? 'conflicting' : 'missing',
      };
    }),
  );
}
