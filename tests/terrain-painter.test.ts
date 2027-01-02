import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { booleanPointInPolygon, point } from '@turf/turf';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { datasetNames, emptyMapDatasets, type Dataset, type MapDatasets } from '../src/dataset-loader';
import { DENSITY, DistanceField, WorldModel, segmentDistance, toKm, toLngLat, worldHash } from '../src/world-model';
import { PAINT, paintPixelRatio, paintPixels, paintWorkerCount, tileView, stripeCoverage, type Pixels } from '../src/terrain-painter';
import { ByteLRU } from '../src/paint-cache';
import { beverlyElevationAt } from '../data/generate';

const data: MapDatasets = Object.fromEntries(await Promise.all(datasetNames.map(async name => [name,
  JSON.parse(await readFile(new URL(`../public/data/${name}.geojson`, import.meta.url), 'utf8')) as Dataset]))) as unknown as MapDatasets;
const world = new WorldModel(data);
const lines = (kind: string): Array<[number, number][]> => data.boundaries.features.filter(f => f.properties.kind === kind)
  .flatMap(f => f.geometry.type === 'LineString' ? [f.geometry.coordinates.map(p => [...toKm(p)] as [number, number])] : []);

test('tiles are painted at screen density, one worker per spare core, without changing world bounds', () => {
  assert.equal(paintPixelRatio(1), 1); assert.equal(paintPixelRatio(2), 2); assert.equal(paintPixelRatio(1.25), 2); assert.equal(paintPixelRatio(6), 2);
  assert.throws(() => paintPixelRatio(NaN), /Invalid/); assert.throws(() => paintPixelRatio(0), /Invalid/);
  assert.deepEqual([undefined, 1, 2, 4, 8, 64].map(paintWorkerCount), [1, 1, 1, 3, 4, 4]);
  const normal = tileView(12, 342, 1547), retina = tileView(12, 342, 1547, paintPixelRatio(2));
  assert.equal(normal.width, 512); assert.equal(retina.width, 1024); assert.equal(retina.height, 1024);
  for (const key of ['west', 'east', 'north', 'south'] as const) assert.equal(retina[key], normal[key]);
  assert.notEqual(normal.east - normal.west, normal.north - normal.south);
  assert.throws(() => tileView(12, 342, 1547, 0), /Invalid/);
  assert.throws(() => tileView(3, 0, 0), /Invalid/);
  assert.throws(() => tileView(12, -1, 0), /Invalid/);
  const crop = { ...normal, width: 32, height: 32, east: normal.west + 0.5, south: normal.north - 0.5, pixelRatio: 2 };
  assert.deepEqual(paintPixels(world, crop).data, paintPixels(world, crop).data);
  assert.throws(() => paintPixels(world, { ...crop, width: 0 }), /Invalid/);
  assert.throws(() => paintPixels(world, { ...crop, west: NaN }), /Invalid/);
});
function tileAt(z: number, x: number, y: number): [number, number, number] {
  const [lng, lat] = toLngLat([x, y]), n = 2 ** z;
  return [z, Math.floor((lng + 180) / 360 * n), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n)];
}
function seam(a: Pixels, b: Pixels, vertical: boolean): number {
  let difference = 0;
  for (let p = 0; p < 512; p++) for (let c = 0; c < 3; c++) {
    const i = vertical ? ((511 * 512 + p) * 4 + c) : ((p * 512 + 511) * 4 + c);
    const j = vertical ? p * 4 + c : p * 512 * 4 + c;
    difference += Math.abs(a.data[i] - b.data[j]);
  }
  return difference / (512 * 3 * 255);
}

test('dataset-backed world surfaces cover every district and airport without DOM access', () => {
  const seen = new Map<string, Set<string>>();
  for (let y = 0; y < 34; y += 0.7) for (let x = -2; x < 36; x += 0.7) {
    const s = world.sample(x, y), surfaces = seen.get(s.district) ?? new Set();
    surfaces.add(s.surface); seen.set(s.district, surfaces);
    if (s.district === 'reserve') assert.ok(['wood', 'farm', 'town'].includes(s.surface));
    assert.ok(s.density >= 0 && s.density <= 1);
  }
  for (const f of data.districts.features) assert.ok(seen.has(String(f.properties.id)), String(f.properties.id));
  for (const id of ['reserve', 'beverly', 'fleet-port']) assert.ok(seen.get(id)?.has('wood'));
  assert.ok(seen.get('reserve')?.has('town'));
  for (const [id, expected] of Object.entries({ manhattan: 'highrise', central: 'midrise', beverly: 'lowdensity', 'st-germain': 'lowrise', 'the-market': 'highrise', harlem: 'airport', uptown: 'midrise', brooklyn: 'lowrise', richmond: 'lowdensity', 'fleet-port': 'military', reserve: 'farm' })) assert.ok(seen.get(id)?.has(expected), `${id} must contain ${expected}`);
  // The Central district's towers stand on both sides of Central Park, which runs through the middle of the core.
  assert.equal(world.sample(11.3, 3.6).surface, 'highrise');
  assert.equal(world.sample(12.7, 3.6).surface, 'highrise');
  assert.equal(world.sample(12, 5).surface, 'park');
  assert.equal(world.sample(12, 7.35).surface, 'lake');
  for (const f of data.surface.features.filter(f => f.properties.kind === 'airport')) {
    assert.equal(f.geometry.type, 'Polygon');
    if (f.geometry.type !== 'Polygon') continue;
    const points = f.geometry.coordinates[0].slice(0, -1), center = points.reduce((a, p) => [a[0] + p[0] / points.length, a[1] + p[1] / points.length], [0, 0]);
    const x = (center[0] + 150) * 111.32 * Math.cos(40 * Math.PI / 180), y = (center[1] - 40) * 110.574;
    for (let dx = -1.2; dx <= 1.2; dx += 0.4) for (let dy = -1.2; dy <= 1.2; dy += 0.4) assert.equal(world.sample(x + dx, y + dy).surface, 'airport');
  }
  for (const [x, y] of [[16.7, 4.5], [19, 6], [26, 5]]) assert.equal(world.elevationAt(x, y), beverlyElevationAt([x, y]));
  assert.equal(world.quarterAt(5, 8, 'manhattan').angle, 0);
  assert.equal(world.quarterAt(1, 1, 'manhattan').angle, 24 * Math.PI / 180);
  assert.equal(world.quarterAt(5, 1, 'manhattan').angle, 2 * Math.PI / 180);
  assert.equal(world.quarterAt(12, 5, 'central').angle, 11 * Math.PI / 180);
  assert.notEqual(world.quarterAt(5, 12).id, world.quarterAt(8, 15).id);
  const empty = new WorldModel(emptyMapDatasets());
  assert.equal(empty.sample(0, 0).surface, 'sea');
  assert.equal(empty.elevationAt(0, 0), 0);
  assert.ok(worldHash(-1, 0) >= 0 && worldHash(-1, 0) < 1);
});

test('district lookups answered from the cell cache match a direct point-in-polygon test', () => {
  // The reserve's uplands are a part of it with ground of their own.
  const regions = [...data.surface.features.filter(f => f.properties.kind === 'upland').map(f => ({ id: 'upland', f })), ...data.districts.features.map(f => ({ id: String(f.properties.id), f })), ...data.land.features.map(f => ({ id: String(f.properties.kind), f }))];
  let checked = 0;
  for (let i = 0; i < 4000; i++) {
    const x = -8 + worldHash(i, 1, 901) * 52, y = -6 + worldHash(i, 2, 902) * 48;
    const expected = regions.find(r => booleanPointInPolygon(point(toLngLat([x, y])), r.f as Feature<Polygon | MultiPolygon>))?.id ?? 'sea';
    assert.equal(world.districtAt(x, y), expected, `district at ${x.toFixed(3)}, ${y.toFixed(3)}`);
    checked++;
  }
  assert.equal(checked, 4000);
});

test('the uplands of the reserve climb from the plain to the crest without a seam at the border', () => {
  const surfaces = new Set<string>(); let highest = 0;
  for (let i = 0; i < 3000; i++) {
    const x = 37 + worldHash(i, 5, 905) * 26, y = 14 + worldHash(i, 6, 906) * 30, sample = world.sample(x, y);
    if (sample.district !== 'upland') continue;
    surfaces.add(sample.surface); highest = Math.max(highest, world.worldHeightAt(x, y));
  }
  assert.deepEqual([...surfaces].sort(), ['farm', 'foreign', 'wood']);
  assert.ok(highest > 1200, `the uplands reach ${highest.toFixed(0)} m`);
  // Across the crest, from Monaco into Marseille, the relief goes on evenly.
  let crossing = 50; while (world.districtAt(crossing, 32) === 'upland') crossing += 0.01;
  assert.equal(world.districtAt(crossing + 0.02, 32), 'marseille');
  const step = Math.abs(world.shadingElevationAt(crossing - 0.02, 32, 'upland') - world.shadingElevationAt(crossing + 0.02, 32, 'marseille'));
  assert.ok(step < 40, `${step.toFixed(1)} m`);
});

test('distance fields are exact near their lines and interpolate within tolerance away from them', () => {
  const field = new DistanceField(5, 0.5, 1.3), segments: Array<[[number, number], [number, number]]> = [];
  for (let i = 0; i < 40; i++) {
    const a: [number, number] = [i * 0.5, Math.sin(i * 0.4) * 3], b: [number, number] = [(i + 1) * 0.5, Math.sin((i + 1) * 0.4) * 3];
    segments.push([a, b]); field.add(a, b);
  }
  let worst = 0;
  for (let i = 0; i < 3000; i++) {
    const x = -6 + worldHash(i, 3, 903) * 32, y = -9 + worldHash(i, 4, 904) * 18;
    const exact = Math.min(5, ...segments.map(([a, b]) => segmentDistance(x, y, a, b))), value = field.at(x, y);
    if (exact < 0.1) assert.ok(Math.abs(value - exact) < 1e-9, 'close to a line the distance is exact');
    else if (exact < 0.6) assert.ok(Math.abs(value - exact) < 0.1 * Math.SQRT1_2, 'and near it the lattice is fine');
    worst = Math.max(worst, Math.abs(value - exact));
  }
  // Bilinear interpolation of a distance on a 0.5 km lattice can be off by at most half a cell diagonal.
  assert.ok(worst < 0.5 * Math.SQRT1_2 + 1e-9, `interpolated distance error ${worst.toFixed(3)} km`);
  assert.equal(field.at(100, 100), 5);
});

test('the built-up area peaks at the cores, thins towards the reserve line and never crosses it', () => {
  assert.ok(world.densityAt(11.6, 3.6) > DENSITY.highrise, 'Central core');
  assert.ok(world.densityAt(13.2, 12.8) > DENSITY.highrise, 'The Market core');
  assert.equal(world.densityAt(22, 30, 'reserve'), 0);
  assert.equal(world.fringeAt(8, 13), 1, 'well inside the city nothing is held back');
  const edge = lines('reserve-city').flat();
  assert.ok(edge.length > 200);
  let open = 0, built = 0;
  for (const [x, y] of edge) {
    const fringe = world.fringeAt(x, y);
    assert.ok(fringe <= 0.5 + 1e-9, 'on the line itself building has at most half faded in');
    if (fringe < 0.05) open++; else built++;
  }
  assert.ok(open > edge.length * 0.2 && built > edge.length * 0.2, `the edge of town is irregular: ${open} open, ${built} built`);
  // Walking inwards from the line, the city only ever fills in.
  for (const [x, y, dx, dy] of [[22, 24.6, 0, -1], [27.6, 13, -1, 0], [20, 24.4, 0, -1]] as const) {
    let previous = -1;
    for (let step = 0; step <= 3; step += 0.5) {
      const fringe = world.fringeAt(x + dx * step, y + dy * step);
      if (step >= 2.5) assert.equal(fringe, 1);
      assert.ok(fringe >= previous - 0.35, 'no collapse back to open ground deeper in');
      previous = fringe;
    }
  }
});

test('relief and ground cover run on across the land border instead of changing at it', () => {
  const borders = [...lines('north-border').flat()];
  assert.ok(borders.length > 100);
  let compared = 0, colour = 0, woodEdges = 0;
  for (let i = 5; i < borders.length - 5; i += 9) {
    const [x, y] = borders[i], [ax, ay] = borders[i - 1], [bx, by] = borders[i + 1], length = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / length * 0.03, ny = (bx - ax) / length * 0.03;
    const inside = world.districtAt(x - nx, y - ny), outside = world.districtAt(x + nx, y + ny);
    if (inside === outside || [inside, outside].includes('sea')) continue;
    const a = world.shadingElevationAt(x - nx, y - ny, inside), b = world.shadingElevationAt(x + nx, y + ny, outside);
    assert.ok(Math.abs(a - b) < 8, `relief steps ${Math.abs(a - b).toFixed(1)} m across the border at ${x.toFixed(2)}, ${y.toFixed(2)}`);
    if (world.wildAt(x - nx * 3, y - ny * 3) !== world.wildAt(x + nx * 3, y + ny * 3)) woodEdges++;
    const strip = paintPixels(world, { west: x - 0.4, east: x + 0.4, south: y - 0.4, north: y + 0.4, width: 8, height: 8 }, 0);
    let low = 255, high = 0;
    for (let p = 1; p < strip.data.length; p += 4) { low = Math.min(low, strip.data[p]); high = Math.max(high, strip.data[p]); }
    colour = Math.max(colour, high - low); compared++;
  }
  assert.ok(compared > 20);
  assert.ok(woodEdges <= compared * 0.15, 'woods do not stop at the border');
  assert.ok(colour < 45, `ground colour jumps by ${colour} levels somewhere on the border`);
  assert.equal(world.aridityAt(20, 20), 0);
  assert.ok(world.aridityAt(120, 160) > 0.9, 'the far north-east interior is dry');
  assert.ok(world.aridityAt(300, 100) === 0 && world.aridityAt(-90, -60) === 0, 'the eastern island and the south of the western continent are green');
  assert.ok(world.aridityAt(-60, 25) > 0.6, 'the tablelands behind Hollywood are dry');
  // The world lies on the southern half of its planet: hot towards the north, cold towards the south, and mild in between.
  assert.ok(world.rainforestAt(235, 200) > 0.9 && world.savannaAt(120, 195) > 0.7 && world.coldAt(120, 195) === 0, 'the far north is tropical');
  assert.ok(world.coldAt(-105, -200) > 0.85 && world.coldAt(160, -130) > 0.25 && world.coldAt(190, -20) === 0, 'the far south is cold and the middle is not');
  assert.ok(world.nileDistance(97, 96) < 4 && world.riverDistance(97, 96) < 4, 'the Nile crosses the desert');
});

test('the outer world is finite, illuminated land: dry in the north, mountains before Marseille, sea all round', () => {
  for (const [x, y, district] of [[19, 40, 'ottoman'], [44, 15, 'marseille'], [90, 100, 'ottoman'], [106, -22, 'marseille'], [190, -40, 'foreign'], [-110, -80, 'foreign'], [305, 100, 'foreign']] as const) {
    const sample = world.sample(x, y);
    assert.equal(sample.district, district, `${x}, ${y}`); assert.equal(sample.surface, 'foreign');
    const elevation = world.elevationAt(x, y);
    assert.ok(elevation >= 1 && elevation <= 2900);
  }
  for (const [x, y] of [[-5, 9], [60, -60], [20, 220], [-230, 0], [340, 200], [-20, 150]] as const) {
    assert.equal(world.sample(x, y).surface, 'sea', `${x}, ${y}`);
    assert.ok(world.worldHeightAt(x, y) < 0, 'at sea the relief grid tells the distance from the coast');
  }
  const north = paintPixels(world, { west: 100, east: 110, south: 140, north: 147, width: 64, height: 48 });
  const east = paintPixels(world, { west: 86, east: 94, south: 14, north: 22, width: 64, height: 48 });
  const channel = (p: Pixels, c: number): number => p.data.reduce((sum, v, i) => sum + (i % 4 === c ? v : 0), 0) / (p.width * p.height);
  assert.ok(channel(north, 0) > channel(north, 2) + 25, 'arid land is warm');
  const crest = Math.max(...Array.from({ length: 30 }, (_, i) => Math.max(...Array.from({ length: 30 }, (_, k) => world.shadingElevationAt(50 + k, 4 + i, 'foreign')))));
  assert.ok(crest > 900 && world.shadingElevationAt(37.2, 15, 'foreign') < 200, `mountains stand between Monaco and Marseille, clear of the border: ${crest.toFixed(0)} m`);
  assert.ok(channel(east, 1) > channel(east, 2) && channel(east, 1) > channel(east, 0), 'the hills beyond the mountains stay green');
  assert.ok(new Set(north.data).size > 40, 'mountain relief is visible');
});

test('farmland is laid out in field systems with seven tones and bounded plots; streets are pixel-filtered', () => {
  const tones = new Set<number>(), systems = new Set<number>();
  for (let y = 12; y < 33; y += 0.13) for (let x = 29; x < 35; x += 0.13) {
    const field = world.fieldAt(x, y); tones.add(field.tone); systems.add(Math.floor(world.quarterAt(x, y, 'reserve').id * 1e6));
    assert.ok(field.edge >= 0 && field.edge < 0.25);
    assert.deepEqual(field, world.fieldAt(x, y));
  }
  assert.deepEqual([...tones].sort(), [0, 1, 2, 3, 4, 5, 6]);
  assert.ok(systems.size > 20, 'neighbouring field systems plough in their own directions');
  for (const x of [-12.4, -1, 0, 0.7, 25]) assert.ok(Math.abs(stripeCoverage(x, 0.25, 0.02, 1) - 0.08) < 1e-10);
  assert.equal(stripeCoverage(0.01, 0.25, 0.02, 0.01), 1);
  assert.equal(stripeCoverage(0.1, 0.25, 0.02, 0.01), 0);
});

test('the same tile always paints the same pixels, whatever margin it is painted with', () => {
  const view = tileView(...tileAt(13, 19, 6));
  const a = paintPixels(world, view), b = paintPixels(world, view);
  assert.deepEqual(a.data, b.data);
  assert.equal(a.data.length, 512 * 512 * 4);
  assert.ok(new Set(a.data).size > 60);
  assert.deepEqual(a.data, paintPixels(world, view, 64).data, 'pixels must not depend on the bleed');
  const urban = tileView(...tileAt(13, 12, 5));
  assert.deepEqual(paintPixels(world, urban).data, paintPixels(world, urban, 96).data, 'street blocks must not depend on the tile extent');
  assert.deepEqual(new WorldModel(data).sample(21.3, 17.7), world.sample(21.3, 17.7), 'caches must not change answers');
  assert.equal(PAINT.bleed, 4);
});

test('three adjacent coast, urban and woodland tile pairs differ by less than 3% along seams', () => {
  for (const [z, x, y, vertical] of [[11, 1, 0, false], [13, 12, 5, true], [13, 22, 6, false]] as const) {
    const [tz, tx, ty] = tileAt(z, x, y);
    const a = paintPixels(world, tileView(tz, tx, ty));
    const b = paintPixels(world, tileView(tz, tx + (vertical ? 0 : 1), ty + (vertical ? 1 : 0)));
    const difference = seam(a, b, vertical);
    console.log(`Paint seam z${z} ${vertical ? 'south' : 'east'}: ${(difference * 100).toFixed(3)}%`);
    assert.ok(difference < 0.03, String(difference));
  }
});

test('buildings are drawn only close up, and the buildings switch takes them and the airport terminal away', () => {
  const town = { west: 10.5, north: 4.6, east: 12.8, south: 2.5, width: 128, height: 128 };
  assert.deepEqual(paintPixels(world, { ...town, buildings: false }).data, paintPixels(world, town).data);
  const street = { west: 10.5, north: 4.2, east: 11, south: 3.7, width: 128, height: 128 };
  assert.notDeepEqual(paintPixels(world, { ...street, buildings: false }).data, paintPixels(world, street).data);
  const airport = data.pois.features.find(f => f.properties.id === 'airport');
  assert.ok(airport && airport.geometry.type === 'Point');
  const [x, y] = toKm(airport.geometry.coordinates), field = { west: x - 1.5, east: x + 1.5, south: y - 1.5, north: y + 1.5, width: 160, height: 160 };
  assert.notDeepEqual(paintPixels(world, { ...field, buildings: false }).data, paintPixels(world, field).data);
  // Zooming in refines the same picture: a 2x view averages back to the 1x view.
  const coarse = paintPixels(world, { west: 20, east: 24, south: 26, north: 30, width: 64, height: 64 }, 0);
  const fine = paintPixels(world, { west: 20, east: 24, south: 26, north: 30, width: 256, height: 256 }, 0);
  let difference = 0;
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) sum += fine.data[((j * 4 + v) * 256 + i * 4 + u) * 4 + c];
    difference += Math.abs(sum / 16 - coarse.data[(j * 64 + i) * 4 + c]);
  }
  assert.ok(difference / (64 * 64 * 3) < 6, `levels of detail disagree by ${(difference / (64 * 64 * 3)).toFixed(2)} levels on average`);
});

test('byte-bounded LRU refreshes recency, evicts old entries, clears, and refuses oversized tiles', () => {
  const cache = new ByteLRU(8), a = new ArrayBuffer(4), b = new ArrayBuffer(4);
  assert.equal(cache.get('none'), undefined);
  cache.set('a', a); cache.set('b', b); assert.equal(cache.get('a'), a);
  cache.set('c', new ArrayBuffer(4)); assert.equal(cache.get('b'), undefined);
  cache.set('a', new ArrayBuffer(10)); assert.equal(cache.get('a'), undefined);
  assert.ok(cache.bytes <= 8);
  cache.clear(); assert.equal(cache.bytes, 0); assert.equal(cache.get('c'), undefined);
  assert.throws(() => new ByteLRU(-1), /Invalid/);
});

test('Hollywood has mountains in the west and, on level ground in the east, shops, a theme park and film studios', () => {
  assert.equal(world.sample(-16.25, 8.62).surface, 'themepark');
  assert.ok(Array.from({ length: 40 }, (_, i) => world.coastDistance(-17 + i * 0.05, 7.1 + i * 0.045)).some(d => d < 0.1) && world.sample(-15.6, 7.75).surface === 'themepark', 'the park reaches the south shore');
  assert.equal(world.sample(-16.9, 15.2).surface, 'studio');
  assert.ok(['highrise', 'midrise'].includes(world.sample(-12.6, 12.2).surface));
  let west = 0, mountains = 0, crest = 0;
  for (let x = -28; x < -21.5; x += 0.25) for (let y = 4; y < 19; y += 0.25) if (world.districtAt(x, y) === 'hollywood') {
    west++; if (world.sample(x, y).surface === 'foreign') mountains++;
    crest = Math.max(crest, world.worldHeightAt(x, y));
  }
  assert.ok(mountains / west > 0.9 && crest > 600, `${(mountains / west * 100).toFixed(0)}% open mountain country, up to ${crest.toFixed(0)} m`);
});
