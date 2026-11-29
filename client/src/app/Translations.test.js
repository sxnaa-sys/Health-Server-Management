import { expect, it } from 'vitest';
import en from '../locales/en.json';
import fil from '../locales/fil.json';
import enDev from '../locales/development.en.json';
import filDev from '../locales/development.fil.json';

function leafMessages(value, path = '') {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value).flatMap(([key, child]) =>
    leafMessages(child, [path, key].filter(Boolean).join('.')),
  );
}

function placeholders(value) {
  return [...value.matchAll(/\{\{\s*(\w+)/g)].map((match) => match[1]).sort();
}

it.each([
  ['public', en, fil],
  ['development', enDev, filDev],
])(
  'matches English and Filipino keys and interpolation variables in %s copy',
  (_scope, english, filipino) => {
    const left = new Map(leafMessages(english));
    const right = new Map(leafMessages(filipino));
    expect([...right.keys()].sort()).toEqual([...left.keys()].sort());
    for (const [key, value] of left) {
      expect(right.get(key).trim(), key).not.toBe('');
      expect(placeholders(right.get(key)), key).toEqual(placeholders(value));
    }
  },
);
