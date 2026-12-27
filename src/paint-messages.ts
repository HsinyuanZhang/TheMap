import type { MapDatasets } from './dataset-loader';
import type { PaintView } from './terrain-painter';
import { toLngLat } from './world-model';

/** A coarse picture of the whole region, shown at once and left under the tiles so that no view, however tilted, runs off the painted ground. */
export const FIRST_VIEW: PaintView = { west: -120, south: -60, east: 170, north: 160, width: 512, height: 388 };
export const FIRST_COORDINATES: [[number, number], [number, number], [number, number], [number, number]] = [
  toLngLat([FIRST_VIEW.west, FIRST_VIEW.north]), toLngLat([FIRST_VIEW.east, FIRST_VIEW.north]),
  toLngLat([FIRST_VIEW.east, FIRST_VIEW.south]), toLngLat([FIRST_VIEW.west, FIRST_VIEW.south]),
];
export type PaintRequest =
  | { kind: 'cancel'; id: number }
  | { kind: 'world'; revision: number; data: MapDatasets; first: boolean }
  | { kind: 'tile'; id: number; revision: number; z: number; x: number; y: number; buildings: boolean; pixelRatio: number };
export type PaintResponse =
  | { kind: 'first'; revision: number; data: ArrayBuffer }
  | { kind: 'tile'; id: number; data: ArrayBuffer }
  | { kind: 'error'; id?: number; error: string };

/** Stands in for the first view until a worker has painted it. Served by the paint protocol: some hosts refuse to fetch data: and blob: addresses. */
export const BLANK_IMAGE = 'paint://blank/';
