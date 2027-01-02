import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { browserDataset, simplified } from '../scripts/map-data-plugin';
import { segmentDistance, toKm } from '../src/world-model';
import { isPackedDataset, packDataset, unpackDataset } from '../src/dataset-codec';
import { DatasetLoader, datasetNames, emptyMapDatasets, type Dataset } from '../src/dataset-loader';
import { createMapStyle } from '../src/map-style';
import { featureFilter, type FilterSpecification } from '@maplibre/maplibre-gl-style-spec';

const read = async (name: string): Promise<Dataset> => JSON.parse(await readFile(new URL(`../public/data/${name}.geojson`, import.meta.url), 'utf8')) as Dataset;

test('every collection survives packing without losing a digit', async () => {
  for (const name of datasetNames) {
    const data = browserDataset(name, await read(name));
    const sent = JSON.parse(JSON.stringify(packDataset(data))) as unknown;
    assert.ok(isPackedDataset(sent), name);
    assert.deepEqual(unpackDataset(sent), data, name);
  }
});

test('only what the browser never reads is left out', async () => {
  const { layers } = createMapStyle('/', emptyMapDatasets()), buildings = await read('buildings');
  for (const name of ['surface', 'terrain', 'boundaries'] as const) {
    const all = await read(name), kept = new Set(browserDataset(name, all).features), used = new Set<unknown>();
    for (const layer of layers) {
      if (!('source' in layer) || layer.source !== name) continue;
      const { filter } = featureFilter((layer as { filter?: FilterSpecification }).filter, `${layer.id}.filter`);
      for (const feature of all.features) if ([8, 15].some((zoom) => filter({ zoom } as never, { type: feature.geometry.type.replace('Multi', ''), properties: feature.properties } as never))) used.add(feature);
    }
    assert.ok(used.size > 0 && used.size < all.features.length, name);
    assert.deepEqual([...used].filter((feature) => !kept.has(feature as never)), [], name);
    assert.equal(kept.size, used.size, `${name}: nothing is sent in vain`);
  }
  const sent = browserDataset('buildings', buildings);
  assert.equal(sent.features.length, buildings.features.length);
  assert.deepEqual(Object.keys(sent.features[0]!.properties).sort(), Object.keys(buildings.features[0]!.properties).filter((key) => key !== 'bid').sort());
});

test('coordinates that would lose precision are refused', () => {
  const point = (coordinates: number[]): Dataset => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: {} }] });
  assert.throws(() => packDataset(point([1.0000001, 2])), /without loss/);
  assert.deepEqual(unpackDataset(packDataset(point([-150.123456, 40]))), point([-150.123456, 40]));
});

test('the loader accepts packed and plain collections alike', async () => {
  const parks = await read('parks');
  assert.deepEqual(await new DatasetLoader('/', async () => packDataset(parks)).load('parks'), parks);
  assert.deepEqual(await new DatasetLoader('/', async () => parks).load('parks'), parks);
});

test('lines and blocks are thinned out by less than can be seen, and keep their ends', async () => {
  for (const name of ['metro_lines', 'roads'] as const) for (const { geometry } of (await read(name)).features) {
    if (geometry.type !== 'LineString') continue;
    const sent = simplified(geometry.coordinates), line = sent.map(toKm);
    assert.deepEqual([sent[0], sent.at(-1)], [geometry.coordinates[0], geometry.coordinates.at(-1)]);
    for (const p of geometry.coordinates) { const [x, y] = toKm(p); assert.ok(line.length === 1 || Math.min(...line.slice(1).map((end, i) => segmentDistance(x, y, line[i]!, end))) <= 0.0005); }
  }
  const blocks = await read('blocks'), thinned = browserDataset('blocks', blocks), corners = (data: Dataset): number => data.features.reduce((sum, f) => sum + (f.geometry.type === 'Polygon' ? f.geometry.coordinates.flat().length : 0), 0);
  assert.equal(thinned.features.length, blocks.features.length);
  assert.ok(corners(thinned) < corners(blocks) / 2);
});
