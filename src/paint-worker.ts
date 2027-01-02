import { FIRST_VIEW, type PaintRequest, type PaintResponse } from './paint-messages';
import { PAINT, paintPixels, tileView, type Pixels } from './terrain-painter';
import { WorldModel } from './world-model';

const worker = globalThis as unknown as {
  onmessage: (event: MessageEvent<PaintRequest>) => void;
  postMessage: (message: PaintResponse, transfer?: Transferable[]) => void;
};
let world: WorldModel | undefined, revision = -1;
async function encode(pixels: Pixels, type = 'image/png'): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(pixels.width, pixels.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('OffscreenCanvas 2D is unavailable.');
  context.putImageData(picture(pixels), 0, 0);
  return (await canvas.convertToBlob({ type, quality: 0.92 })).arrayBuffer();
}
const picture = ({ data, width, height }: Pixels): ImageData => new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height);
let queue = Promise.resolve(), waiting = 0;
const cancelled = new Set<number>();
/** Tiles already on the map but not yet compressed for the cache. When there are too many, the oldest are simply painted again if they are ever needed. */
const unkept: { key: string; revision: number; pixels: Pixels }[] = [];
async function keep(): Promise<void> {
  while (!waiting && unkept.length) {
    const { key, revision, pixels } = unkept.shift()!, data = await encode(pixels, 'image/webp');
    worker.postMessage({ kind: 'kept', revision, key, data }, [data]);
  }
}
worker.onmessage = ({ data: message }) => {
  if (message.kind === 'cancel') { cancelled.add(message.id); return; }
  waiting++;
  queue = queue.then(async () => {
    try {
      if (message.kind === 'world') {
        world = new WorldModel(message.data); revision = message.revision; unkept.length = 0;
        if (!message.first) return;
        const data = await encode(paintPixels(world, FIRST_VIEW));
        worker.postMessage({ kind: 'first', revision, data }, [data]);
        return;
      }
      if (cancelled.delete(message.id)) return;
      if (!world || revision !== message.revision) throw new Error('Paint world is not ready.');
      const pixels = paintPixels(world, { ...tileView(message.z, message.x, message.y, message.pixelRatio), buildings: message.buildings }, PAINT.bleed * message.pixelRatio);
      const image = await createImageBitmap(picture(pixels));
      cancelled.delete(message.id);
      worker.postMessage({ kind: 'tile', id: message.id, image }, [image]);
      if (unkept.push({ key: message.key, revision, pixels }) > 6) unkept.shift();
    } catch (error) {
      worker.postMessage({ kind: 'error', id: message.kind === 'tile' ? message.id : undefined, error: error instanceof Error ? error.message : String(error) });
    } finally { waiting--; }
  }).then(keep);
};
