import { addProtocol, removeProtocol } from 'maplibre-gl';
import { ByteLRU } from './byte-cache';
import { GROUND_ZOOM, PLAIN_ZOOM, plainColumn, readDirectory, tileId, type Entry, type PackInfo } from './ground-pack';

/** Set by `scripts/map-data-plugin.ts`. Only tests run without it. */
declare const __GROUND_PACK__: PackInfo | undefined;
export const groundPack = typeof __GROUND_PACK__ === 'undefined' ? undefined : __GROUND_PACK__;

/** Pictures less than this far apart in the archive are fetched together, and never more than this much in one go, so that several answers can arrive side by side. */
const GAP = 24 * 1024, RUN = 640 * 1024;
/** How much is kept at hand, compressed; about a thousand pictures. */
const MEMORY = 20 * 1024 * 1024;
const SHELF = 'ground-pictures';
export const groundTiles = (buildings = true): string[] => [`ground://${buildings ? 'full' : 'plain'}/{z}/{x}/{y}`];
/** The pictures are painted for dense screens. On others one is stretched over more of the screen, which gives the same sharpness for half the data. */
export const groundTileSize = (deviceRatio: number): number => deviceRatio < 1.5 ? 724 : 512;

/** Neighbours in the archive, joined into as few requests as makes sense. */
export function runsOf(entries: readonly Entry[], gap = GAP, most = RUN): Entry[][] {
  const runs: Entry[][] = [];
  for (const entry of [...entries].sort((a, b) => a.offset - b.offset)) {
    const run = runs.at(-1), last = run?.at(-1);
    if (run && last && entry.offset - (last.offset + last.length) <= gap && entry.offset + entry.length - run[0]!.offset <= most) run.push(entry); else runs.push([entry]);
  }
  return runs;
}
interface Load { promise: Promise<ArrayBuffer>; resolve: (bytes: ArrayBuffer) => void; reject: (error: unknown) => void; readers: number; idle: boolean; /** Breaks off the request it is part of, once nobody waits for anything in it. */ leave?: () => void; }
export interface StoreOptions { fetch?: typeof fetch; caches?: CacheStorage; /** Runs something once the page has nothing better to do. */ later?: (work: () => void) => void; }

/** Hands out pictures from the archive: from memory, from what the browser has kept since an earlier visit, or over the network. */
export class GroundStore {
  readonly entries: readonly Entry[];
  private readonly ids: readonly number[];
  private readonly marks: Uint8Array;
  private readonly memory = new ByteLRU(MEMORY);
  private readonly loads = new Map<Entry, Load>();
  private waiting: Entry[] = [];
  private hosts: string[];
  private readonly shelf: Promise<{ cache: Cache; known: Set<string> } | undefined>;
  private unsaved = new Map<string, ArrayBuffer>();
  private readonly fetch: typeof fetch;
  private readonly later: (work: () => void) => void;
  private readonly base: string;
  constructor(private readonly pack: PackInfo, base: string, options: StoreOptions = {}) {
    this.base = globalThis.location ? new URL(base, globalThis.location.href).href : base;
    const bytes = (text: string): Uint8Array => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    this.entries = readDirectory(bytes(pack.directory)); this.ids = this.entries.map(({ id }) => id); this.marks = bytes(pack.marks);
    this.hosts = [...pack.hosts, this.base];
    this.fetch = options.fetch ?? ((...request) => fetch(...request));
    this.later = options.later ?? ((work) => { const idle = globalThis.requestIdleCallback; if (idle) idle(work, { timeout: 4000 }); else setTimeout(work, 800); });
    this.shelf = this.openShelf('caches' in options ? options.caches : globalThis.caches).catch(() => undefined);
  }
  private index(id: number): number {
    let low = 0, high = this.ids.length - 1;
    while (low <= high) { const middle = low + high >> 1, found = this.ids[middle]!; if (found === id) return middle; if (found < id) low = middle + 1; else high = middle - 1; }
    return -1;
  }
  /** The picture of a tile, if it has one of its own. Without buildings most tiles look no different and need no second one. */
  find(z: number, x: number, y: number, buildings = true): Entry | undefined {
    if (z < GROUND_ZOOM.min || z > GROUND_ZOOM.max) return undefined;
    const plain = !buildings && z >= PLAIN_ZOOM ? this.index(tileId(z, plainColumn(z, x), y)) : -1;
    return this.entries[plain >= 0 ? plain : this.index(tileId(z, x, y))];
  }
  /** What a picture is kept under between visits: it stays the same for as long as the picture does, whatever else in the archive changes. */
  private key(entry: Entry): string { return `${this.base}ground/${entry.id}-${entry.length}-${this.marks[this.index(entry.id)]}`; }

  async picture(entry: Entry, signal?: AbortSignal): Promise<ArrayBuffer> {
    const kept = this.memory.get(this.key(entry));
    if (kept) return kept.slice(0);
    signal?.throwIfAborted();
    const load = this.want(entry, false);
    load.readers++;
    return new Promise((resolve, reject) => {
      const leave = (): void => { load.readers--; load.leave?.(); reject(signal!.reason); };
      signal?.addEventListener('abort', leave, { once: true });
      load.promise.then((bytes) => resolve(bytes.slice(0)), reject).finally(() => signal?.removeEventListener('abort', leave));
    });
  }
  /** Fetches pictures that will probably be wanted next, after everything that is wanted now. */
  prefetch(entries: readonly Entry[]): void { for (const entry of entries) if (!this.memory.get(this.key(entry))) this.want(entry, true).promise.catch(() => undefined); }
  private want(entry: Entry, idle: boolean): Load {
    let load = this.loads.get(entry);
    if (load) { load.idle &&= idle; return load; }
    let resolve!: Load['resolve'], reject!: Load['reject'];
    const promise = new Promise<ArrayBuffer>((yes, no) => { resolve = yes; reject = no; });
    load = { promise, resolve, reject, readers: 0, idle };
    promise.catch(() => undefined);
    this.loads.set(entry, load);
    // The map asks for all tiles of a view at once: they are gathered first.
    if (this.waiting.push(entry) === 1) setTimeout(() => { const wanted = this.waiting; this.waiting = []; void this.serve(wanted); });
    return load;
  }
  private settle(entry: Entry, bytes: ArrayBuffer, fresh: boolean): void {
    const key = this.key(entry), load = this.loads.get(entry);
    this.memory.set(key, bytes); this.loads.delete(entry); load?.resolve(bytes);
    if (fresh) { if (!this.unsaved.size) this.later(() => void this.save()); this.unsaved.set(key, bytes); }
  }
  private async serve(wanted: readonly Entry[]): Promise<void> {
    const shelf = await this.shelf, missing: Entry[] = [];
    await Promise.all(wanted.map(async (entry) => {
      const key = this.key(entry);
      const found = shelf?.known.has(key) ? await shelf.cache.match(key).then((answer) => answer?.arrayBuffer()).catch(() => undefined) : undefined;
      if (found?.byteLength === entry.length) this.settle(entry, found, false); else missing.push(entry);
    }));
    for (const idle of [false, true]) for (const run of runsOf(missing.filter((entry) => this.loads.get(entry)?.idle === idle))) void this.load(run, idle);
  }
  private async load(run: readonly Entry[], idle: boolean): Promise<void> {
    // Meanwhile the view may have moved on.
    const open = run.filter((entry) => { const load = this.loads.get(entry); if (!load || load.idle || load.readers) return Boolean(load); this.loads.delete(entry); load.reject(new DOMException('No longer wanted', 'AbortError')); return false; });
    if (!open.length) return;
    const gone = new AbortController(); let problem: unknown;
    const mine = new Map(open.map((entry) => [entry, this.loads.get(entry)!]));
    // What is asked for again later starts afresh; it must not end up with an answer that is being given up.
    const giveUp = (reason: unknown): void => { for (const [entry, load] of mine) if (this.loads.get(entry) === load) { this.loads.delete(entry); load.reject(reason); } };
    for (const load of mine.values()) load.leave = () => {
      if ([...mine].some(([entry, other]) => this.loads.get(entry) === other && (other.idle || other.readers))) return;
      gone.abort(new DOMException('No longer wanted', 'AbortError')); giveUp(gone.signal.reason);
    };
    for (const host of [...this.hosts]) {
      try { await this.read(host, open.filter((entry) => this.loads.get(entry) === mine.get(entry)), idle, gone.signal); return; } catch (error) {
        problem = error;
        if (gone.signal.aborted) break;
        // A place that fails once is asked last from now on.
        this.hosts = [...this.hosts.filter((other) => other !== host), host];
      }
    }
    giveUp(problem);
  }
  /** Reads one stretch of the archive and hands out each picture as soon as its last byte is there. */
  private async read(host: string, run: readonly Entry[], idle: boolean, gone: AbortSignal): Promise<void> {
    if (!run.length) return;
    const from = run[0]!.offset, length = run.at(-1)!.offset + run.at(-1)!.length - from, first = this.pack.start + from;
    const patience = new AbortController(), timer = this.hosts.length > 1 ? setTimeout(() => patience.abort(), 5000) : undefined;
    const stop = (): void => patience.abort(gone.reason); gone.addEventListener('abort', stop);
    try {
      // The browser's own cache lets only one request at a time through to a file; pictures are kept by `save` instead.
      const answer = await this.fetch(host + this.pack.file, { headers: { Range: `bytes=${first}-${first + length - 1}` }, cache: 'no-store', signal: patience.signal, ...(idle ? { priority: 'low' as const } : {}) });
      if (answer.status !== 206 || !answer.body) { void answer.body?.cancel(); throw new Error(`Ground archive at ${host}: ${answer.status}`); }
      const bytes = new Uint8Array(length), reader = answer.body.getReader(); let filled = 0, next = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (filled + value.length > length) throw new Error(`Ground archive at ${host}: more than was asked for`);
        bytes.set(value, filled); filled += value.length;
        if (timer) clearTimeout(timer);
        for (; next < run.length && run[next]!.offset + run[next]!.length - from <= filled; next++) { const { offset, length: size } = run[next]!; this.settle(run[next]!, bytes.slice(offset - from, offset - from + size).buffer, true); }
      }
      if (filled < length) throw new Error(`Ground archive at ${host}: broke off`);
    } finally { if (timer) clearTimeout(timer); gone.removeEventListener('abort', stop); }
  }

  // ---------------------------------------------------------------------------------------------------- between visits
  private async openShelf(storage: CacheStorage | undefined): Promise<{ cache: Cache; known: Set<string> } | undefined> {
    if (!storage) return undefined;
    const cache = await storage.open(SHELF), known = new Set((await cache.keys()).map(({ url }) => url));
    // Pictures that have been painted anew since the last visit are thrown out.
    if (known.size) this.later(() => { const current = new Set(this.entries.map((entry) => this.key(entry))); for (const url of known) if (!current.has(url)) { known.delete(url); void cache.delete(url); } });
    return { cache, known };
  }
  private async save(): Promise<void> {
    const shelf = await this.shelf, pictures = this.unsaved;
    this.unsaved = new Map();
    if (!shelf) return;
    try { for (const [key, bytes] of pictures) { await shelf.cache.put(key, new Response(bytes.slice(0), { headers: { 'content-type': 'image/webp' } })); shelf.known.add(key); } } catch { /* No room left: the pictures come over the network next time. */ }
  }
  /** Where several places offer the archive, finds out which of them answers fastest from here, and asks that one first from now on. */
  async race(): Promise<string> {
    const entry = this.entries.find(({ length }) => length > 24 * 1024) ?? this.entries[0]!, first = this.pack.start + entry.offset;
    const timed = await Promise.all(this.hosts.map(async (host) => {
      const began = performance.now();
      try {
        const answer = await this.fetch(host + this.pack.file, { headers: { Range: `bytes=${first}-${first + entry.length - 1}` }, cache: 'no-store', priority: 'low', signal: AbortSignal.timeout(8000) });
        if (answer.status !== 206) { void answer.body?.cancel(); return { host, time: Infinity }; }
        await answer.arrayBuffer(); return { host, time: performance.now() - began };
      } catch { return { host, time: Infinity }; }
    }));
    this.hosts = timed.sort((a, b) => a.time - b.time).map(({ host }) => host);
    return this.hosts[0]!;
  }
  prefer(host: string | null | undefined): void { if (host && this.hosts.includes(host)) this.hosts = [host, ...this.hosts.filter((other) => other !== host)]; }
  get places(): number { return this.hosts.length; }
}

/** Lets the map read `ground://` addresses from the store. */
export function serveGround(store: GroundStore): () => void {
  addProtocol('ground', async ({ url }, { signal }) => {
    const [, kind, z, x, y] = /^ground:\/\/(\w+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url) ?? [], entry = store.find(Number(z), Number(x), Number(y), kind !== 'plain');
    // With this answer the map stretches the next coarser picture over the tile, as over open sea or close up in the country.
    if (!entry) throw Object.assign(new Error('Nothing finer here.'), { status: 404 });
    return { data: await store.picture(entry, signal) };
  });
  return () => removeProtocol('ground');
}
/** The tiles one step closer in the middle of a view, where one is likely to zoom in next. `span` is the size of that middle in tiles of the present zoom. */
export function closerTiles(zoom: number, [lng, lat]: readonly [number, number], [across, down]: readonly [number, number]): [number, number, number][] {
  const z = Math.round(zoom) + 1, n = 2 ** z, x = (lng + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n, tiles: [number, number, number][] = [];
  if (z > GROUND_ZOOM.max) return tiles;
  for (let i = Math.floor(x - across); i <= Math.floor(x + across); i++) for (let j = Math.floor(y - down); j <= Math.floor(y + down); j++) tiles.push([z, i, j]);
  return tiles.sort((a, b) => Math.hypot(a[1] + 0.5 - x, a[2] + 0.5 - y) - Math.hypot(b[1] + 0.5 - x, b[2] + 0.5 - y)).slice(0, 12);
}
