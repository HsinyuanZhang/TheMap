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
/** What the painter needs of the map data. */
export function paintingData(data: MapDatasets): MapDatasets {
  const none = emptyDataset();
  return {
    ...data, roads: none, metro_lines: none, labels: none, buildings: none, trees: none,
    surface: { ...data.surface, features: data.surface.features.filter((feature) => !['farm', 'ship', 'stadium', 'stadium-stand', 'rail-station'].includes(String(feature.properties.kind))) },
  };
}
