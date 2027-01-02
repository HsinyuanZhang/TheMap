import { defineConfig } from 'vite';
import { groundPlugin, mapDataPlugin } from './scripts/map-data-plugin';

export default defineConfig({
  base: '/',
  plugins: [mapDataPlugin(), groundPlugin()],
  build: {
    sourcemap: false,
    // The map library changes far less often than the map: in a file of its own it stays in the browser's cache when the site is updated.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'maplibre', test: /node_modules[\\/]maplibre-gl/ }] } } },
  },
});
