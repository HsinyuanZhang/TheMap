import type { MapDatasets } from './dataset-loader';
import { emptyDataset } from './dataset-loader';
import type { PaintView } from './terrain-painter';
import { toLngLat } from './world-model';

/** A coarse picture of the whole world, shown at once and left under the tiles so that no view, however tilted, runs off the painted ground. */
export const FIRST_VIEW: PaintView = { west: -230, south: -275, east: 355, north: 275, width: 640, height: 602 };
export const FIRST_COORDINATES: [[number, number], [number, number], [number, number], [number, number]] = [
  toLngLat([FIRST_VIEW.west, FIRST_VIEW.north]), toLngLat([FIRST_VIEW.east, FIRST_VIEW.north]),
  toLngLat([FIRST_VIEW.east, FIRST_VIEW.south]), toLngLat([FIRST_VIEW.west, FIRST_VIEW.south]),
];
export type PaintRequest =
  | { kind: 'cancel'; id: number }
  | { kind: 'world'; revision: number; data: MapDatasets; first: boolean }
  | { kind: 'tile'; id: number; revision: number; key: string; z: number; x: number; y: number; buildings: boolean; pixelRatio: number };
export type PaintResponse =
  | { kind: 'first'; revision: number; data: ArrayBuffer }
  | { kind: 'tile'; id: number; image: ImageBitmap }
  /** The same tile, compressed, for the cache. Follows when the worker has nothing more urgent to do. */
  | { kind: 'kept'; revision: number; key: string; data: ArrayBuffer }
  | { kind: 'error'; id?: number; error: string };

/** Stands in for the first view until a worker has painted it. Served by the paint protocol: some hosts refuse to fetch data: and blob: addresses. */
export const BLANK_IMAGE = 'paint://blank/';

/** What the painters need of the map data. Each of them keeps its own copy, so the rest stays behind. */
export function paintingData(data: MapDatasets): MapDatasets {
  const none = emptyDataset();
  return {
    ...data, roads: none, metro_lines: none, labels: none, buildings: none, trees: none,
    surface: { ...data.surface, features: data.surface.features.filter((feature) => !['farm', 'ship', 'stadium', 'stadium-stand', 'rail-station'].includes(String(feature.properties.kind))) },
  };
}
