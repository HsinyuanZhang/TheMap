/**
 * The ground as it was painted when the site was built: finished pictures, so that a phone only has to show them.
 * `scripts/ground.ts` paints them into `ground/`; `scripts/map-data-plugin.ts` puts them into the site and hands the browser this list.
 */
export interface GroundTiles {
  /** Where the pictures lie, relative to the site. */
  base: string;
  /** The coarse picture of the whole world that is shown first, and the relief that painting on the spot needs. */
  first: string; relief: string;
  /** For each zoom a rectangle of tiles, row by row: five characters that tell one version of a picture from the next, or dots where there is none. */
  zooms: Record<string, { x: number; y: number; columns: number; marks: string }>;
}
/** Every country and all seas are painted up to this zoom, Monaco beyond it. */
export const WORLD_ZOOM = 11;
export const MARK = 5;
const at = (ground: GroundTiles, z: number, x: number, y: number): string | undefined => {
  const zoom = ground.zooms[z], column = x - (zoom?.x ?? 0), row = y - (zoom?.y ?? 0);
  if (!zoom || column < 0 || column >= zoom.columns || row < 0) return undefined;
  const mark = zoom.marks.slice((row * zoom.columns + column) * MARK, (row * zoom.columns + column + 1) * MARK);
  return mark && mark[0] !== '.' ? mark : undefined;
};
/**
 * The address of a picture; `coarser` where the next coarser one says it all, as over open sea or, at the very closest, over fields;
 * and nothing where the ground has to be painted on the spot, as close up in the countries round about.
 */
export function groundTile(ground: GroundTiles, z: number, x: number, y: number): { url: string } | 'coarser' | undefined {
  const mark = at(ground, z, x, y);
  if (mark) return { url: `${ground.base}${z}-${x}-${y}-${mark}.webp` };
  if (z <= WORLD_ZOOM) return 'coarser';
  for (let up = z - 1; up >= 14; up--) if (at(ground, up, x >> (z - up), y >> (z - up))) return 'coarser';
  return undefined;
}
/** The pictures are painted for dense screens. On others one is stretched over more of the screen, which gives the same sharpness for half the data. */
export const groundTileSize = (deviceRatio: number): number => deviceRatio < 1.5 ? 724 : 512;
