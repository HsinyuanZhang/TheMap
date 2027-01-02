/**
 * The ground is painted when the map changes, not on the phone. All its tiles lie in one PMTiles archive (https://github.com/protomaps/PMTiles, version 3),
 * of which the browser fetches only the bytes it is about to show; MapLibre then scales the pictures on the graphics card.
 * `scripts/ground.ts` paints them, `scripts/tile-pack.ts` packs them, and `scripts/map-data-plugin.ts` puts the archive into the site. This module is what both sides share.
 */
export const GROUND_ZOOM = { min: 4, world: 11, max: 15 } as const;
/**
 * With the buildings switched off the ground looks different from this zoom on. An archive holds one picture for each tile, so that second version
 * lies half way round the globe, where the map never looks.
 */
export const PLAIN_ZOOM = 13;
export const plainColumn = (z: number, x: number): number => x + 2 ** (z - 1);

/** A tile's place in the archive's order, which runs along a Hilbert curve: tiles that are close to each other on the map are close to each other in the file. */
export function tileId(z: number, x: number, y: number): number {
  let id = (4 ** z - 1) / 3;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0;
    id += s * s * (3 * rx ^ ry);
    if (!ry) { if (rx) { x = s - 1 - x; y = s - 1 - y; } [x, y] = [y, x]; }
  }
  return id;
}
/** Where a picture lies, counted from the start of the pictures. */
export interface Entry { id: number; offset: number; length: number; }
/** Reads a directory as the archive holds it: numbers of 7 bits to the byte, first all ids as differences, then run lengths, lengths and offsets. */
export function readDirectory(bytes: Uint8Array): Entry[] {
  let at = 0;
  const next = (): number => { let value = 0, unit = 1; for (;;) { const byte = bytes[at++]!; value += (byte & 127) * unit; if (byte < 128) return value; unit *= 128; } };
  const count = next(), entries: Entry[] = [];
  for (let i = 0, id = 0; i < count; i++) entries.push({ id: id += next(), offset: 0, length: 0 });
  for (let i = 0; i < count; i++) if (next() !== 1) throw new Error('The archive repeats a tile.');
  for (const entry of entries) entry.length = next();
  entries.forEach((entry, i) => { const offset = next(), before = entries[i - 1]; entry.offset = offset ? offset - 1 : before!.offset + before!.length; });
  return entries;
}
/** What the page knows of the archive from the start, so that the first request already fetches pictures. */
export interface PackInfo {
  /** The archive, under a name that changes with its contents, relative to each of the places that offer it. */
  file: string;
  /** Other places than the site itself that offer the same archive. */
  hosts: string[];
  /** Where its pictures begin. */
  start: number;
  /** Its directory, in base64, and one byte for every entry that tells one version of a picture from the next. */
  directory: string; marks: string;
  /** The coarse picture of the whole world that is shown first. */
  first: string;
}
