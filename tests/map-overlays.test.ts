import { scaleBar } from '../src/scale-control';
import { southernLatitude, WORLD_SCALE } from '../src/map-overlays';
import { worldPlaces } from '../data/world';
import { germanCities } from '../data/germany';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { featureFilter, validateStyleMin, type FilterSpecification } from '@maplibre/maplibre-gl-style-spec';
import { datasetNames, emptyMapDatasets, type MapDatasets } from '../src/dataset-loader';
import { createMapStyle, createPointAnnotations } from '../src/map-style';
import { FAR_LABEL_ZOOM, createHighwayShields, createMetroDisplay, createMetroEnds, displayLabels, tagManhattanGeometry, OVERVIEW_PLACES, METRO_COLORS, LOCAL_IDEOGRAPH_FONT } from '../src/map-overlays';
import { createLabelImage, labelImageIds, labelImageOptions } from '../src/map-label-images';
import { layerIds } from '../src/map-layer-groups';
import { toKm, segmentDistance } from '../src/world-model';
import { curvedBoundary, windingBoundary, polygonArea, closeRing } from '../data/geometry';
import { internalBoundaries } from '../data/source';

const data = Object.fromEntries(await Promise.all(datasetNames.map(async name => [name, JSON.parse(await readFile(new URL(`../public/data/${name}.geojson`, import.meta.url), 'utf8'))]))) as MapDatasets;

test('Phase 4 style validates with real data; all road casings precede fills, highways above arterials, metro above roads', () => {
  const style = createMapStyle('/', data), layers = style.layers, ids = layers.map(l => l.id);
  assert.deepEqual(validateStyleMin(style), []);
  for (const casing of ['highway-casing', 'arterial-casing', 'rural-roads-casing', 'local-roads-casing']) for (const fill of ['highways', 'arterials', 'rural-roads', 'local-roads']) assert.ok(ids.indexOf(casing) < ids.indexOf(fill));
  assert.ok(ids.indexOf('highways') > ids.indexOf('arterials'));
  assert.ok(ids.indexOf('metro-casing') > ids.indexOf('highway-centerline'));
  assert.ok(ids.indexOf('metro-lines') > ids.indexOf('metro-casing'));
  assert.ok(ids.indexOf('district-labels') > ids.indexOf('metro-lines'));
  for (const [id, width, color, zoom] of [['highways', 1.7, '#fbd971', 8.2], ['arterials', 0.85, '#ffffff', 9.5], ['local-roads', 0.65, '#ffffff', 10.2], ['rural-roads', 0.55, '#ffffff', 10.2]] as const) {
    const layer = layers.find(l => l.id === id); assert.ok(layer?.type === 'line');
    assert.equal(layer.minzoom, zoom); assert.equal(layer.paint?.['line-color'], color);
    const stops = layer.paint?.['line-width'] as unknown[];
    assert.equal(stops[4], width); assert.equal(stops[8], width * 3);
  }
});

test('highway shields are deterministic, lie on each route and are spaced at 8 km', () => {
  const shields = createHighwayShields(data.roads);
  assert.deepEqual(shields, createHighwayShields(data.roads));
  for (const id of ['A1', 'A2', 'A3']) {
    const road = data.roads.features.find(f => f.properties.id === id)!;
    assert.ok(road.geometry.type === 'LineString');
    const positions = road.geometry.coordinates.map(toKm), stops = shields.features.filter(f => f.properties.id === id);
    assert.ok(stops.length >= 3);
    stops.forEach((f, i) => {
      assert.equal(f.properties.distance, 4 + 8 * i); assert.ok(f.geometry.type === 'Point');
      const p = toKm(f.geometry.coordinates);
      assert.ok(Math.min(...positions.slice(1).map((b, j) => segmentDistance(...p, positions[j], b))) < 1e-8);
    });
  }
  assert.deepEqual(createHighwayShields(emptyMapDatasets().roads).features, []);
});

test('only common U1/U2 segments have opposite offsets; all metro parts toggle together', () => {
  const display = createMetroDisplay(data.metro_lines), ends = createMetroEnds(data.metro_lines);
  assert.deepEqual(display, createMetroDisplay(data.metro_lines)); assert.equal(ends.features.length, 20);
  for (const [id, offset] of [['U1', -1], ['U2', 1]] as const) assert.ok(display.features.some(f => f.properties.id === id && f.properties.offset === offset));
  assert.ok(display.features.filter(f => f.properties.id === 'U3').every(f => f.properties.offset === 0));
  const layers = createMapStyle('/', data).layers;
  for (const layer of layers) if ('source' in layer && ['metro-display', 'metro-ends', 'metro_stations'].includes(String(layer.source))) assert.ok((layerIds.metro as readonly string[]).includes(layer.id), layer.id);
  for (const id of ['station-labels', 'transfer-station-labels', 'metro-badges']) assert.ok((layerIds.metro as readonly string[]).includes(id));
  const line = layers.find(l => l.id === 'metro-lines'), casing = layers.find(l => l.id === 'metro-casing');
  assert.ok(line?.type === 'line' && casing?.type === 'line');
  assert.deepEqual(line.paint?.['line-width'], ['interpolate', ['linear'], ['zoom'], 7.2, 2, 12, 2.8]);
  assert.deepEqual(casing.paint?.['line-width'], ['interpolate', ['linear'], ['zoom'], 7.2, 3.8, 12, 4.8]);
  assert.deepEqual(line.paint?.['line-opacity'], ['step', ['zoom'], 1, 13.5, 0.75]);
  const normal = layers.find(l => l.id === 'normal-stations'); assert.ok(normal?.type === 'circle');
  assert.ok(JSON.stringify(normal.paint?.['circle-stroke-color']).includes(METRO_COLORS.U1));
  assert.deepEqual(createMetroDisplay(emptyMapDatasets().metro_lines).features, []);
  assert.deepEqual(createMetroEnds(emptyMapDatasets().metro_lines).features, []);
});

test('priority plates, serif districts, vertical Reserve label and airport key buildings follow Phase 4', () => {
  const style = createMapStyle('/', data), labels = style.layers.filter(l => l.type === 'symbol');
  const overview = labels.find(l => l.id === 'overview-place-labels'); assert.ok(overview?.type === 'symbol');
  assert.equal(overview.minzoom, 8.2); assert.equal(overview.layout?.['icon-text-fit'], 'both'); assert.equal(overview.paint?.['text-color'], '#1c1c1e');
  const annotations = createPointAnnotations(data);
  assert.equal(annotations.features.filter(f => f.properties.annotationType === 'place' && (OVERVIEW_PLACES as readonly unknown[]).includes(f.properties.id)).length, 7);
  for (const id of OVERVIEW_PLACES) assert.ok(data.pois.features.some(f => f.properties.id === id));
  const district = labels.find(l => l.id === 'district-labels'); assert.ok(district?.type === 'symbol');
  assert.equal(district.maxzoom, 13.2); assert.equal(district.minzoom, FAR_LABEL_ZOOM); assert.ok(LOCAL_IDEOGRAPH_FONT.includes('sans-serif'));
  const east = labels.find(l => l.id === 'reserve-east-label'); assert.ok(east?.type === 'symbol'); assert.deepEqual(east.layout?.['text-writing-mode'], ['vertical']);
  const hit = style.layers.find(l => l.id === 'airport-hit'); assert.ok(hit?.type === 'fill'); assert.equal(hit.paint?.['fill-opacity'], 0);
  const buildings = data.buildings.features.filter(f => f.properties.id === 'airport');
  assert.deepEqual(buildings.map(f => f.properties.height).sort((a, b) => Number(a) - Number(b)), [30, 60]); assert.ok(buildings.every(f => f.properties.key === 1));
});

test('shared metro detection tolerates different vertex sampling but not nearby parallel tracks or crossings', () => {
  const lines = emptyMapDatasets().metro_lines;
  const line = (id: string, coordinates: number[][]): typeof lines.features[number] => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { id } });
  lines.features = [line('U1', [[-150, 40], [-149.99, 40], [-149.98, 40]]), line('U2', [[-150, 40], [-149.98, 40]])];
  assert.ok(createMetroDisplay(lines).features.every(f => f.properties.offset !== 0));
  lines.features[1] = line('U2', [[-150, 40.00001], [-149.98, 40.00001]]);
  assert.ok(createMetroDisplay(lines).features.every(f => f.properties.offset === 0));
  lines.features[1] = line('U2', [[-149.99, 39.99], [-149.99, 40.01]]);
  assert.ok(createMetroDisplay(lines).features.every(f => f.properties.offset === 0));
});

test('flat geometry uses polygon metadata instead of unsupported polygon within expressions', () => {
  const tagged = tagManhattanGeometry(data.buildings, data.districts);
  assert.equal(tagged.features.length, data.buildings.features.length);
  assert.ok(tagged.features.filter(f => f.properties.flatManhattan === 1 && f.properties.base === 0).length > 6700);
  assert.ok(tagged.features.filter(f => ['airport', 'old-governors-house', 'city-hall'].includes(String(f.properties.id))).every(f => f.properties.flatManhattan === 0));
  assert.ok(tagged.features.filter(f => f.properties.id === 'continental-tower').every(f => f.properties.flatManhattan === 1));
  assert.ok(!('flatManhattan' in data.buildings.features[0].properties));
  assert.deepEqual(tagManhattanGeometry(emptyMapDatasets().buildings, data.districts).features, []);
  assert.ok(tagManhattanGeometry(data.buildings, emptyMapDatasets().districts).features.every(f => f.properties.flatManhattan === 0));
  const style = createMapStyle('/', data);
  for (const id of ['blocks-fill', 'building-shadows-low', 'building-shadows-high', 'buildings-flat']) {
    const layer = style.layers.find(l => l.id === id)!;
    assert.ok('filter' in layer && JSON.stringify(layer.filter).includes('flatManhattan'));
    assert.ok(!JSON.stringify(layer).includes('within'));
  }
});

test('neighbor annotations stay near the country and sea names use a valid italic font family', () => {
  const labels = displayLabels(data.labels);
  for (const [id, x, y] of [['ottoman', 18, 36], ['marseille', 47, 8.5]] as const) {
    const f = labels.features.find(f => f.properties.id === id)!; assert.ok(f.geometry.type === 'Point');
    const p = toKm(f.geometry.coordinates); assert.ok(Math.hypot(p[0] - x, p[1] - y) < 1e-8);
    assert.notDeepEqual(f.geometry, data.labels.features.find(f => f.properties.id === id)!.geometry);
  }
  assert.deepEqual(displayLabels(emptyMapDatasets().labels).features, []);
  const sea = createMapStyle('/', data).layers.find(l => l.id === 'sea-labels'); assert.ok(sea?.type === 'symbol');
  assert.deepEqual(sea.layout?.['text-font'], ['DejaVu Sans']);
});

test('Canvas label images are local and stretchable; boundary meanders are visible at overview', () => {
  assert.equal(createLabelImage('unknown'), undefined); assert.equal(createLabelImage('highway-shield'), undefined);
  assert.ok(labelImageIds.includes('place-plate-transport'));
  for (const id of labelImageIds) {
    const o = labelImageOptions(id); assert.equal(o.pixelRatio, 2); assert.ok(o.stretchX[0][0] < o.stretchX[0][1]); assert.ok(o.stretchY[0][0] < o.stretchY[0][1]);
  }
  for (const id of ['market-harlem', 'st-germain-market', 'uptown-brooklyn', 'central-beverly', 'harlem-brooklyn', 'brooklyn-richmond']) {
    const path = internalBoundaries.find(b => b.id === id)!.coordinates;
    assert.ok(Math.max(...path.map(p => segmentDistance(...p, path[0], path.at(-1)!))) > 0.35, id);
  }
});


test('winding boundaries preserve reference signed area and reject invalid inputs', () => {
  const reference = curvedBoundary([0, 0], [13, 0], 0.2, 2.5);
  const path = windingBoundary([0, 0], [13, 0], 0.65, 2.5, reference);
  assert.ok(Math.abs(polygonArea(closeRing(reference)) - polygonArea(closeRing(path))) < 1e-9);
  assert.throws(() => windingBoundary([0, 0], [0, 0], 1, 0), /distinct endpoints/);
  assert.throws(() => windingBoundary([0, 0], [1, 0], NaN, 0), /finite offsets/);
});

test('every district has a name of its own at each zoom, inside or beside it and clear of the metro where there is room', () => {
  const labels = displayLabels(data.labels).features, metro = createMetroDisplay(data.metro_lines).features;
  const at = (id: string, view: string) => { const f = labels.find(l => l.properties.id === id && l.properties.view === view)!; assert.ok(f.geometry.type === 'Point', `${id} ${view}`); return toKm(f.geometry.coordinates); };
  for (const { properties: { id } } of data.districts.features) for (const view of ['far', 'near']) assert.equal(labels.filter(l => l.properties.id === id && l.properties.view === view).length, 1, `${String(id)} ${view}`);
  // At the opening view of a laptop a name of three to five characters is some 5 km wide and 1 km high.
  for (const id of ['manhattan', 'central', 'beverly', 'st-germain', 'harlem', 'uptown', 'brooklyn', 'richmond']) {
    const [x, y] = at(id, 'near'), half = id === 'central' ? 1.6 : 2.2;
    for (const line of metro) if (line.geometry.type === 'LineString') for (const p of line.geometry.coordinates) { const q = toKm(p); assert.ok(Math.abs(q[0] - x) > half || Math.abs(q[1] - y) > 0.5, `${id} lies on ${String(line.properties.id)}`); }
  }
  const order = createMapStyle('/', data).layers.map(l => l.id);
  assert.ok(order.indexOf('district-labels') > order.indexOf('highway-shields')); assert.ok(order.indexOf('district-labels-far') > order.indexOf('metro-badges'));
});

test('from afar the scale bar counts ten times, for the world is drawn at a tenth of the size of the city', () => {
  assert.deepEqual(scaleBar(20, 11), { label: '2 km', width: 100 });
  assert.deepEqual(scaleBar(20, 8), { label: '20 km', width: 100 });
  // Alexandria lies some 400 km north of Monaco, and the whole map south of the equator.
  const [, mouth] = worldPlaces.find((place) => place.id === 'alexandria')!.position;
  assert.ok(Math.abs((mouth - 15) * WORLD_SCALE - 400) < 40);
  assert.ok(southernLatitude(240) > 15 && southernLatitude(-230) < 62);
});
test('the cities of Germany are dots with a name, wherever the map is looked at from far off, and only the capital has a ring', () => {
  const layers = new Map(createMapStyle('/', data).layers.map((layer) => [layer.id, layer])), cities = Object.keys(germanCities).sort();
  const shown = (id: string): string[] => { const { filter } = featureFilter((layers.get(id) as { filter: FilterSpecification }).filter, id); return createPointAnnotations(data).features.filter((f) => filter({ zoom: 6 } as never, { type: 'Point', properties: f.properties } as never)).map((f) => String(f.properties.id)).sort(); };
  assert.deepEqual(shown('city-dots'), cities); assert.deepEqual(shown('city-names'), cities); assert.deepEqual(shown('capital-dot'), ['berlin']);
  assert.ok(!shown('other-place-labels').some((id) => id in germanCities), 'they have no plate as well');
});
