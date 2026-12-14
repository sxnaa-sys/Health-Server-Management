import { installIndexPlan, inspectIndexPlan } from '../auth/indexes.js';
import { DoctorProfile } from '../auth/models.js';
import { catalogModels } from './models.js';

const plan = [DoctorProfile, ...catalogModels].map((model) => [
  model.collection.name,
  model.schema.indexes().map(([key, options]) => ({ key, ...options })),
]);

export const inspectCatalogIndexes = (db) => inspectIndexPlan(db, plan);
export const installCatalogIndexes = (db) => installIndexPlan(db, plan);

function canonical(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

export function matchesCatalogIndex(actual, expected) {
  return (
    JSON.stringify(actual.key) === JSON.stringify(expected.key) &&
    Boolean(actual.unique) === Boolean(expected.unique) &&
    Boolean(actual.sparse) === Boolean(expected.sparse) &&
    !actual.hidden &&
    (actual.expireAfterSeconds ?? null) ===
      (expected.expireAfterSeconds ?? null) &&
    JSON.stringify(canonical(actual.partialFilterExpression ?? null)) ===
      JSON.stringify(canonical(expected.partialFilterExpression ?? null)) &&
    JSON.stringify(canonical(actual.collation ?? { locale: 'simple' })) ===
      JSON.stringify(canonical(expected.collation ?? { locale: 'simple' }))
  );
}

export function hasDuplicateIndexKeys(db, collection, index) {
  return db
    .collection(collection)
    .aggregate(
      [
        { $match: index.partialFilterExpression ?? {} },
        {
          $group: {
            _id: Object.keys(index.key).map((key) => ({
              $ifNull: ['$' + key, null],
            })),
            copies: { $sum: 1 },
          },
        },
        { $match: { copies: { $gt: 1 } } },
        { $limit: 1 },
        { $project: { _id: 0, copies: 1 } },
      ],
      { maxTimeMS: 5000, collation: index.collation ?? { locale: 'simple' } },
    )
    .hasNext();
}

export async function catalogReadiness(db, { scan = false } = {}) {
  const inspection = await inspectCatalogIndexes(db);
  const [counter] = await db
    .listCollections({ name: 'catalog_counters' }, { nameOnly: true })
    .toArray();
  const expected = { name: '_id_', key: { _id: 1 } };
  if (counter)
    inspection.push({
      collection: counter.name,
      existing: await db.collection(counter.name).listIndexes().toArray(),
      planned: [expected],
    });
  const issues = [];
  for (const { collection, existing, planned } of inspection) {
    for (const index of planned) {
      if (!existing.some((actual) => matchesCatalogIndex(actual, index)))
        issues.push({
          collection,
          index: index.name,
          issue: existing.some(
            (actual) =>
              actual.name === index.name ||
              JSON.stringify(actual.key) === JSON.stringify(index.key),
          )
            ? 'CONFLICT'
            : 'MISSING',
        });
      if (
        scan &&
        index.unique &&
        (await hasDuplicateIndexKeys(db, collection, index))
      )
        issues.push({ collection, index: index.name, issue: 'DUPLICATES' });
    }
  }
  return {
    ready: issues.length === 0,
    doctorWritesReady: !issues.some(({ collection }) =>
      ['doctors', 'doctor_specialties', 'catalog_counters'].includes(
        collection,
      ),
    ),
    issues,
  };
}
