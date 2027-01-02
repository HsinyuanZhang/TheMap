import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { GROUND_ZOOM, tileId } from '../src/ground-pack';
import { FIRST_COORDINATES } from '../src/painting-data';

export interface Tile { z: number; x: number; y: number; bytes: Uint8Array; }
/** An archive, and what the page has to know to read pictures from it without asking for its directory first. */
export interface Pack { archive: Buffer; hash: string; start: number; directory: string; marks: string; }

const varint = (out: number[], value: number): void => { while (value > 127) { out.push(value % 128 + 128); value = Math.floor(value / 128); } out.push(value); };
function directoryOf(entries: readonly { id: number; offset: number; length: number; run: number }[]): Uint8Array {
  const out: number[] = []; varint(out, entries.length);
  entries.forEach(({ id }, i) => varint(out, id - (entries[i - 1]?.id ?? 0)));
  for (const { run } of entries) varint(out, run);
  for (const { length } of entries) varint(out, length);
  entries.forEach(({ offset }, i) => { const before = entries[i - 1]; varint(out, before && before.offset + before.length === offset ? 0 : offset + 1); });
  return Uint8Array.from(out);
}
/**
 * Packs pictures into one PMTiles archive of version 3: header, directory, a few words about the contents, and the pictures in the order of their ids, so that
 * neighbours can be fetched in one go. The same picture is only stored once.
 */
export function packTiles(tiles: readonly Tile[]): Pack {
  const sorted = tiles.map((tile) => ({ ...tile, id: tileId(tile.z, tile.x, tile.y) })).sort((a, b) => a.id - b.id);
  const places = new Map<string, number>(), pictures: Uint8Array[] = [], marks: number[] = []; let end = 0;
  const entries = sorted.map(({ id, bytes }) => {
    const digest = createHash('sha256').update(bytes).digest(), key = digest.toString('hex'); let offset = places.get(key);
    if (offset === undefined) { offset = end; places.set(key, offset); pictures.push(bytes); end += bytes.length; }
    marks.push(digest[0]!);
    return { id, offset, length: bytes.length, run: 1 };
  });
  const plain = directoryOf(entries), HEADER = 127, ROOT = 16384;
  let root = gzipSync(plain, { level: 9 }), leaves = Buffer.alloc(0);
  // The first 16 kilobytes have to hold the header and the root directory. If all entries do not fit, the root only points to further directories.
  for (let size = 2048; HEADER + root.length > ROOT; size *= 2) {
    const parts: Buffer[] = [], pointers: typeof entries = []; let at = 0;
    for (let i = 0; i < entries.length; i += size) { const part = gzipSync(directoryOf(entries.slice(i, i + size)), { level: 9 }); pointers.push({ id: entries[i]!.id, offset: at, length: part.length, run: 0 }); parts.push(part); at += part.length; }
    root = gzipSync(directoryOf(pointers), { level: 9 }); leaves = Buffer.concat(parts);
  }
  const words = gzipSync(JSON.stringify({ name: '摩纳哥地图 · 底图', format: 'webp', type: 'baselayer', attribution: '', description: 'The ground of the map; half way round the globe the same ground without its buildings.' }));
  const header = Buffer.alloc(HEADER); let at = HEADER;
  header.write('PMTiles', 0, 'ascii'); header.writeUInt8(3, 7);
  const section = (field: number, length: number): number => { const offset = at; header.writeBigUInt64LE(BigInt(offset), field); header.writeBigUInt64LE(BigInt(length), field + 8); at += length; return offset; };
  section(8, root.length); section(24, words.length); section(40, leaves.length); const start = section(56, end);
  [entries.length, entries.length, places.size].forEach((count, i) => header.writeBigUInt64LE(BigInt(count), 72 + i * 8));
  const [[west, north], , [east, south]] = FIRST_COORDINATES, degrees = (value: number, field: number): void => { header.writeInt32LE(Math.round(value * 1e7), field); };
  // In order of their ids; directories compressed with gzip; pictures as they are; WebP.
  header.writeUInt8(1, 96); header.writeUInt8(2, 97); header.writeUInt8(1, 98); header.writeUInt8(4, 99); header.writeUInt8(GROUND_ZOOM.min, 100); header.writeUInt8(GROUND_ZOOM.max, 101);
  degrees(west, 102); degrees(south, 106); degrees(east, 110); degrees(north, 114); header.writeUInt8(8, 118); degrees(-149.8, 119); degrees(40.1, 123);
  const archive = Buffer.concat([header, root, words, leaves, ...pictures]);
  return { archive, hash: createHash('sha256').update(archive).digest('hex').slice(0, 12), start, directory: Buffer.from(plain).toString('base64'), marks: Buffer.from(marks).toString('base64') };
}
