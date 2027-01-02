import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyMapDatasets, lazyDatasetNames } from '../src/dataset-loader';
import { MAP_LIGHT, shadowOffset } from '../src/map-light';
import { MAP_LOD, MAP_ZOOM, needsCloseUpData } from '../src/map-lod';
import { createMapStyle } from '../src/map-style';

test('four contiguous LOD tiers use the Phase 4 vector thresholds', () => {
  const tiers = Object.values(MAP_LOD);
  assert.equal(tiers.length, 4);
  for (let index = 1; index < tiers.length; index += 1) assert.equal(tiers[index - 1]!.max, tiers[index]!.min);
  assert.equal(MAP_ZOOM.woods, 8.5);
  assert.equal(MAP_ZOOM.contours, 13);
  assert.equal(MAP_ZOOM.flat, 13.5);
  assert.equal(MAP_ZOOM.flatFull, 13.8);
  const style = createMapStyle('/', emptyMapDatasets());
  const layers = new Map(style.layers.map((layer) => [layer.id, layer]));
  const blocks = layers.get('blocks-fill');
  assert.ok(blocks?.type === 'fill');
  assert.deepEqual(blocks.paint?.['fill-opacity'], ['interpolate', ['linear'], ['zoom'], 13.5, 0, 13.8, 1]);
});

test('northwest light and the raster painter replace the vector surface fills', () => {
  const style = createMapStyle('/', emptyMapDatasets());
  const layers = new Map(style.layers.map((layer) => [layer.id, layer]));
  assert.ok(MAP_LIGHT.east < 0 && MAP_LIGHT.north > 0);
  assert.deepEqual(shadowOffset(7), [7, 7]);
  assert.deepEqual(shadowOffset(-0.7), [-0.7, -0.7]);
  const land = layers.get('land-fill');
  assert.ok(land?.type === 'fill');
  assert.equal(land.paint?.['fill-opacity'], 0);
  for (const id of ['coastal-shelf', 'coastline-shallows', 'wood-canopy', 'contour-shade']) assert.ok(!layers.has(id));
  assert.ok(layers.has('painted-terrain'));
});

test('blocks, buildings and trees are fetched before any layer that draws them begins', () => {
  const layers = createMapStyle('/', emptyMapDatasets()).layers.filter((layer) => 'source' in layer && (lazyDatasetNames as readonly unknown[]).includes(layer.source));
  assert.ok(layers.length > 0);
  for (const layer of layers) assert.ok(needsCloseUpData((layer.minzoom ?? 0) - 1), layer.id);
  assert.equal(needsCloseUpData(9.5), false);
});
