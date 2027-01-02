import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import type { Geometry, Position } from 'geojson';
import { buildSync } from 'esbuild';
import { datasetNames, type DatasetName, type MapDatasets } from '../src/dataset-loader';
import { FIRST_VIEW, paintingData } from '../src/painting-data';
import { GROUND_ZOOM, PLAIN_ZOOM, plainColumn } from '../src/ground-pack';
import { paintPixels, tileView, type Pixels } from '../src/terrain-painter';
import { WorldModel, toKm, toLngLat } from '../src/world-model';
import * as hollywood from '../data/hollywood-sites';
import * as stadiumSites from '../data/stadiums';
import * as stationSites from '../data/stations-main';

/**
 * Paints the ground tiles into `ground/`, so that the browser does not have to: npm run build:ground
 *
 * Painting everything takes the better part of an hour. Each tile is therefore kept together with a fingerprint of all it was painted from: the painter's
 * own code, and the map data near enough to have a say in it. Only tiles whose fingerprint has changed are painted again.
 * `-- --check` paints nothing: it tells whether all tiles are up to date, and paints a few afresh to see that they come out the same.
 * `-- --same` is for a change to the code that should leave every picture as it is: it paints sixty of the tiles concerned afresh, and if none has changed takes the rest as they are.
 */
const DIRECTORY = resolve('ground'), INDEX = resolve(DIRECTORY, 'index.json'), RATIO = 2;
type Id = `${number}/${number}/${number}` | 'first';
/** Fingerprint of what it was painted from, and of the picture itself. */
type Index = Record<string, [string, string]>;
const data = Object.fromEntries(datasetNames.map((name) => [name, JSON.parse(readFileSync(`public/data/${name}.geojson`, 'utf8'))])) as unknown as MapDatasets;
const world = new WorldModel(paintingData(data));
const file = (id: string): string => resolve(DIRECTORY, `${id}.webp`);
const readIndex = (): Index => existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) as Index : {};
/** What a tile shows. On the far side of the globe lies the ground as it looks without its buildings; see `src/ground-pack.ts`. */
const view = (id: string) => {
  if (id === 'first') return { ...FIRST_VIEW, buildings: true };
  const [z, x, y] = id.split('/').map(Number), half = 2 ** (z! - 1), plain = x! >= half;
  return { ...tileView(z!, plain ? x! - half : x!, y!, RATIO), buildings: !plain };
};

// ------------------------------------------------------------------------------------------------------------ which tiles
const URBAN = new Set(['manhattan', 'central', 'st-germain', 'the-market', 'harlem', 'uptown', 'brooklyn', 'richmond', 'beverly', 'fleet-port', 'hollywood']);
/** Ground on which buildings are painted. */
const BUILT = new Set(['lowdensity', 'lowrise', 'midrise', 'highrise', 'town', 'airport']);
/** Stretches beyond the city where the ways across the borders run and arrive: west, south, east and north in km, and the zoom down to which they are painted. */
const APPROACHES: readonly (readonly [number, number, number, number, number])[] = [[36, -13, 96, 7, 12], [95, -27, 118, -1, 13], [0, 48, 14, 62, 13]];
function wanted(): Id[] {
  const ids: Id[] = ['first'], homes = new Set<unknown>([...data.districts.features.map((f) => f.properties.id), 'hollywood']);
  const column = (x: number, z: number): number => Math.floor((toLngLat([x, 0])[0] + 180) / 360 * 2 ** z);
  const row = (y: number, z: number): number => Math.floor((1 - Math.asinh(Math.tan(toLngLat([0, y])[1] * Math.PI / 180)) / Math.PI) / 2 * 2 ** z);
  for (let z: number = GROUND_ZOOM.min; z <= GROUND_ZOOM.max; z++) {
    const [west, south, east, north] = z <= GROUND_ZOOM.world ? [FIRST_VIEW.west, FIRST_VIEW.south, FIRST_VIEW.east, FIRST_VIEW.north] : [-45, -25, 62, 60];
    for (let x = column(west, z); x <= column(east, z); x++) for (let y = row(north, z); y <= row(south, z); y++) {
      const tile = tileView(z, x, y), steps = z < 9 ? 40 : 16, seen = new Set<string>();
      for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) seen.add(world.districtAt(tile.west + (tile.east - tile.west) * i / steps, tile.south + (tile.north - tile.south) * j / steps));
      // Close to the coast the sea has its shallows; further out a coarser picture will do.
      const shallows = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].some(([u, v]) => world.coastDistance(tile.west + (tile.east - tile.west) * u!, tile.south + (tile.north - tile.south) * v!) < 3);
      const land = [...seen].some((place) => place !== 'sea'), home = [...seen].some((place) => homes.has(place)), strait = tile.west > -14 && tile.east < 2 && tile.south > -6 && tile.north < 30;
      if (z < 8 || (z <= GROUND_ZOOM.world ? land || shallows : z <= 14 ? home || (strait && z < 14) : [...seen].some((place) => URBAN.has(place)))) {
        ids.push(`${z}/${x}/${y}`);
        if (z < PLAIN_ZOOM) continue;
        let built = false;
        for (let i = 0; i <= steps && !built; i++) for (let j = 0; j <= steps && !built; j++) built = BUILT.has(world.sample(tile.west + (tile.east - tile.west) * i / steps, tile.south + (tile.north - tile.south) * j / steps).surface);
        if (built) ids.push(`${z}/${plainColumn(z, x)}/${y}`);
      }
    }
    for (const [west, south, east, north, closest] of APPROACHES) if (z > GROUND_ZOOM.world && z <= closest) for (let x = column(west, z); x <= column(east, z); x++) for (let y = row(north, z); y <= row(south, z); y++) ids.push(`${z}/${x}/${y}`);
  }
  return [...new Set(ids)];
}

// ------------------------------------------------------------------------------------------------------------ fingerprints
/** How far, in km, something on the map reaches into the ground round it; see `src/world-model.ts`. */
const REACH: Partial<Record<DatasetName, number>> = { blocks: 2, parks: 2, surface: 5, pois: 6.5, metro_stations: 6.5, terrain: 6 };
const number32 = (text: string): number => createHash('sha1').update(text).digest().readUInt32LE(0);
function fingerprints(ids: readonly Id[]): Map<Id, string> {
  const here = import.meta.dirname, sites = [hollywood, stadiumSites, stationSites] as unknown as Record<string, unknown>[];
  const { outputFiles } = buildSync({ stdin: { contents: `export { paintPixels, tileView } from '../src/terrain-painter'; export { WorldModel } from '../src/world-model'; export { paintingData } from '../src/painting-data'`, resolveDir: here, loader: 'ts' }, bundle: true, minify: true, write: false, format: 'esm', external: ['../data/hollywood-sites', '../data/stadiums', '../data/stations-main'] });
  const rules = JSON.stringify([RATIO, QUALITY, FIRST_VIEW, ...sites.flatMap((site) => Object.values(site).filter((value) => typeof value === 'function').map(String))]);
  const code = createHash('sha256').update(outputFiles[0]!.text).update(rules).digest('hex');
  const plain = (value: unknown): string => JSON.stringify(value, (key, item: unknown) => ['name', 'note', 'en', 'priority', 'heights'].includes(key) ? undefined : item);
  // Every stretch of every outline, with a number that stands for it.
  const pieces: { reach: number; west: Float64Array; east: Float64Array; south: Float64Array; north: Float64Array; mark: Uint32Array }[] = [];
  const painting = paintingData(data);
  for (const name of datasetNames) {
    const boxes: [number, number, number, number, number][] = [];
    for (const { geometry, properties } of painting[name].features) {
      if (properties.kind === 'world-relief') continue;
      const meaning = number32(name + plain(name === 'pois' ? { category: properties.category, id: properties.id } : name === 'metro_stations' ? {} : properties));
      const line = (points: Position[]): void => points.forEach((b, i) => {
        const a = points[i ? i - 1 : 0]!, p = toKm(a), q = toKm(b);
        boxes.push([Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), number32(`${meaning} ${a} ${b}`)]);
      });
      const walk = (shape: Geometry): void => {
        if (shape.type === 'Point') line([shape.coordinates]); else if (shape.type === 'LineString') line(shape.coordinates);
        else if (shape.type === 'Polygon' || shape.type === 'MultiLineString') shape.coordinates.forEach(line); else if (shape.type === 'MultiPolygon') shape.coordinates.flat().forEach(line);
      };
      walk(geometry);
    }
    if (boxes.length) pieces.push({ reach: REACH[name] ?? 13, west: Float64Array.from(boxes, (b) => b[0]), east: Float64Array.from(boxes, (b) => b[1]), south: Float64Array.from(boxes, (b) => b[2]), north: Float64Array.from(boxes, (b) => b[3]), mark: Uint32Array.from(boxes, (b) => b[4]) });
  }
  const stadiums = stadiumSites.stadiums, station = stationSites.monacoStation;
  return new Map(ids.map((id) => {
    const tile = view(id), hash = createHash('sha256').update(code).update(id);
    for (const { reach, west, east, south, north, mark } of pieces) {
      // The order of the pieces has no meaning, so their numbers are only added up, in two ways.
      let sum = 0, mixed = 0;
      for (let i = 0; i < mark.length; i++) if (east[i]! > tile.west - reach && west[i]! < tile.east + reach && north[i]! > tile.south - reach && south[i]! < tile.north + reach) { sum = sum + mark[i]! >>> 0; mixed = mixed + Math.imul(mark[i]! ^ mark[i]! >>> 15, 0x9e3779b1) >>> 0; }
      hash.update(`${sum} ${mixed};`);
    }
    const near = ([x, y]: readonly number[], size: number): boolean => x! > tile.west - size && x! < tile.east + size && y! > tile.south - size && y! < tile.north + size;
    for (const stadium of stadiums) if (near(stadium.center, stadium.width + stadium.depth)) hash.update(plain(stadium));
    if (near(station.center, 1)) hash.update(plain(station));
    if (tile.west < 8 && tile.east > -50 && tile.north > -15 && tile.south < 40) hash.update(plain(hollywood));
    // What kind of country the tile lies in, and its relief.
    const step = Math.max(0.5, (tile.east - tile.west) / 64);
    for (let x = tile.west - 2; x <= tile.east + 2; x += step) for (let y = tile.south - 2; y <= tile.north + 2; y += step) hash.update(`${Math.round(world.worldHeightAt(x, y) * 4)},`);
    for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 1]]) hash.update(world.districtAt(tile.west + (tile.east - tile.west) * u!, tile.south + (tile.north - tile.south) * v!));
    return [id, hash.digest('hex').slice(0, 12)];
  }));
}

// ------------------------------------------------------------------------------------------------------------ painting
const QUALITY = 72;
async function picture(id: string): Promise<Buffer> {
  const { default: sharp } = await import('sharp');
  const pixels: Pixels = paintPixels(world, view(id), id === 'first' ? undefined : 4 * RATIO);
  return sharp(Buffer.from(pixels.data.buffer), { raw: { width: pixels.width, height: pixels.height, channels: 4 } }).removeAlpha().webp({ quality: QUALITY, effort: 6, smartSubsample: true }).toBuffer();
}
const mark = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('base64url').replaceAll('-', 'a').replaceAll('_', 'b').slice(0, 5);

if (process.argv.includes('--painter')) {
  // One of several processes that share the work: gets a tile's name, answers when it is painted.
  process.on('message', (id: string) => { void picture(id).then((bytes) => { mkdirSync(dirname(file(id)), { recursive: true }); writeFileSync(file(id), bytes); process.send!([id, mark(bytes), bytes.length]); }); });
  process.send!('ready');
} else {
  const ids = wanted(), keys = fingerprints(ids), index = readIndex(), stale = ids.filter((id) => index[id]?.[0] !== keys.get(id) || !existsSync(file(id)));
  const save = (): void => { mkdirSync(DIRECTORY, { recursive: true }); writeFileSync(INDEX, `{\n${Object.keys(index).sort().map((id) => `${JSON.stringify(id)}:${JSON.stringify(index[id])}`).join(',\n')}\n}\n`); };
  if (process.argv.includes('--check')) {
    if (stale.length) { console.error(`${stale.length} of ${ids.length} ground tiles are out of date. Run: npm run build:ground`); process.exit(1); }
    const sample = ids.filter((_, i) => i % Math.ceil(ids.length / 12) === 5);
    for (const id of sample) if (mark(await picture(id)) !== index[id]![1]) { console.error(`Ground tile ${id} no longer comes out the same, although its fingerprint has not changed.`); process.exit(1); }
    console.log(`All ${ids.length} ground tiles are up to date; ${sample.length} were painted again and came out the same.`);
  } else if (process.argv.includes('--same')) {
    const known = stale.filter((id) => index[id] && existsSync(file(id))), sample = known.filter((_, i) => i % Math.ceil(known.length / 60) === 0);
    for (const id of sample) if (mark(await picture(id)) !== index[id]![1]) { console.error(`Ground tile ${id} has changed. Run: npm run build:ground`); process.exit(1); }
    for (const id of known) index[id] = [keys.get(id)!, index[id]![1]];
    save();
    console.log(`${sample.length} of ${known.length} ground tiles were painted again and came out the same; the others are taken as they are. ${stale.length - known.length} are still to paint.`);
  } else {
    const keep = new Set<string>(ids);
    for (const id of Object.keys(index)) if (!keep.has(id)) { rmSync(file(id), { force: true }); delete index[id]; }
    console.log(`${stale.length} of ${ids.length} ground tiles to paint.`);
    const todo = [...stale].reverse(), started = Date.now();
    let done = 0;
    await Promise.all(Array.from({ length: Math.min(todo.length, availableParallelism()) }, () => new Promise<void>((finish, fail) => {
      const painter = spawn(process.execPath, ['--import', 'tsx', import.meta.filename, '--painter'], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
      const next = (): void => { const id = todo.pop(); if (id) painter.send(id); else { painter.kill(); finish(); } };
      painter.on('message', (message: 'ready' | [Id, string, number]) => {
        if (message !== 'ready') { index[message[0]] = [keys.get(message[0])!, message[1]]; if (++done % 25 === 0) { save(); console.log(`${done}/${stale.length}, ${Math.round((Date.now() - started) / 1000)} s`); } }
        next();
      });
      painter.on('exit', (status) => { if (status) fail(new Error(`A painter stopped with status ${status}.`)); });
    })));
    save();
    const bytes = ids.reduce((sum, id) => sum + readFileSync(file(id)).length, 0);
    console.log(`Ground ready: ${ids.length} tiles, ${(bytes / 1e6).toFixed(1)} MB, in ${Math.round((Date.now() - started) / 1000)} s; ${readdirSync(DIRECTORY).length - 1} zooms.`);
  }
}
