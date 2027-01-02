import { addProtocol, removeProtocol, type ImageSource, type Map as MapLibreMap, type RasterTileSource } from 'maplibre-gl';
import type { Dataset, MapDatasets } from './dataset-loader';
import { ByteLRU } from './paint-cache';
import { BLANK_IMAGE, paintingData, type PaintRequest, type PaintResponse } from './paint-messages';
import { groundTile, type GroundTiles } from './ground-tiles';
import { PAINT, paintPixelRatio, paintWorkerCount } from './terrain-painter';
/** The ground painted in advance. Set by `scripts/map-data-plugin.ts` in a production build; elsewhere all of it is painted on the spot. */
declare const __GROUND_TILES__: GroundTiles | undefined;
export const preparedGround = typeof __GROUND_TILES__ === 'undefined' ? undefined : __GROUND_TILES__;
const clients = new Map<string, PaintProtocol>();
let sequence = 0;
// One transparent pixel, as a PNG.
const blank = (): ArrayBuffer => Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQMIn7DwACnAGir+SnEAAAAABJRU5ErkJggg=='), c => c.charCodeAt(0)).buffer;
interface Pending { resolve: (value: { data: ArrayBuffer | ImageBitmap }) => void; reject: (error: Error) => void; cleanup: () => void; worker: number; }
export class PaintProtocol {
  /** Painters are only called in where there is no finished picture of the ground. */
  private workers: Worker[] = [];
  private load: number[] = [];
  private starting?: Promise<void>;
  private disposed = false;
  private readonly pending = new Map<number, Pending>();
  /** Finished tiles, compressed. Shared by all workers, so a tile is never painted twice or kept twice. */
  private readonly cache = new ByteLRU(PAINT.cacheBytes);
  private readonly name = String(++sequence);
  private id = 0;
  private revision = 0;
  /** The tile address the map is using. */
  private shown = '';
  private map?: MapLibreMap;
  private first?: ArrayBuffer;
  constructor(private data: MapDatasets, private readonly onError: (message: string) => void, private readonly siteBase = '/', private readonly ground = preparedGround) {
    if (!clients.size) addProtocol('paint', (params, controller) => {
      if (params.url === BLANK_IMAGE) return Promise.resolve({ data: blank() });
      const url = new URL(params.url), owner = clients.get(url.hostname);
      if (!owner) return Promise.reject(new Error('Paint source was removed.'));
      return owner.request(url, controller.signal);
    });
    clients.set(this.name, this);
    this.update(data);
  }
  private start(): Promise<void> {
    return this.starting ??= this.withRelief().then(() => {
      if (this.disposed) return;
      this.workers = Array.from({ length: paintWorkerCount(globalThis.navigator?.hardwareConcurrency) }, () => new Worker(new URL('./paint-worker.ts', import.meta.url), { type: 'module' }));
      this.load = this.workers.map(() => 0);
      this.workers.forEach((worker) => this.listen(worker));
      this.teach();
    });
  }
  /** The relief of the world is only needed for painting, so with the ground painted in advance it stays on the server until then. */
  private async withRelief(): Promise<void> {
    if (!this.ground) return;
    this.relief = await (await fetch(this.siteBase + this.ground.relief)).json() as Dataset['features'][number];
  }
  private relief?: Dataset['features'][number];
  private teach(): void {
    const { terrain } = this.data, world = paintingData(this.relief ? { ...this.data, terrain: { ...terrain, features: [...terrain.features, this.relief] } } : this.data);
    this.workers.forEach((worker, index) => worker.postMessage({ kind: 'world', revision: this.revision, data: world, first: index === 0 && !this.ground } satisfies PaintRequest));
  }
  private listen(worker: Worker): void {
    worker.onmessage = ({ data: message }: MessageEvent<PaintResponse>) => {
      if (message.kind === 'first') {
        if (message.revision === this.revision) { this.first = message.data; this.installFirst(); }
      } else if (message.kind === 'kept') {
        // Also when the tile itself was no longer wanted: the view may come back.
        if (message.revision === this.revision) this.cache.set(message.key, message.data);
      } else if (message.kind === 'error') {
        const pending = message.id === undefined ? undefined : this.settle(message.id);
        if (pending) pending.reject(new Error(message.error));
        else if (message.id === undefined) this.onError(message.error);
      } else {
        const pending = this.settle(message.id);
        if (pending) pending.resolve({ data: message.image }); else message.image.close();
      }
    };
    worker.onerror = event => {
      const error = new Error(event.message || 'Terrain worker failed.');
      for (const id of [...this.pending.keys()]) this.settle(id)?.reject(error);
      this.onError(error.message);
    };
  }
  private settle(id: number): Pending | undefined {
    const pending = this.pending.get(id);
    if (pending) { pending.cleanup(); this.pending.delete(id); this.load[pending.worker]--; }
    return pending;
  }
  tiles(buildings = true): string[] {
    // The pictures painted in advance are for dense screens; what is painted between them has to match.
    const pixelRatio = this.ground ? 2 : paintPixelRatio(this.map?.getPixelRatio() ?? globalThis.devicePixelRatio ?? 1);
    const url = `paint://${this.name}/{z}/{x}/{y}?revision=${this.revision}&buildings=${buildings ? 1 : 0}&pixelRatio=${pixelRatio}`;
    if (!this.map) this.shown = url;
    return [url];
  }
  attach(map: MapLibreMap): void { this.map = map; this.installFirst(); }
  private installFirst(): void {
    const source = this.map?.getSource('paint-first') as ImageSource | undefined;
    if (!source || !this.first && !this.ground) return;
    source.updateImage({ url: `paint://${this.name}/first?revision=${this.revision}` });
  }
  update(data: MapDatasets): void {
    this.revision++;
    this.first = undefined;
    this.cache.clear();
    this.data = data;
    if (this.workers.length) this.teach();
    else if (!this.ground) void this.start();
  }
  /** The ground is the same at every zoom and pitch, so tiles are only requested again when the data, the buildings switch or the screen density changes. */
  renderState(buildings: boolean): void {
    const source = this.map?.getSource('painted-terrain') as RasterTileSource | undefined;
    if (!source) return;
    const tiles = this.tiles(buildings);
    if (tiles[0] === this.shown) return;
    this.shown = tiles[0];
    source.setTiles(tiles);
  }
  private send(worker: number, message: PaintRequest): void { this.workers[worker].postMessage(message); }
  private async finished(address: string, signal: AbortSignal): Promise<{ data: ArrayBuffer }> {
    const answer = await fetch(this.siteBase + address, { signal });
    if (!answer.ok) throw new Error(`Ground picture ${address}: ${answer.status}`);
    return { data: await answer.arrayBuffer() };
  }
  private request(url: URL, signal: AbortSignal): Promise<{ data: ArrayBuffer | ImageBitmap }> {
    if (this.ground && url.pathname === '/first') return this.finished(this.ground.first, signal);
    if (this.ground && url.searchParams.get('buildings') === '1') {
      const [z, x, y] = url.pathname.slice(1).split('/').map(Number), found = groundTile(this.ground, z, x, y);
      // With this answer the map shows the next coarser picture instead.
      if (found === 'coarser') return Promise.reject(Object.assign(new Error('Nothing finer here.'), { status: 404 }));
      if (found) return this.finished(found.url, signal).catch((error: unknown) => { if (signal.aborted) throw error; return this.paint(url, signal); });
    }
    return this.paint(url, signal);
  }
  private async paint(url: URL, signal: AbortSignal): Promise<{ data: ArrayBuffer | ImageBitmap }> {
    if (!this.workers.length && !signal.aborted) await this.start();

    const [z, x, y] = url.pathname.slice(1).split('/').map(Number);
    const revision = Number(url.searchParams.get('revision'));
    if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    if (url.pathname === '/first') return Promise.resolve({ data: this.first?.slice(0) ?? blank() });
    if (revision !== this.revision) return Promise.reject(new DOMException('Obsolete terrain data', 'AbortError'));
    const key = url.pathname + url.search, painted = this.cache.get(key);
    if (painted) return Promise.resolve({ data: painted.slice(0) });
    return new Promise((resolve, reject) => {
      const id = ++this.id, worker = this.load.indexOf(Math.min(...this.load));
      const abort = (): void => { if (this.settle(id)) this.send(worker, { kind: 'cancel', id }); reject(new DOMException('Aborted', 'AbortError')); };
      signal.addEventListener('abort', abort, { once: true });
      this.pending.set(id, { resolve, reject, cleanup: () => signal.removeEventListener('abort', abort), worker });
      this.load[worker]++;
      this.send(worker, { kind: 'tile', id, revision, key, z, x, y, buildings: url.searchParams.get('buildings') === '1', pixelRatio: Number(url.searchParams.get('pixelRatio') ?? 1) });
    });
  }
  dispose(): void {
    this.disposed = true;
    for (const worker of this.workers) worker.terminate();
    for (const id of [...this.pending.keys()]) this.settle(id)?.reject(new DOMException('Removed', 'AbortError'));
    clients.delete(this.name);
    if (!clients.size) removeProtocol('paint');
  }
}
