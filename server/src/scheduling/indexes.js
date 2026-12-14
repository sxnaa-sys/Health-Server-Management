import { inspectIndexPlan, installIndexPlan } from '../auth/indexes.js';
import { matchesCatalogIndex } from '../catalog/indexes.js';
import { scheduleModels } from './models.js';

const plan = scheduleModels.map((model) => [
  model.collection.name,
  model.schema.indexes().map(([key, options]) => ({ key, ...options })),
]);

export const installScheduleIndexes = (db) => installIndexPlan(db, plan);
export const inspectScheduleIndexes = (db) => inspectIndexPlan(db, plan);
export async function scheduleReadiness(db) {
  const inspection = await inspectScheduleIndexes(db);
  const issues = inspection.flatMap(({ collection, existing, planned }) =>
    planned
      .filter(
        (index) => !existing.some((entry) => matchesCatalogIndex(entry, index)),
      )
      .map((index) => ({
        collection,
        index: index.name,
        issue: existing.some(
          (entry) =>
            entry.name === index.name ||
            JSON.stringify(entry.key) === JSON.stringify(index.key),
        )
          ? 'CONFLICT'
          : 'MISSING',
      })),
  );
  return { ready: issues.length === 0, issues };
}
