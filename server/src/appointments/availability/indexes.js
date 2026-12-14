import { inspectIndexPlan } from '../../auth/indexes.js';
import { AuthRateCounter, GuardianRelationship } from '../../auth/models.js';
import { matchesCatalogIndex } from '../../catalog/indexes.js';
import { DoctorService } from '../../catalog/models.js';
import { scheduleModels } from '../../scheduling/models.js';
import { directoryIndexPlan } from '../../service-access/indexes.js';
import { Appointment } from '../models.js';

const indexes = (model, predicate = () => true) => [
  model.collection.name,
  model.schema
    .indexes()
    .filter(([key]) => predicate(key))
    .map(([key, options]) => ({ key, ...options })),
];
const plan = [
  ...directoryIndexPlan,
  indexes(DoctorService, (key) => key.serviceId === 1),
  ...scheduleModels.map((model) => indexes(model)),
  indexes(Appointment, (key) => key['scheduled.start'] === 1),
  indexes(
    GuardianRelationship,
    (key) => key.guardianAccountId === 1 && key.dependentPatientProfileId === 1,
  ),
  indexes(AuthRateCounter),
];

export function inspectAvailabilityIndexes(db, maxTimeMS) {
  return inspectIndexPlan(db, plan, { maxTimeMS });
}

export async function availabilityIndexesReady(db, maxTimeMS) {
  return (await inspectAvailabilityIndexes(db, maxTimeMS)).every(
    ({ existing, planned }) =>
      planned.every((index) =>
        existing.some((actual) => matchesCatalogIndex(actual, index)),
      ),
  );
}
