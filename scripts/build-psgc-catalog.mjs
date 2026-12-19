import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const input = process.argv[2];
if (!input) {
  throw new Error(
    'Usage: node scripts/build-psgc-catalog.mjs <PSGC-flat.json>',
  );
}

const source = await readFile(resolve(input));
const rows = JSON.parse(source);
if (!Array.isArray(rows))
  throw new Error('Source must be a flat PSGC JSON array');
const codePattern = /^\d{10}$/;
const byCode = new Map();
for (const row of rows) {
  if (
    !row ||
    typeof row.name !== 'string' ||
    !codePattern.test(row.psgc_id) ||
    byCode.has(row.psgc_id)
  )
    throw new Error('Source contains a malformed or duplicate PSGC record');
  byCode.set(row.psgc_id, row);
}
for (const row of rows) {
  if (row.type === 'region') {
    if (row.parent_psgc_id !== '0000000000')
      throw new Error('Region has an unexpected parent');
  } else if (!byCode.has(row.parent_psgc_id)) {
    throw new Error('Source contains a missing parent relationship');
  }
}

const children = new Map();
for (const row of rows) {
  const group = children.get(row.parent_psgc_id) ?? [];
  group.push(row);
  children.set(row.parent_psgc_id, group);
}
const childRows = (code) => children.get(code) ?? [];
const localTypes = new Set([
  'municipality',
  'component_city',
  'highly_urbanized_city',
  'independent_component_city',
  'special_geographic_area',
]);

function makeLocality(row) {
  const descendants = childRows(row.psgc_id);
  const barangays = descendants
    .filter((child) => child.type === 'barangay')
    .map((child) => ({ code: child.psgc_id, name: child.name }));
  const submunicipalities = descendants
    .filter((child) => child.type === 'submunicipality')
    .map((child) => ({
      code: child.psgc_id,
      name: child.name,
      barangays: childRows(child.psgc_id)
        .filter((barangay) => barangay.type === 'barangay')
        .map((barangay) => ({ code: barangay.psgc_id, name: barangay.name })),
    }));

  // The source models Isabela City with a non-province parent node. Keep the
  // actual selectable city code and omit that hierarchy-only wrapper.
  if (!barangays.length && !submunicipalities.length) {
    const nested = descendants.filter((child) => localTypes.has(child.type));
    if (nested.length) return nested.map(makeLocality).flat();
  }
  const count =
    barangays.length +
    submunicipalities.reduce(
      (total, group) => total + group.barangays.length,
      0,
    );
  if (!count) throw new Error('Locality has no barangay descendants');
  return [
    {
      code: row.psgc_id,
      name: row.name,
      type: row.type,
      barangays,
      submunicipalities,
    },
  ];
}

const regions = rows
  .filter((row) => row.type === 'region')
  .map((region) => {
    const children = childRows(region.psgc_id);
    const provinces = children
      .filter((row) => row.type === 'province')
      .map((province) => ({
        code: province.psgc_id,
        name: province.name,
        localities: childRows(province.psgc_id)
          .filter((row) => localTypes.has(row.type))
          .map(makeLocality)
          .flat(),
      }));
    const specialAreas = children
      .filter((row) => row.type === 'special_geographic_area')
      .map((area) => ({
        code: area.psgc_id,
        name: area.name,
        localities: childRows(area.psgc_id)
          .filter((row) => localTypes.has(row.type))
          .map(makeLocality)
          .flat(),
      }));
    const localities = children
      .filter(
        (row) =>
          localTypes.has(row.type) && row.type !== 'special_geographic_area',
      )
      .map(makeLocality)
      .flat();
    return {
      code: region.psgc_id,
      name: region.name,
      provinces,
      localities,
      specialAreas,
    };
  });

const typeCounts = Object.fromEntries(
  [...byCode.values()].reduce((counts, row) => {
    counts.set(row.type, (counts.get(row.type) ?? 0) + 1);
    return counts;
  }, new Map()),
);
const localityCount = regions.reduce(
  (count, region) =>
    count +
    region.localities.length +
    region.provinces.reduce(
      (sum, province) => sum + province.localities.length,
      0,
    ) +
    region.specialAreas.reduce((sum, area) => sum + area.localities.length, 0),
  0,
);
const expected = {
  region: 18,
  province: 82,
  municipality: 1493,
  barangay: 42010,
};
for (const [type, total] of Object.entries(expected))
  if (typeCounts[type] !== total)
    throw new Error(
      `Expected ${total} ${type} records; found ${typeCounts[type]}`,
    );
if (localityCount !== 1642)
  throw new Error(
    `Expected 1,642 selectable cities and municipalities; found ${localityCount}`,
  );
if (
  typeCounts.special_geographic_area !== 1 ||
  typeCounts.submunicipality !== 14
)
  throw new Error(
    'Source has an unexpected special-area or submunicipality count',
  );
const manito = rows.find(
  (row) => row.type === 'municipality' && row.name === 'Manito',
);
if (manito?.psgc_id !== '0500511000' || manito.parent_psgc_id !== '0500500000')
  throw new Error('Manito, Albay does not match the pinned PSGC source');

const output = {
  version: '2026-Q3',
  published: '2026-10-12',
  asOf: '2026-09-30',
  source:
    'Philippine Statistics Authority, Philippine Standard Geographic Code',
  sourceUrl: 'https://psa.gov.ph/classification/psgc',
  transformedFrom:
    'https://github.com/bendlikeabamboo/barangay-data-repository/tree/main/2026-10-12',
  sourceSha256: createHash('sha256').update(source).digest('hex'),
  sourceCounts: typeCounts,
  counts: {
    regions: 18,
    provinces: 82,
    cities: 149,
    municipalities: 1493,
    barangays: 42010,
    selectableLocalities: localityCount,
  },
  regions,
};
const destination = resolve('server/src/reference-data/psgc-2026-10-12.json');
await writeFile(destination, JSON.stringify(output));
console.log(
  `Wrote ${destination}: ${output.counts.regions} regions, ${output.counts.provinces} provinces, ${output.counts.cities} cities, ${output.counts.municipalities} municipalities, ${output.counts.barangays} barangays.`,
);
