import { DoctorProfile } from '../auth/models.js';
import { inspectIndexPlan, installIndexPlan } from '../auth/indexes.js';
import {
  hasDuplicateIndexKeys,
  matchesCatalogIndex,
} from '../catalog/indexes.js';
import { HealthcareService } from '../catalog/models.js';
import { AvailabilityRequest } from './requests.js';

export const requestPlan = [
  [
    AvailabilityRequest.collection.name,
    AvailabilityRequest.schema
      .indexes()
      .map(([key, options]) => ({ key, ...options })),
  ],
];
export const directoryIndexPlan = [DoctorProfile, HealthcareService].map(
  (model) => [
    model.collection.name,
    [
      {
        key: { directoryRef: 1 },
        unique: true,
        partialFilterExpression: { directoryRef: { $type: 'string' } },
      },
    ],
  ],
);
async function readiness(db, plan, scan = false) {
  const inspected = await inspectIndexPlan(db, plan);
  const issues = inspected.flatMap(({ collection, planned, existing }) =>
    planned
      .filter(
        (index) =>
          !existing.some((candidate) => matchesCatalogIndex(candidate, index)),
      )
      .map((index) => ({
        collection,
        index: index.name,
        issue: existing.some(
          (candidate) =>
            candidate.name === index.name ||
            JSON.stringify(candidate.key) === JSON.stringify(index.key),
        )
          ? 'CONFLICT'
          : 'MISSING',
      })),
  );
  if (scan) {
    for (const { collection, planned } of inspected)
      for (const index of planned)
        if (
          index.unique &&
          (await hasDuplicateIndexKeys(db, collection, index))
        )
          issues.push({ collection, index: index.name, issue: 'DUPLICATES' });
  }
  return { ready: issues.length === 0, issues };
}
export const requestReadiness = (db) => readiness(db, requestPlan);
export const directoryReadiness = (db, { scan = false } = {}) =>
  readiness(db, directoryIndexPlan, scan);
export const inspectRequestIndexes = (db) => inspectIndexPlan(db, requestPlan);
export const inspectDirectoryIndexes = (db) =>
  inspectIndexPlan(db, directoryIndexPlan);
export const installServiceAccessIndexes = (db) =>
  installIndexPlan(db, [...requestPlan, ...directoryIndexPlan]);
