import { defineConfig } from 'vite';
import { mapDataPlugin } from './scripts/map-data-plugin';

export default defineConfig({
  base: '/',
  plugins: [mapDataPlugin()],
  build: {
    sourcemap: false,
  },
});
