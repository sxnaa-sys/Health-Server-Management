// Read only the last observation for each capture, as reruns replace its PNG.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const singleLanguage = new Set([
  'verification-challenge',
  'child-enrollment',
  'recover-challenge',
  'recover-verified',
  'admin-reports',
]);
const root = process.argv[2] ?? '.tmp/final';
for (const [name, expected] of [
  ['evidence', 107],
  ['dev-evidence', 37],
]) {
  const directory = join(root, name);
  const observations = new Map();
  const views = new Set();
  for (const line of (await readFile(join(directory, 'checks.jsonl'), 'utf8'))
    .trim()
    .split('\n')) {
    const entry = JSON.parse(line);
    assert.match(entry.name, /^[a-z0-9-]+$/);
    views.add(entry.name);
    observations.set([entry.name, entry.lang, entry.width].join('-'), entry);
  }
  assert.equal(views.size, expected, name + ' view count');
  for (const view of views) {
    for (const language of singleLanguage.has(view) ? ['en'] : ['en', 'fil']) {
      for (const width of [360, 768, 1366]) {
        const key = [view, language, width].join('-');
        const row = observations.get(key);
        assert(row, key);
        assert.equal(row.overflow, 0, key);
        assert.equal(row.h1, 1, key);
        assert.equal(row.missingAlt, 0, key);
        assert.deepEqual(row.unlabeled, [], key);
        assert.deepEqual(row.untranslated, [], key);
        const image = await readFile(join(directory, key + '.png'));
        assert.equal(image.readUInt32BE(0), 0x89504e47, key);
        assert.equal(image.readUInt32BE(16), width, key);
      }
    }
  }
  console.log(
    name,
    views.size,
    'views,',
    observations.size,
    'captures checked',
  );
}
