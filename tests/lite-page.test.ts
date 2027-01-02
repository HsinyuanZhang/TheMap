import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { datasetNames, type Dataset, type DatasetName } from '../src/dataset-loader';
import { litePage } from '../scripts/lite-page';
import { METRO_COLORS, WORLD_NAMES } from '../src/map-overlays';
import { stadiums } from '../data/stadiums';
import { germanCities } from '../data/germany';

const data = Object.fromEntries(datasetNames.map((name) => [name, JSON.parse(readFileSync(`public/data/${name}.geojson`, 'utf8')) as Dataset])) as Record<DatasetName, Dataset>;
const page = litePage(data);

test('the schematic page is one small file that loads nothing else', () => {
  assert.ok(gzipSync(page).length < 20_000, `the page weighs ${gzipSync(page).length} bytes`);
  assert.doesNotMatch(page, /<script[^>]+src|rel="(stylesheet|preload|modulepreload)"|<img|@import|url\(|fetch\(/);
  assert.doesNotMatch(page, /NaN|undefined/);
});
test('the schematic shows every district, line, station, stadium and country', () => {
  for (const { properties } of data.districts.features) assert.ok(page.includes(`#place=${properties.id}"`), String(properties.name));
  for (const id of Object.keys(METRO_COLORS)) assert.ok(page.includes(`class="l">${id}<`), id);
  // One for each station and each of Germany's cities, and the ring of its capital.
  const cities = Object.entries(germanCities);
  assert.equal(page.match(/<circle/g)!.length, data.metro_stations.features.length + cities.length + 1);
  for (const [id, { name }] of cities) assert.match(page, new RegExp(`#place=${id}"(?:(?!</a>).)*>${name}</text>`), name);
  for (const { name } of stadiums) assert.ok(page.includes(`>${name}</text>`), name);
  for (const { name, kind } of WORLD_NAMES) if (kind !== 'tall') assert.ok(page.includes(`>${name}</text>`), name);
});
test('every place that the schematic links to exists on the full map', () => {
  const known = new Set((['districts', 'pois', 'land'] as const).flatMap((name) => data[name].features.map((f) => String(f.properties.id))));
  for (const [, id] of page.matchAll(/#place=([\w-]+)"/g)) assert.ok(known.has(id!), id);
});
