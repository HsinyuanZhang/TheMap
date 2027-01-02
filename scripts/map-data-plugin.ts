import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Position } from 'geojson';
import type { Plugin } from 'vite';
import { datasetNames, initialDatasetNames, type Dataset, type DatasetName } from '../src/dataset-loader';
import { packDataset } from '../src/dataset-codec';
import { litePage } from './lite-page';
import { segmentDistance, toKm, type XY } from '../src/world-model';

/** Half a metre is less than half a pixel at the closest zoom. */
const TOLERANCE = 0.0004;
/** The line without the points that lie within the tolerance of what remains. Its ends stay. */
export function simplified(line: readonly Position[]): Position[] {
  const points = line.map(toKm), kept = new Set([0, line.length - 1]), open: [number, number][] = [[0, line.length - 1]];
  while (open.length) {
    const [from, to] = open.pop()!;
    let farthest = 0, distance = TOLERANCE;
    for (let i = from + 1; i < to; i++) { const d = segmentDistance(...points[i]!, points[from]!, points[to]!); if (d > distance) { distance = d; farthest = i; } }
    if (farthest) { kept.add(farthest); open.push([from, farthest], [farthest, to]); }
  }
  return line.filter((_, i) => kept.has(i));
}
/** A closed outline, simplified half by half so that it never collapses. */
function simplifiedRing(ring: readonly Position[]): Position[] {
  const from = toKm(ring[0]!), away = (p: Position): number => { const [x, y]: XY = toKm(p); return Math.hypot(x - from[0], y - from[1]); };
  const far = ring.reduce((best, p, i) => away(p) > away(ring[best]!) ? i : best, 0);
  const result = [...simplified(ring.slice(0, far + 1)), ...simplified(ring.slice(far)).slice(1)];
  return result.length > 3 ? result : [...ring];
}
/**
 * What the page needs of a collection. Lines and blocks, whose bends are surveyed to the centimetre, are thinned out
 * to what can be seen; land, districts and borders share their edges and are left as they are. Farm plots are left out: the farmland on the map is painted from
 * `src/world-model.ts`, and nothing in the browser reads the plots. The same goes for the number each building
 * carries for the checks. Both stay in `public/data`.
 */
export function browserDataset(name: DatasetName, data: Dataset): Dataset {
  if (name === 'surface') return { ...data, features: data.features.filter((feature) => feature.properties.kind !== 'farm') };
  if (name === 'roads' || name === 'metro_lines' || name === 'blocks') return { ...data, features: data.features.map((feature) => {
    const { geometry } = feature;
    if (geometry.type === 'LineString') return { ...feature, geometry: { ...geometry, coordinates: simplified(geometry.coordinates) } };
    if (geometry.type === 'Polygon') return { ...feature, geometry: { ...geometry, coordinates: geometry.coordinates.map(simplifiedRing) } };
    return feature;
  }) };
  if (name === 'buildings') return { ...data, features: data.features.map(({ properties: { bid: _, ...properties }, ...feature }) => ({ ...feature, properties })) };
  return data;
}

/** In a production build, sends the map data packed, under names that change with the contents, so that browsers can keep it for good. */
export function mapDataPlugin(): Plugin {
  const files = new Map<DatasetName, { fileName: string; source: string }>();
  let outDir = 'dist', lite = '';
  return {
    name: 'map-data',
    apply: 'build',
    config() {
      const all = {} as Record<DatasetName, Dataset>;
      for (const name of datasetNames) {
        const data = JSON.parse(readFileSync(resolve('public/data', `${name}.geojson`), 'utf8')) as Dataset;
        all[name] = data;
        const source = JSON.stringify(packDataset(browserDataset(name, data)));
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 10);
        files.set(name, { fileName: `assets/data/${name}-${hash}.json`, source });
      }
      lite = litePage(all);
      return { define: { __MAP_DATA_FILES__: JSON.stringify(Object.fromEntries([...files].map(([name, file]) => [name, file.fileName]))) } };
    },
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    generateBundle() {
      for (const { fileName, source } of files.values()) this.emitFile({ type: 'asset', fileName, source });
      this.emitFile({ type: 'asset', fileName: 'lite.html', source: lite });
    },
    // The first data requests go out together with the script instead of after it has run.
    // The same goes for the workers, which the script would otherwise only ask for once it runs itself.
    transformIndexHtml: {
      order: 'post',
      handler: (_, { bundle }) => {
        const workers = Object.keys(bundle ?? {}).filter((file) => /worker-[\w-]+\.m?js$/.test(file)).map((file) => `/${file}`);
        return [
          ...initialDatasetNames.map((name) => ({
            tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/json', crossorigin: 'anonymous', href: `/${files.get(name)!.fileName}` }, injectTo: 'head' as const,
          })),
          { tag: 'script', children: `for(const u of ${JSON.stringify(workers)})fetch(u,{priority:'low'}).then(r=>r.blob()).catch(()=>{})`, injectTo: 'head' as const },
        ];
      },
    },
    closeBundle() { rmSync(resolve(outDir, 'data'), { recursive: true, force: true }); },
  };
}
