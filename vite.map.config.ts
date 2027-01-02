import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { groundPlugin } from './scripts/map-data-plugin';

// The map on its own: relative addresses, plain .json data, and none of the atlas's texts in the bundle.
const outDir = 'dist-map';
export default defineConfig({
  base: './',
  define: { 'import.meta.env.VITE_MAP_ONLY': JSON.stringify('1') },
  worker: { format: 'es' },
  build: {
    outDir, sourcemap: false, assetsInlineLimit: 0,
    rolldownOptions: { output: { assetFileNames: asset => asset.names.some(name => name.endsWith('.mjs')) ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]' } },
  },
  plugins: [groundPlugin(), {
    name: 'drop-atlas-texts', enforce: 'pre',
    async load(id) {
      const [file, query] = id.split('?');
      if (query !== 'raw' || !file!.endsWith('.md')) return;
      const text = await readFile(file!, 'utf8');
      return `export default ${JSON.stringify(/^---\n[\s\S]*?\n---\n/.exec(text)?.[0] ?? '')}`;
    },
    transformIndexHtml: html => html.replace('href="/" aria-label', 'href="#" aria-label').replace(/(<title>[^<]*<\/title>)/,
      '$1\n    <meta name="claude:search" content="可缩放、可倾斜的摩纳哥城市地图：城区、街区与楼房轮廓、十条轨道线、公路、公园和海岸。可以拖动、放大、切换 3D、搜索地点和车站，也可以只看轨交、建筑或区划。浅色的日间地图风格。" />'),
    async closeBundle() {
      const data = resolve(outDir, 'data'), fonts = resolve(outDir, 'fonts');
      for (const name of await readdir(data)) if (name.endsWith('.geojson')) await rename(resolve(data, name), resolve(data, name.replace('.geojson', '.json')));
      const glyphs = await readFile(resolve(fonts, 'DejaVu Sans', '0-255.pbf'));
      await mkdir(data, { recursive: true });
      await writeFile(resolve(data, 'glyphs.json'), JSON.stringify({ '0-255': glyphs.toString('base64') }));
      await rm(fonts, { recursive: true, force: true });
    },
  }],
});
