import type { FeatureCollection, Geometry } from 'geojson';
import { isPackedDataset, unpackDataset } from './dataset-codec';

/** Set by `scripts/map-data-plugin.ts` in a production build; elsewhere the GeoJSON files are read as they are. */
declare const __MAP_DATA_FILES__: Partial<Record<string, string>> | undefined;

export type Dataset = FeatureCollection<Geometry, Record<string, string | number | boolean>>;

export interface MapDatasets {
  land: Dataset;
  districts: Dataset;
  parks: Dataset;
  roads: Dataset;
  metro_lines: Dataset;
  metro_stations: Dataset;
  buildings: Dataset;
  pois: Dataset;
  blocks: Dataset;
  boundaries: Dataset;
  labels: Dataset;
  trees: Dataset;
  surface: Dataset;
  terrain: Dataset;
}

export type DatasetName = keyof MapDatasets;
export type DatasetFetcher = (url: string) => Promise<unknown>;

export const initialDatasetNames = [
  'land', 'districts', 'roads', 'metro_lines', 'metro_stations', 'pois', 'labels', 'boundaries', 'parks', 'surface', 'terrain',
] as const satisfies readonly DatasetName[];

export const lazyDatasetNames = ['blocks', 'buildings', 'trees'] as const satisfies readonly DatasetName[];

export const datasetNames: readonly DatasetName[] = [
  'land', 'districts', 'parks', 'roads', 'metro_lines', 'metro_stations', 'buildings', 'pois',
  'blocks', 'boundaries', 'labels', 'trees', 'surface', 'terrain',
];

export interface DatasetLoadResult {
  datasets: Partial<Record<DatasetName, Dataset>>;
  failed: DatasetName[];
}

export function emptyDataset(): Dataset {
  return { type: 'FeatureCollection', features: [] };
}

export function emptyMapDatasets(): MapDatasets {
  return Object.fromEntries(datasetNames.map((name) => [name, emptyDataset()])) as unknown as MapDatasets;
}

function isDataset(value: unknown): value is Dataset {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { type?: unknown; features?: unknown };
  return candidate.type === 'FeatureCollection' && Array.isArray(candidate.features);
}

export class DatasetLoader {
  private readonly cache = new Map<DatasetName, Dataset>();
  private readonly inflight = new Map<DatasetName, Promise<Dataset>>();

  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: DatasetFetcher,
  ) {}

  url(name: DatasetName): string {
    const base = this.baseUrl.endsWith('/') ? this.baseUrl : this.baseUrl + '/';
    const packed = typeof __MAP_DATA_FILES__ === 'undefined' ? undefined : __MAP_DATA_FILES__[name];
    return base + (packed ?? 'data/' + name + '.geojson');
  }

  load(name: DatasetName, force = false): Promise<Dataset> {
    const active = this.inflight.get(name);
    if (active) return active;
    const cached = this.cache.get(name);
    if (cached && !force) return Promise.resolve(cached);

    const request = (async () => {
      const received = await this.fetcher(this.url(name));
      const value = isPackedDataset(received) ? unpackDataset(received) : received;
      if (!isDataset(value)) throw new Error('Invalid GeoJSON FeatureCollection: ' + name);
      this.cache.set(name, value);
      return value;
    })();
    this.inflight.set(name, request);
    void request.finally(() => {
      if (this.inflight.get(name) === request) this.inflight.delete(name);
    }).catch(() => undefined);
    return request;
  }

  async loadMany(names: readonly DatasetName[], force = false): Promise<DatasetLoadResult> {
    const settled = await Promise.allSettled(names.map((name) => this.load(name, force)));
    const datasets: Partial<Record<DatasetName, Dataset>> = {};
    const failed: DatasetName[] = [];
    settled.forEach((result, index) => {
      const name = names[index]!;
      if (result.status === 'fulfilled') datasets[name] = result.value;
      else failed.push(name);
    });
    return { datasets, failed };
  }
}
