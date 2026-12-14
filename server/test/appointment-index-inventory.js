import assert from 'node:assert/strict';
import { inspectIndexPlan } from '../src/auth/indexes.js';
import {
  inspectCatalogIndexes,
  matchesCatalogIndex,
} from '../src/catalog/indexes.js';
import { inspectScheduleIndexes } from '../src/scheduling/indexes.js';
import {
  inspectDirectoryIndexes,
  inspectRequestIndexes,
} from '../src/service-access/indexes.js';
import {
  inspectAppointmentIndexes,
  syntheticAppointmentDatabase,
} from '../src/appointments/indexes.js';
import { inspectAvailabilityIndexes } from '../src/appointments/availability/indexes.js';
import { bookingAppointmentIndexPlan } from '../src/appointments/booking/reads.js';
import { managementAppointmentIndexPlan } from '../src/appointments/admin/indexes.js';
import { doctorAppointmentIndexPlan } from '../src/appointments/doctor/indexes.js';

export async function verifyAppointmentInventory(
  db,
  extraPlans = [],
  expectedCount = 30,
) {
  assert(syntheticAppointmentDatabase(db));
  const inspections = await Promise.all(
    [
      ['5 catalog', inspectCatalogIndexes(db)],
      ['5 schedule', inspectScheduleIndexes(db)],
      ['5 service requests', inspectRequestIndexes(db)],
      ['5 public directory', inspectDirectoryIndexes(db)],
      ['6.1 lifecycle', inspectAppointmentIndexes(db)],
      ['6.2 availability', inspectAvailabilityIndexes(db, 2000)],
      ['6.3 tracking', inspectIndexPlan(db, bookingAppointmentIndexPlan)],
      [
        '6.4 Administrator',
        inspectIndexPlan(db, managementAppointmentIndexPlan),
      ],
      ['6.5 Doctor', inspectIndexPlan(db, doctorAppointmentIndexPlan)],
      ...extraPlans.map(([area, plan]) => [area, inspectIndexPlan(db, plan)]),
    ].map(async ([area, work]) => [area, await work]),
  );
  const inventory = new Map();
  for (const [area, collections] of inspections) {
    for (const { collection, existing, planned } of collections) {
      for (const expected of planned) {
        const key = collection + '/' + expected.name;
        const current = existing.find((entry) =>
          matchesCatalogIndex(entry, expected),
        );
        assert(current, 'Isolated index absent or incompatible: ' + key);
        const entry = inventory.get(key) ?? {
          collection,
          name: expected.name,
          key: expected.key,
          unique: !!current.unique,
          partial: current.partialFilterExpression,
          collation: current.collation ?? { locale: 'simple' },
          sparse: current.sparse,
          expireAfterSeconds: current.expireAfterSeconds,
          areas: [],
        };
        if (!entry.areas.includes(area)) entry.areas.push(area);
        inventory.set(key, entry);
      }
    }
  }
  const manifest = [...inventory.values()].sort((a, b) =>
    (a.collection + '/' + a.name).localeCompare(b.collection + '/' + b.name),
  );
  assert.equal(manifest.length, expectedCount);
  process.stdout.write(
    (extraPlans.length
      ? 'Isolated Phase 7 index inventory ('
      : 'Isolated appointment index inventory (') +
      manifest.length +
      ' definitions) ' +
      JSON.stringify(manifest) +
      '\n',
  );
}
