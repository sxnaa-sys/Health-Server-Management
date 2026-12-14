import {
  inspectCatalogIndexes,
  matchesCatalogIndex,
} from '../server/src/catalog/indexes.js';
import { inspectScheduleIndexes } from '../server/src/scheduling/indexes.js';
import {
  inspectDirectoryIndexes,
  inspectRequestIndexes,
} from '../server/src/service-access/indexes.js';

function definition({
  name,
  key,
  unique,
  sparse,
  partialFilterExpression,
  collation,
  hidden,
  expireAfterSeconds,
}) {
  return {
    name,
    key,
    unique: Boolean(unique ?? name === '_id_'),
    sparse: Boolean(sparse),
    partialFilterExpression: partialFilterExpression ?? null,
    collation: collation ?? { locale: 'simple' },
    hidden: Boolean(hidden),
    expireAfterSeconds: expireAfterSeconds ?? null,
  };
}
function observedIndex(expected, indexes) {
  const compatible = indexes.find((index) =>
    matchesCatalogIndex(index, expected),
  );
  const sameKey = indexes.find(
    (index) => JSON.stringify(index.key) === JSON.stringify(expected.key),
  );
  const sameName = indexes.find((index) => index.name === expected.name);
  const index = compatible ?? sameKey ?? sameName;
  return {
    observed: index ? definition(index) : null,
    status: compatible
      ? 'COMPATIBLE'
      : sameKey
        ? 'INCOMPATIBLE'
        : sameName
          ? 'CONFLICT'
          : 'MISSING',
  };
}

export async function inspectPhase5Inventory(db) {
  const inspections = await Promise.all(
    [
      ['catalog', inspectCatalogIndexes],
      ['schedules', inspectScheduleIndexes],
      ['requests', inspectRequestIndexes],
      ['directory', inspectDirectoryIndexes],
    ].map(async ([group, read]) => [group, await read(db)]),
  );
  const rows = inspections.flatMap(([group, collections]) =>
    collections.flatMap(({ collection, planned, existing }) =>
      planned.map((index) => ({
        group,
        collection,
        expected: definition(index),
        ...observedIndex(index, existing),
      })),
    ),
  );
  const [counter] = await db
    .listCollections({ name: 'catalog_counters' }, { nameOnly: true })
    .toArray();
  const expected = definition({ name: '_id_', key: { _id: 1 } });
  const index = counter
    ? (await db.collection(counter.name).listIndexes().toArray()).find(
        ({ name }) => name === '_id_',
      )
    : null;
  rows.push({
    group: 'catalog',
    collection: 'catalog_counters',
    expected,
    observed: index ? definition(index) : null,
    status: index
      ? 'COMPATIBLE'
      : counter
        ? 'INCOMPATIBLE'
        : 'AUTO_ON_FIRST_WRITE',
  });
  return rows;
}
