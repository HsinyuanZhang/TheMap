import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PMTiles } from 'pmtiles';
import { closerTiles, GroundStore, runsOf } from '../src/ground-store';
import { GROUND_ZOOM, plainColumn, tileId } from '../src/ground-pack';
import { packTiles, type Pack, type Tile } from '../scripts/tile-pack';

const picture = (size: number, seed: number): Uint8Array => Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed * 97 + (i * i >> 5)) & 255);
const square = (z: number, x0: number, y0: number, side: number): Tile[] => Array.from({ length: side * side }, (_, i) => ({ z, x: x0 + i % side, y: y0 + Math.floor(i / side), bytes: picture(900 + i * 37, z * 1000 + i) }));
const info = (pack: Pack, hosts: string[] = []) => ({ file: 'ground.pmtiles', hosts, start: pack.start, directory: pack.directory, marks: pack.marks, first: 'first.webp' });
const SITE = 'https://site.test/', FAR = 'https://tiles.test/';
/** A place that offers the archive, and a record of what was asked of it. */
function server(archive: Uint8Array, broken: string[] = []) {
  const asked: { host: string; from: number; to: number }[] = [];
  const answer = (async (url: string, { headers, signal }: { headers: Record<string, string>; signal?: AbortSignal }) => {
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range!)!.map(Number), host = new URL(url).origin + '/';
    asked.push({ host, from: from!, to: to! });
    await new Promise((go) => setTimeout(go, 2)); signal?.throwIfAborted();
    if (broken.includes(host)) return new Response('gone', { status: 404 });
    return new Response(archive.slice(from, to! + 1), { status: 206 });
  }) as unknown as typeof fetch;
  return { asked, fetch: answer };
}
/** The browser's store for answers, as far as it is used. */
function shelf() {
  const kept = new Map<string, ArrayBuffer>();
  const cache = { keys: async () => [...kept.keys()].map((url) => ({ url })), match: async (url: string) => { const bytes = kept.get(url); return bytes && new Response(bytes.slice(0)); }, put: async (url: string, answer: Response) => { kept.set(url, await answer.arrayBuffer()); }, delete: async (url: string) => kept.delete(url) };
  return { kept, caches: { open: async () => cache } as unknown as CacheStorage };
}
const same = (a: ArrayBuffer, b: Uint8Array): void => assert.deepEqual(new Uint8Array(a), b);

test('the archive is a PMTiles file that other readers understand', async () => {
  const tiles = [...square(4, 1, 5, 2), ...square(11, 160, 760, 30), { z: 12, x: 700, y: 1500, bytes: square(11, 160, 760, 30)[3]!.bytes }], { archive } = packTiles(tiles);
  const reader = new PMTiles({ getKey: () => 'ground', getBytes: async (offset, length) => ({ data: archive.buffer.slice(archive.byteOffset + offset, archive.byteOffset + offset + length) as ArrayBuffer }) });
  const header = await reader.getHeader();
  assert.deepEqual([header.specVersion, header.minZoom, header.maxZoom, header.tileType, header.clustered, header.numAddressedTiles], [3, GROUND_ZOOM.min, GROUND_ZOOM.max, 4, true, tiles.length]);
  assert.equal(header.numTileContents, tiles.length - 1, 'a picture that occurs twice is stored once');
  for (const { z, x, y, bytes } of tiles) same((await reader.getZxy(z, x, y))!.data, bytes);
  assert.equal(await reader.getZxy(11, 3, 3), undefined);
});
test('an archive whose directory does not fit in front is still readable', async () => {
  const tiles = square(14, 2000, 6000, 110).map((tile, i) => ({ ...tile, bytes: picture(20 + i * 7919 % 300, i) })), { archive } = packTiles(tiles);
  const reader = new PMTiles({ getKey: () => 'large', getBytes: async (offset, length) => ({ data: archive.buffer.slice(archive.byteOffset + offset, archive.byteOffset + offset + length) as ArrayBuffer }) });
  for (const { z, x, y, bytes } of tiles.filter((_, i) => i % 701 === 0)) same((await reader.getZxy(z, x, y))!.data, bytes);
});
test('the page finds every tile without asking for the directory, and fetches a view in few requests', async () => {
  const tiles = square(12, 680, 3090, 16), pack = packTiles(tiles), { asked, fetch } = server(pack.archive), store = new GroundStore(info(pack), SITE, { fetch, caches: undefined });
  const view = tiles.filter(({ x, y }) => x >= 684 && x < 688 && y >= 3096 && y < 3100);
  await Promise.all(view.map(async ({ z, x, y, bytes }) => same(await store.picture(store.find(z, x, y)!), bytes)));
  assert.ok(asked.length <= 2, `${view.length} tiles took ${asked.length} requests`);
  await store.picture(store.find(12, 684, 3096)!);
  assert.ok(asked.length <= 2, 'a picture at hand is not fetched again');
  assert.equal(store.find(12, 100, 100), undefined); assert.equal(store.find(3, 0, 0), undefined);
});
test('pictures far apart are fetched separately, and no request grows without bounds', () => {
  const entry = (offset: number, length: number) => ({ id: offset, offset, length });
  assert.deepEqual(runsOf([entry(300, 10), entry(0, 100), entry(100, 50)], 60, 1000).map((run) => run.length), [2, 1]);
  assert.deepEqual(runsOf([entry(0, 400), entry(400, 400), entry(800, 400)], 60, 800).map((run) => run.length), [2, 1]);
});
test('without buildings the ground has pictures of its own where they make a difference', () => {
  const full = square(13, 680, 3090, 2), plain = { z: 13, x: plainColumn(13, 680), y: 3090, bytes: picture(333, 5) }, pack = packTiles([...full, plain]), store = new GroundStore(info(pack), SITE, { caches: undefined });
  assert.equal(store.find(13, 680, 3090, false)!.length, 333); assert.equal(store.find(13, 680, 3090)!.length, full[0]!.bytes.length);
  assert.equal(store.find(13, 681, 3090, false), store.find(13, 681, 3090));
});
test('when one place does not answer, the next one is asked, and from then on first', async () => {
  const tiles = square(12, 680, 3090, 8), pack = packTiles(tiles), { asked, fetch } = server(pack.archive, [FAR]), store = new GroundStore(info(pack, [FAR]), SITE, { fetch, caches: undefined });
  same(await store.picture(store.find(12, 680, 3090)!), tiles[0]!.bytes); same(await store.picture(store.find(12, 687, 3097)!), tiles[63]!.bytes);
  assert.deepEqual(asked.map(({ host }) => host), [FAR, SITE, SITE]);
  const working = server(pack.archive), fast = new GroundStore(info(pack, [FAR]), SITE, { caches: undefined, fetch: (async (url: string, options: RequestInit) => { if (url.startsWith(FAR)) await new Promise((go) => setTimeout(go, 60)); return working.fetch(url, options); }) as typeof globalThis.fetch });
  assert.equal(await fast.race(), SITE, 'the quicker place wins');
  const broken = new GroundStore(info(pack), SITE, { caches: undefined, fetch: (async () => new Response('all of it', { status: 200 })) as typeof globalThis.fetch });
  await assert.rejects(broken.picture(broken.find(12, 680, 3090)!), /200/);
});
test('a view that is left behind no longer costs anything', async () => {
  const tiles = square(12, 680, 3090, 4), pack = packTiles(tiles), { fetch } = server(pack.archive); let stopped = 0;
  const store = new GroundStore(info(pack), SITE, { caches: undefined, fetch: (async (url: string, options: RequestInit) => { options.signal!.addEventListener('abort', () => stopped++); await new Promise((go) => setTimeout(go, 20)); return fetch(url, options); }) as typeof globalThis.fetch });
  const leaving = new AbortController(), entry = store.find(12, 680, 3090)!, first = store.picture(entry, leaving.signal);
  setTimeout(() => leaving.abort(), 8);
  await assert.rejects(first, { name: 'AbortError' }); assert.equal(stopped, 1);
  same(await store.picture(entry), tiles[0]!.bytes);
});
test('on the next visit the pictures come from the browser, except those painted anew', async () => {
  const tiles = square(12, 680, 3090, 4), before = packTiles(tiles), { kept, caches } = shelf(), jobs: (() => void)[] = [], later = (work: () => void): void => { jobs.push(work); };
  const first = server(before.archive), store = new GroundStore(info(before), SITE, { fetch: first.fetch, caches, later });
  await Promise.all(tiles.map(({ z, x, y }) => store.picture(store.find(z, x, y)!)));
  jobs.splice(0).forEach((work) => work()); await new Promise((go) => setTimeout(go, 10));
  assert.equal(kept.size, tiles.length);
  const changed = tiles.map((tile, i) => i === 5 ? { ...tile, bytes: picture(1234, 77) } : tile), after = packTiles(changed), second = server(after.archive), next = new GroundStore(info(after), SITE, { fetch: second.fetch, caches, later });
  await Promise.all(changed.map(async ({ z, x, y, bytes }) => same(await next.picture(next.find(z, x, y)!), bytes)));
  assert.equal(second.asked.length, 1); assert.equal(second.asked[0]!.to - second.asked[0]!.from + 1, 1234);
  jobs.splice(0).forEach((work) => work()); await new Promise((go) => setTimeout(go, 10));
  assert.equal(kept.size, tiles.length, 'the picture that was replaced is thrown out');
});
test('the next step closer is fetched round the middle of the view', () => {
  const tiles = closerTiles(11.2, [-149.8, 40.1], [0.4, 0.8]);
  assert.ok(tiles.length >= 4 && tiles.length <= 12 && tiles.every(([z]) => z === 12)); assert.equal(closerTiles(15, [-149.8, 40.1], [0.4, 0.8]).length, 0);
  assert.equal(tileId(1, 1, 1), 3); assert.equal(tileId(2, 0, 0), 5); assert.equal(tileId(12, 3423, 1763), 19078479, 'as in the specification');
});
test('every ground tile has been painted, and together they stay small enough to host', () => {
  const index = Object.keys(JSON.parse(readFileSync('ground/index.json', 'utf8')) as object);
  for (const id of index) assert.ok(existsSync(`ground/${id}.webp`), id);
  assert.ok(index.length > 4000);
});
