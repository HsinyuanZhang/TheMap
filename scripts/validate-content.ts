import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { ClickableCollections } from './content-links';
import { validatePlaces } from './validate-places';

// The texts are edited far more often than the map, so they are checked on every build, on their own.
const names = ['land', 'districts', 'parks', 'roads', 'buildings', 'pois'] as const;
const collections = Object.fromEntries(await Promise.all(names.map(async (name) =>
  [name, JSON.parse(await readFile(resolve('public/data', `${name}.geojson`), 'utf8'))]))) as unknown as ClickableCollections;
console.log(`Validated ${(await validatePlaces(collections)).size} place texts.`);
