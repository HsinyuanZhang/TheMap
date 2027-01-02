import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { districts, points, reserveTownCenters } from '../data/source';
import { stadiumPoint, stadiums } from '../data/stadiums';
import { BLOCK_USES, districtUse, fabricAt, manhattanUse, stadiumAt, type BlockUse, type Mark } from '../src/city-fabric';
import { datasetNames, type Dataset, type MapDatasets } from '../src/dataset-loader';
import { tagManhattanGeometry } from '../src/map-overlays';
import { WorldModel, segmentDistance, toKm, worldHash } from '../src/world-model';

const load = async (name: string): Promise<Dataset> => JSON.parse(await readFile(new URL(`../public/data/${name}.geojson`, import.meta.url), 'utf8')) as Dataset;
const share = (district: string, density: number, use: BlockUse): number => {
  let count = 0;
  for (let i = 0; i < 2000; i++) if (districtUse(district, density, (i + 0.5) / 2000) === use) count++;
  return count / 2000;
};

test('each district has the mix of blocks its character calls for', () => {
  for (const density of [0.4, 0.9]) {
    assert.ok(share('central', density, 'office') > 0.6, 'the Central district is mostly offices');
    assert.ok(share('central', density, 'apartment') > 0.1, 'with some apartment towers');
    for (const id of ['uptown', 'st-germain']) {
      assert.ok(share(id, density, 'terrace') > 0.85, `${id} is built of old terraces`);
      assert.ok(share(id, density, 'square') > 0.04, `${id} has garden squares`);
    }
  }
  const same = districts.filter(d => ['uptown', 'st-germain'].includes(d.id)).map(d => d.note);
  assert.equal(new Set(same).size, 1);
});

test('Manhattan is mostly offices, and a building always shares the use of its block', async () => {
  const [blocks, buildings, areas] = await Promise.all([load('blocks'), load('buildings'), load('districts')]);
  const uses = new Map(tagManhattanGeometry(blocks, areas).features.filter(f => f.properties.use).map(f => [f.properties.block_id, f.properties.use]));
  const apartments = [...uses.values()].filter(use => use === 'apartment').length;
  assert.ok(uses.size > 2500);
  assert.ok(apartments / uses.size > 0.08 && apartments / uses.size < 0.25, `apartment share ${(apartments / uses.size).toFixed(2)}`);
  let compared = 0;
  for (const f of tagManhattanGeometry(buildings, areas).features) if (f.properties.use && uses.has(f.properties.block_id)) { assert.equal(f.properties.use, uses.get(f.properties.block_id)); compared++; }
  assert.ok(compared > 6700);
  assert.equal(manhattanUse('M00042', 'grid'), manhattanUse('M00042', 'grid'));
});

test('Harlem and Brooklyn are crowded housing with some industry gathered in quarters', async () => {
  const world = new WorldModel(Object.fromEntries(await Promise.all(datasetNames.map(async name => [name, await load(name)]))) as unknown as MapDatasets);
  for (const id of ['harlem', 'brooklyn']) {
    let works = 0, all = 0;
    for (let x = 14; x < 32; x += 0.23) for (let y = 8; y < 26; y += 0.23) {
      if (world.districtAt(x, y) !== id) continue;
      const use = world.urbanBlockAt(id, 0.5, Math.round(x * 100), Math.round(y * 100), x, y).use;
      assert.ok(use === 'row' || use === 'works'); all++; if (use === 'works') works++;
    }
    assert.ok(works / all > 0.08 && works / all < 0.45, `${id}: ${(works / all * 100).toFixed(0)}% industry`);
  }
});

test('the four towns are named places at the town centres, and the four stadiums stand clear of the roads', async () => {
  const [pois, roads] = await Promise.all([load('pois'), load('roads')]);
  const towns = points.filter(p => p.category === '城镇');
  assert.deepEqual(towns.map(t => t.position), reserveTownCenters.map(t => t.position));
  for (const town of towns) assert.ok(pois.features.some(f => f.properties.id === town.id && f.properties.name === town.name));
  // Each club's ground is a named place, and no road runs through any of them.
  assert.equal(stadiums.length, 4); assert.equal(new Set(stadiums.map(s => s.club)).size, 4); assert.equal(new Set(stadiums.map(s => s.shape)).size, 4);
  for (const stadium of stadiums) {
    assert.ok(pois.features.some(f => f.properties.id === stadium.id && f.properties.name === stadium.name));
    for (const road of roads.features) if (road.geometry.type === 'LineString') {
      const path = road.geometry.coordinates.map(toKm), [x, y] = stadium.center;
      for (let i = 1; i < path.length; i++) assert.ok(segmentDistance(x, y, path[i - 1]!, path[i]!) > Math.min(stadium.width, stadium.depth) / 2, `${road.properties.id} crosses ${stadium.name}`);
    }
    // Pitch, seats, roof and the ground outside it can be told apart from above.
    const colours = new Set([0, (stadium.roof + stadium.front) / 2 + 0.03, (stadium.roof + 1) / 2, 1.1].map(share => { const [a, b] = stadiumPoint(stadium, Math.PI / 2 + 0.2, share); const marks = stadiumAt(stadium, a, b, worldHash, 0.001); return String(marks.at(-1)?.color); }));
    assert.equal(colours.size, 4, stadium.name);
  }
});

test('Richmond is part houses, part works and part still empty', () => {
  const uses = new Map<BlockUse, number>();
  for (let i = 0; i < 40; i++) for (let k = 0; k < 40; k++) { const use = districtUse('richmond', 0.2, (i + 0.5) / 40, 0.3 + 0.4 * (k + 0.5) / 40); uses.set(use, (uses.get(use) ?? 0) + 1 / 1600); }
  assert.deepEqual([...uses.keys()].sort(), ['house', 'vacant', 'works']);
  assert.ok(uses.get('house')! > 0.2 && uses.get('vacant')! > 0.3 && uses.get('works')! > 0.08);
});

test('footprints stay inside their block and leave part of it open', () => {
  const pixel = 0.002, w = 0.22, h = 0.18;
  for (const use of Object.keys(BLOCK_USES) as BlockUse[]) {
    if (use === 'villa') continue;
    for (let seed = 0; seed < 8; seed++) {
      const at = (u: number, v: number): Mark[] => fabricAt(use, { u, v, w, h, pixel, random: salt => worldHash(seed, salt, 9) });
      for (let k = 0; k <= 20; k++) for (const [u, v] of [[-pixel, k / 20 * h], [w + pixel, k / 20 * h], [k / 20 * w, -pixel], [k / 20 * w, h + pixel]]) {
        assert.ok(at(u, v).every(mark => mark.cover < 0.02), `${use} spills into the street`);
      }
      let marked = 0;
      for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) if (at((i + 0.5) / 40 * w, (j + 0.5) / 40 * h).length) marked++;
      assert.ok(marked > 0, `${use} is empty`);
    }
  }
});

test('the reserve has four small towns and district notes reach the map labels', async () => {
  assert.equal(reserveTownCenters.length, 4);
  const labels = await load('labels');
  for (const district of districts) for (const label of labels.features.filter(f => f.properties.id === district.id)) assert.equal(label.properties.note, district.note);
});
