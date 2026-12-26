/** The map-only edition (`npm run build:map`) is the map without the written atlas, built to run from any folder. */
export const MAP_ONLY = import.meta.env.VITE_MAP_ONLY === '1';
/** Where the site's own files live, as an absolute address, so that it holds in a sub-folder too. */
export const siteBase = (): string => MAP_ONLY ? new URL('.', document.baseURI).href : import.meta.env.BASE_URL;
