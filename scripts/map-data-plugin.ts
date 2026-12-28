import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { datasetNames, initialDatasetNames, type Dataset, type DatasetName } from '../src/dataset-loader';
import { packDataset } from '../src/dataset-codec';

/**
 * What the page needs of a collection. Farm plots are left out: the farmland on the map is painted from
 * `src/world-model.ts`, and nothing in the browser reads the plots. The same goes for the number each building
 * carries for the checks. Both stay in `public/data`.
 */
export function browserDataset(name: DatasetName, data: Dataset): Dataset {
  if (name === 'surface') return { ...data, features: data.features.filter((feature) => feature.properties.kind !== 'farm') };
  if (name === 'buildings') return { ...data, features: data.features.map(({ properties: { bid: _, ...properties }, ...feature }) => ({ ...feature, properties })) };
  return data;
}

/** In a production build, sends the map data packed, under names that change with the contents, so that browsers can keep it for good. */
export function mapDataPlugin(): Plugin {
  const files = new Map<DatasetName, { fileName: string; source: string }>();
  let outDir = 'dist';
  return {
    name: 'map-data',
    apply: 'build',
    config() {
      for (const name of datasetNames) {
        const data = JSON.parse(readFileSync(resolve('public/data', `${name}.geojson`), 'utf8')) as Dataset;
        const source = JSON.stringify(packDataset(browserDataset(name, data)));
        const hash = createHash('sha256').update(source).digest('hex').slice(0, 10);
        files.set(name, { fileName: `assets/data/${name}-${hash}.json`, source });
      }
      return { define: { __MAP_DATA_FILES__: JSON.stringify(Object.fromEntries([...files].map(([name, file]) => [name, file.fileName]))) } };
    },
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    generateBundle() {
      for (const { fileName, source } of files.values()) this.emitFile({ type: 'asset', fileName, source });
    },
    // The first data requests go out together with the script instead of after it has run.
    transformIndexHtml: () => initialDatasetNames.map((name) => ({
      tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/json', crossorigin: 'anonymous', href: `/${files.get(name)!.fileName}` }, injectTo: 'head' as const,
    })),
    closeBundle() { rmSync(resolve(outDir, 'data'), { recursive: true, force: true }); },
  };
}
