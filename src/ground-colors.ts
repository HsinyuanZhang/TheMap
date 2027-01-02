import type { Surface } from './world-model';

/** `close` is the zoom at which Manhattan's surveyed blocks take over from the painted ground, fading in over `fade`. */
export const PAINT = { tileSize: 512, bleed: 4, minzoom: 4, maxzoom: 15, close: 13.5, fade: 0.3 } as const;
/**
 * A light, daytime palette in the manner of a consumer map: pale warm ground, soft greens, clear blue water.
 * Every colour the painter uses is named here, so the whole look can be changed in one place.
 */
export const SURFACE_COLORS: Record<Surface, readonly [number, number, number]> = {
  sea: [160, 207, 244], wood: [186, 222, 168], farm: [224, 238, 202], meadow: [224, 238, 202], lowdensity: [238, 236, 228],
  lowrise: [235, 232, 225], midrise: [230, 227, 221], highrise: [224, 222, 218], town: [235, 231, 222],
  park: [196, 234, 178], military: [229, 226, 216], airport: [233, 232, 243], foreign: [243, 240, 231], lake: [160, 207, 244], pier: [235, 232, 225],
  themepark: [214, 236, 204], studio: [236, 234, 241], harbour: [227, 228, 233],
};
export const GROUND = {
  shallows: [184, 221, 248], deep: [131, 187, 234], shore: [246, 241, 224], hedge: [198, 220, 178], pasture: [224, 236, 203], savanna: [226, 223, 168], jungle: [[139, 192, 124], [162, 207, 142]], conifer: [[150, 188, 158], [174, 204, 176]], moor: [214, 222, 202], tundra: [217, 216, 201], steppe: [233, 223, 190], arid: [243, 229, 196], dune: [238, 217, 175], ochre: [226, 201, 163], oasis: [209, 226, 176], nile: [182, 214, 142], rock: [219, 212, 201], snow: [250, 251, 253],
  canopy: [[176, 215, 158], [198, 229, 180]], street: [255, 255, 255], yard: [236, 233, 224], yardLane: [250, 249, 245],
  runway: [203, 200, 220], apron: [221, 219, 235], taxiway: [213, 210, 228], terminal: [200, 196, 221], aircraft: [255, 255, 255], terminalShadow: [150, 146, 176],
} as const;
