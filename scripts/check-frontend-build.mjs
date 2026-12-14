import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const assets = new URL('../client/dist/assets/', import.meta.url);
const files = (await readdir(assets)).filter((name) =>
  /\.(?:js|css)$/.test(name),
);
assert(
  files.some((name) => name.endsWith('.js')),
  'Run npm run build first',
);
const output = (
  await Promise.all(
    files.map((name) => readFile(new URL(name, assets), 'utf8')),
  )
).join('\n');

const developmentMarkers = [
  '/dev/admin',
  '/dev/doctor',
  '/dev/patient',
  '/dev/brand',
  '/dev/components',
  '/dev/auth',
  'Development code:',
  '/registration/simulation',
  '/contact/simulation',
  '/email-outbox',
  'registrationSimulated',
  'PAT-DEMO-',
  'DOC-DEMO-',
  'REC-DEMO-',
  'ACC-DEMO-',
  'Private synthetic draft',
  'mongodb+srv://',
  'CHECKPOINT_PRIVATE_CATEGORY_805',
];
for (const marker of developmentMarkers) {
  assert(
    !output.includes(marker),
    `Development marker in production: ${marker}`,
  );
}
console.log(
  `Production isolation verified across ${files.length} CSS and JavaScript assets.`,
);
