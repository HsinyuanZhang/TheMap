import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { browserDataset } from '../scripts/map-data-plugin';
import { isPackedDataset, packDataset, unpackDataset } from '../src/dataset-codec';
import { DatasetLoader, datasetNames, type Dataset } from '../src/dataset-loader';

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
  const surface = await read('surface'), buildings = await read('buildings');
  assert.equal(browserDataset('surface', surface).features.length, surface.features.filter((f) => f.properties.kind !== 'farm').length);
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
