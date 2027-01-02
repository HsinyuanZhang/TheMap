import { onSite, portSite, studioLots, themePark } from '../data/hollywood-sites';
import { stadiums } from '../data/stadiums';
import { monacoStation } from '../data/stations-main';
import { BLOCK_USES, fabricAt, harbourAt, railStationAt, stadiumAt, studioAt, themeParkAt, villaAt, type Mark } from './city-fabric';
import { MAP_LIGHT } from './map-light';
import { smooth } from './terrain-elevation';
import { noise, toKm, worldHash, type Surface, type WorldModel, type XY } from './world-model';

/** `close` is the zoom at which Manhattan's surveyed blocks take over from the painted ground, fading in over `fade`. */
export const PAINT = { tileSize: 512, bleed: 4, minzoom: 4, maxzoom: 15, close: 13.5, fade: 0.3, cacheBytes: 16 * 1024 * 1024 } as const;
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
/** Field tones stay close to the farm colour: from a distance farmland is one mottled surface, not a quilt. */
const FIELDS = [[227, 240, 205], [220, 236, 198], [230, 241, 209], [216, 233, 194], [229, 238, 204], [223, 239, 201], [219, 234, 197]];
export const GROUND = {
  shallows: [184, 221, 248], deep: [131, 187, 234], shore: [246, 241, 224], hedge: [198, 220, 178], pasture: [224, 236, 203], savanna: [226, 223, 168], jungle: [[139, 192, 124], [162, 207, 142]], conifer: [[150, 188, 158], [174, 204, 176]], moor: [214, 222, 202], tundra: [217, 216, 201], steppe: [233, 223, 190], arid: [243, 229, 196], dune: [238, 217, 175], ochre: [226, 201, 163], oasis: [209, 226, 176], nile: [182, 214, 142], rock: [219, 212, 201], snow: [250, 251, 253],
  canopy: [[176, 215, 158], [198, 229, 180]], street: [255, 255, 255], yard: [236, 233, 224], yardLane: [250, 249, 245],
  runway: [203, 200, 220], apron: [221, 219, 235], taxiway: [213, 210, 228], terminal: [200, 196, 221], aircraft: [255, 255, 255], terminalShadow: [150, 146, 176],
} as const;
/** The coarsest step, in painted pixels, at which colours are worked out, and how much they may differ across a step before it is halved. */
const COARSEST = 8, EVENNESS: Readonly<Record<number, number>> = { 2: 16, 4: 5, 8: 3 }, KINDS = Object.keys(SURFACE_COLORS);
export interface PaintView { west: number; north: number; east: number; south: number; width: number; height: number; buildings?: boolean; pixelRatio?: number; }
export interface Pixels { width: number; height: number; data: Uint8ClampedArray; }
/**
 * One painted pixel per device pixel, but never finer than two per map pixel. The ground is a soft surface under
 * sharp lines and labels: at three or four the eye gains nothing, while a tile takes 2 to 4 times the work and memory.
 */
export function paintPixelRatio(deviceRatio: number): number {
  if (!Number.isFinite(deviceRatio) || deviceRatio <= 0) throw new Error('Invalid paint pixel ratio.');
  return Math.min(2, Math.ceil(deviceRatio));
}
/** Tiles are painted in parallel: one worker per spare core, up to four. */
export function paintWorkerCount(cores: number | undefined): number {
  return Math.max(1, Math.min(4, Math.floor(cores && Number.isFinite(cores) ? cores : 2) - 1));
}
export function tileView(z: number, x: number, y: number, pixelRatio = 1): PaintView {
  if (![z, x, y].every(Number.isInteger) || z < PAINT.minzoom || z > PAINT.maxzoom || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) throw new Error('Invalid paint tile coordinates.');
  if (!Number.isInteger(pixelRatio) || pixelRatio < 1 || pixelRatio > 8) throw new Error('Invalid paint pixel ratio.');
  const corner = (tx: number, ty: number): XY => toKm([tx / 2 ** z * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / 2 ** z))) * 180 / Math.PI]);
  const a = corner(x, y), b = corner(x + 1, y + 1);
  return { west: a[0], north: a[1], east: b[0], south: b[1], width: PAINT.tileSize * pixelRatio, height: PAINT.tileSize * pixelRatio, pixelRatio };
}
const fract = (n: number): number => n - Math.floor(n);
const blend = (a: readonly number[], b: readonly number[], amount: number): number[] => [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function stripeCoverage(position: number, period: number, stripe: number, footprint: number): number {
  const integral = (v: number): number => Math.floor(v / period) * stripe + Math.min(fract(v / period) * period, stripe);
  const coverage = clamp((integral(position + footprint / 2) - integral(position - footprint / 2)) / footprint);
  return coverage < 1e-12 ? 0 : coverage > 1 - 1e-12 ? 1 : coverage;
}

class Brush {
  private readonly coverage: Float64Array;
  constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number, private readonly pixelRatio = 1) { this.coverage = new Float64Array(width); }
  pixel(x: number, y: number, color: readonly number[], alpha = 1): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 4;
    for (let c = 0; c < 3; c++) this.data[i + c] += (color[c] - this.data[i + c]) * alpha;
  }
  polygon(points: readonly XY[], color: readonly number[], alpha = 1): void {
    points = points.map(([x, y]) => [x * this.pixelRatio, y * this.pixelRatio]);
    const min = Math.max(0, Math.floor(Math.min(...points.map(p => p[1])))), max = Math.min(this.height - 1, Math.ceil(Math.max(...points.map(p => p[1]))));
    const left = Math.max(0, Math.floor(Math.min(...points.map(p => p[0])))), right = Math.min(this.width, Math.ceil(Math.max(...points.map(p => p[0]))));
    for (let y = min; y <= max; y++) {
      this.coverage.fill(0, left, right);
      for (const offset of [0.125, 0.375, 0.625, 0.875]) {
        const cuts: number[] = [];
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const a = points[i], b = points[j];
          if ((a[1] > y + offset) !== (b[1] > y + offset)) cuts.push(a[0] + (y + offset - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
        }
        cuts.sort((a, b) => a - b);
        for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.max(left, Math.floor(cuts[i])); x < Math.min(right, Math.ceil(cuts[i + 1])); x++) {
          this.coverage[x] += Math.max(0, Math.min(x + 1, cuts[i + 1]) - Math.max(x, cuts[i])) / 4;
        }
      }
      for (let x = left; x < right; x++) if (this.coverage[x]) this.pixel(x, y, color, alpha * this.coverage[x]);
    }
  }
}

/**
 * Paints the ground as one calm surface: every pixel takes the colour of what is there, shaded by the relief.
 * Buildings appear only close up, as plain roof outlines, and dissolve into their block's colour further out.
 * Streets and field boundaries are area-filtered, so they dissolve into a tone when
 * the map is zoomed out instead of turning into noise.
 */
export function paintPixels(world: WorldModel, view: PaintView, bleed: number = PAINT.bleed): Pixels {
  const pixelRatio = view.pixelRatio ?? 1;
  if (!Object.values(view).every(v => typeof v === 'boolean' || Number.isFinite(v)) || pixelRatio < 1 || pixelRatio > 8 || view.width < 1 || view.height < 1 || view.width > 4096 || view.height > 4096 || !Number.isInteger(view.width) || !Number.isInteger(view.height) || view.east <= view.west || view.north <= view.south || bleed < 0 || bleed > 512) throw new Error('Invalid paint view.');
  const width = view.width + bleed * 2, height = view.height + bleed * 2;
  const sx = view.width / (view.east - view.west) / pixelRatio, sy = view.height / (view.north - view.south) / pixelRatio, scale = Math.sqrt(sx * sy);
  const west = view.west - bleed / (sx * pixelRatio), north = view.north + bleed / (sy * pixelRatio);
  const screen = (x: number, y: number): XY => [(x - west) * sx, (north - y) * sy];
  const lightUp = Math.sin(MAP_LIGHT.altitude * Math.PI / 180), lightSide = Math.cos(MAP_LIGHT.altitude * Math.PI / 180);
  const footprint = 1 / (scale * pixelRatio), step = Math.max(0.03, footprint * 0.75);
  // How much of each kind of fine structure survives at this scale (pixels per kilometre).
  const blocks = smooth((scale - 22) / 40), fields = smooth((scale - 14) / 30), canopy = smooth((scale - 30) / 60);
  // The finest variation of open ground: the mottle of a wood once it shows, and before that the one-kilometre relief.
  const soft = canopy ? 0.04 : 0.5;
  const roofs = view.buildings === false ? 0 : smooth((scale - 105) / 65);
  // Colours are worked out on a lattice that is refined only where the ground calls for it, and run smoothly in between.
  const columns = Math.ceil((width - 1) / COARSEST) * COARSEST + 1, rows = Math.ceil((height - 1) / COARSEST) * COARSEST + 1;
  const ground = new Float32Array(columns * rows * 3), spans = new Uint8Array(columns * rows), kinds = new Uint8Array(columns * rows);
  const shadeAt = (px: number, py: number): void => {
    const x = west + (px + 0.5) / (sx * pixelRatio), y = north - (py + 0.5) / (sy * pixelRatio), sample = world.sample(x, y);
    let color: number[], texture = (noise(x * 3, y * 3) - 0.5) * 1.2;
    // How far from here, in km, the ground goes on without an edge, and over what distance its own variation must be followed.
    let clear = 0, grain = 0.5;
    const coast = world.coastDistance(x, y);
    if (sample.surface === 'sea') {
      // The water deepens in colour away from every coast, first over the shelf and then over the open ocean.
      color = blend([...SURFACE_COLORS.sea], GROUND.deep, smooth((-world.worldHeightAt(x, y) - 3.5) / 8));
      color = blend(color, GROUND.shallows, Math.max(smooth(1 - coast / 0.9) * 0.8, 0.45 * (1 - coast / 5)));
      texture = (noise(x * 0.28, y * 0.28) - 0.5) * 2;
      // Piers reach a little way out from the shore.
      clear = coast - 0.6; grain = 4;
    } else {
      const relief = world.reliefContext(x, y, sample.district, coast, sample.surface);
      // The plain under the city is level: only ground with real relief pays for a slope.
      // Open country has its slope worked out in one go, and only round the Beverly hills is the ground felt out on four sides.
      let height = 8, ex = 0, ey = 0;
      if (world.hilly(x, y)) {
        const east = world.reliefAt(x + step, y, relief), west = world.reliefAt(x - step, y, relief), up = world.reliefAt(x, y + step, relief), down = world.reliefAt(x, y - step, relief);
        height = (east + west + up + down) / 4; ex = (east - west) / (step * 2); ey = (up - down) / (step * 2);
      } else if (relief.kind !== 'city') {
        const slope = world.slopeAt(x, y, relief, step * 2);
        height = slope.height; ex = slope.east; ey = slope.north;
      }
      const climb = Math.sqrt(ex * ex + ey * ey);
      // Heights are metres and distances kilometres; slopes are drawn eight times as steep as they are.
      ex *= 0.008; ey *= 0.008;
      const illumination = (-ex * MAP_LIGHT.east * lightSide - ey * MAP_LIGHT.north * lightSide + lightUp) / Math.sqrt(ex * ex + ey * ey + 1);
      // Level ground keeps its colour exactly; slopes are only tinted, the way relief is on a light map.
      const built = sample.density > 0 || sample.surface === 'military' || sample.surface === 'airport';
      let shade = Math.max(0.86, Math.min(1.04, 1 + (illumination - lightUp) * (built ? 0.2 : 0.32)));
      color = [...SURFACE_COLORS[sample.surface]];
      if (sample.surface === 'wood') {
        clear = coast; grain = soft;
        const mottle = noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy;
        color = blend([...GROUND.canopy[0]], GROUND.canopy[1], mottle);
        texture += (noise(x * 19, y * 19) - 0.5) * 3 * smooth((scale - 60) / 80);
      } else if (sample.surface === 'farm' || sample.surface === 'meadow') {
        // Fields run on past the reserve line into the unbuilt edge of town, and close to the border they give
        // out into rough pasture, which is also what lies beyond it.
        const tilled = smooth((relief.border - 0.3) / 2.4);
        clear = fields ? Math.min(coast, sample.fieldEdge - 0.008) : coast; grain = soft;
        color = blend([...SURFACE_COLORS.farm], FIELDS[sample.tone], fields);
        color = blend(color, GROUND.hedge, clamp((0.007 - sample.fieldEdge) / footprint + 0.5) * 0.55 * fields);
        color = blend(blend([...GROUND.pasture], GROUND.arid, relief.arid * 0.6), color, tilled);
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 2.5;
      } else if (sample.surface === 'foreign') {
        // Close to the border the country goes on as it is inside it. Further out climate and height decide: woods and
        // pasture, steppe and sand in the north, rock above the trees and snow on the highest crests.
        clear = coast; grain = soft;
        const away = smooth((relief.border - 1.5) / 9), dry = relief.arid, patch = noise(x * 0.23 + 3, y * 0.23 + 8), fine = noise(x * 0.33 + 1, y * 0.33 + 6);
        const leaves = noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy;
        let canopyTone = blend(GROUND.canopy[0], GROUND.canopy[1], leaves);
        // Dry on the western continent means steppe; real desert lies only behind Monaco. From there it gets wetter towards the equator, and from the temperate middle colder towards the pole.
        const west = x < -12, savanna = world.savannaAt(x, y), rainforest = world.rainforestAt(x, y), cold = world.coldAt(x, y);
        color = blend([...GROUND.pasture], GROUND.moor, cold);
        color = blend(color, blend([...(west ? GROUND.steppe : GROUND.arid)], GROUND.dune, (west ? 0.5 : 0.9) * smooth((noise(x * 0.05 + 7, y * 0.05) * 0.7 + patch * 0.3 - 0.35) / 0.35)), dry);
        if (savanna) color = blend(color, GROUND.savanna, savanna * (0.72 + 0.28 * patch));
        if (dry) color = blend(color, GROUND.oasis, dry * 0.75 * smooth(1.1 - world.riverDistance(x, y) / 2));
        if (dry && !west) { const valley = world.nileDistance(x, y) + 1.6 * (fine - 0.5), wide = 1.5 + 2.6 * smooth((34 - x) / 22); color = blend(color, GROUND.nile, 0.92 * (1 - savanna) * smooth((wide + 0.9 - valley) / 1.4)); }
        const slopes = smooth((height - 260) / 500) * (1 - smooth((height - 900) / 420));
        // Broadleaved woods in the middle, conifers in the cold, up to a tree line that comes down towards the pole; single trees on the savanna and closed forest beyond it.
        if (cold) canopyTone = blend(canopyTone, blend([...GROUND.conifer[0]], GROUND.conifer[1], leaves), smooth(cold / 0.4));
        if (savanna) canopyTone = blend(canopyTone, blend([...GROUND.jungle[0]], GROUND.jungle[1], leaves), savanna);
        const bare = smooth((height - 1150 + 900 * cold - 300 * (patch - 0.5)) / 380) * smooth(cold / 0.25);
        const open = clamp(world.woodedAt(x, y) * 0.85 + slopes * 0.5 + (fine - 0.5) * 0.5 + 0.3 * smooth(cold / 0.35) * (1 - smooth((cold - 0.7) / 0.3))) * (1 - 0.92 * dry * (1 - 0.35 * savanna)) * (1 - bare);
        const woods = lerp(open, 0.82 + 0.18 * fine, rainforest * (1 - 0.6 * smooth((height - 1100) / 700)));
        color = blend(color, canopyTone, lerp(away < 1 && world.wildAt(x, y, dry) ? 1 : 0, woods, away));
        color = blend(color, SURFACE_COLORS.foreign, 0.3 * smooth(relief.border / 2.5) * (1 - away));
        if (bare || cold > 0.7) color = blend(color, GROUND.tundra, 0.85 * away * Math.max(bare, smooth((cold - 0.72) / 0.28) * (0.35 + 0.5 * patch)));
        color = blend(color, dry > (west ? 0.2 : 0.5) ? GROUND.ochre : GROUND.rock, (west && dry ? 0.75 : 0.9) * (1 - 0.5 * savanna) * away * smooth((height - 780 - 420 * (patch - 0.5)) / 620));
        color = blend(color, GROUND.snow, 0.95 * away * (1 - (west ? 1.3 : 0.75) * dry) * (1 - savanna) * smooth((height - 1560 + 1180 * cold - (520 - 220 * cold) * (patch - 0.5)) / 420));
        if (sample.district === 'marseille' || sample.district === 'ottoman') color = blend(color, SURFACE_COLORS.midrise, 0.95 * world.harbourCityAt(x, y));
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 2.5;
        // Out here the relief is real height, so slopes are drawn steeper than they are, but never run into a flat dark tone.
        const sun = illumination - lightUp;
        shade = lerp(shade, sun < 0 ? 1 - 0.33 * Math.tanh(-sun * 1.5) : 1 + 0.07 * Math.tanh(sun * 2.6), relief.far);
      } else if (sample.surface === 'military') {
        color = blend([...SURFACE_COLORS.military], GROUND.yard, noise(x * 0.8, y * 0.8) * 0.7 + noise(x * 3.2, y * 3.2) * 0.3);
        const yard = world.streetAt(x, y, 0.3, 0.5);
        if (!blocks) { clear = coast; grain = 0.06; }
        color = blend(color, GROUND.yardLane, (1 - (1 - stripeCoverage(yard.u, 0.42, 0.012, footprint)) * (1 - stripeCoverage(yard.v, 0.3, 0.012, footprint))) * 0.8 * blocks);
      } else if (sample.surface === 'park') {
        clear = coast; grain = Math.min(soft, 0.06);
        texture += (noise(x * 6, y * 6) - 0.5) * 2 * canopy;
      } else if (['lowdensity', 'lowrise', 'midrise', 'highrise', 'town'].includes(sample.surface)) {
        // One street grid per district, whatever the density does within it, so that no block is cut by a change of grid.
        const suburb = sample.district === 'richmond' || ['beverly', 'hollywood'].includes(sample.district) && sample.surface === 'lowdensity';
        color = [...SURFACE_COLORS[sample.surface]];
        // A street grid per neighbourhood. Suburban blocks are larger and their lanes fainter.
        const cell = world.streetAt(x, y, sample.angle, sample.quarter), spread = suburb ? 1.55 : 1;
        // Side streets are 6 to 10 m wide, narrower than the avenues drawn over them.
        const lane = suburb ? 0.006 : sample.surface === 'highrise' ? 0.01 : 0.008;
        let streets = 1 - (1 - stripeCoverage(cell.u, cell.w * spread, lane, footprint)) * (1 - stripeCoverage(cell.v, cell.h * spread, lane, footprint));
        streets = Math.max(streets, clamp((lane * 0.5 - sample.quarterEdge) / footprint + 0.5));
        let tone = (worldHash(Math.floor(cell.u / (cell.w * spread)), Math.floor(cell.v / (cell.h * spread)), Math.floor(sample.quarter * 10000)) - 0.5) * (suburb ? 3 : 6) * blocks;
        if (suburb && sample.district !== 'richmond') {
          // On the hillside the lanes follow the contours instead: one every 24 m of climb. The grid survives only on level ground.
          const steep = smooth((climb - 25) / 50);
          streets = streets * (1 - steep) + stripeCoverage(height + 6 * noise(x * 2.1, y * 2.1), 24, 2.8, Math.max(0.02, climb * footprint)) * steep;
          tone *= 1 - steep;
          texture += (noise(x * 7, y * 7) - 0.5) * 2 * canopy + (noise(x * 1.3 + 5, y * 1.3) - 0.5) * 3;
        }
        const hillside = suburb && sample.district !== 'richmond', w = cell.w * spread, h = cell.h * spread;
        const col = Math.floor(cell.u / w), row = Math.floor(cell.v / h), c = Math.cos(sample.angle), s = Math.sin(sample.angle), cu = (col + 0.5) * w, cv = (row + 0.5) * h;
        const plan = hillside ? undefined : sample.use ? { use: sample.use, seed: 0 } : sample.district === 'manhattan' ? undefined
          : world.urbanBlockAt(sample.district, sample.quarter, col, row, cu * c - cv * s, cu * s + cv * c);
        if (!blocks) { clear = coast; grain = 0.06; }
        // Inside a block, as long as its buildings do not show, nothing changes up to the nearest street.
        else if (!roofs && !hillside) { const u = cell.u - col * w, v = cell.v - row * h; clear = Math.min(coast, sample.quarterEdge - lane, u - lane, w - u, v - lane, h - v) - footprint; grain = 0.06; }
        let marks: Mark[] = [];
        if (hillside) {
          color = blend(color, BLOCK_USES.villa.ground, 0.8);
          if (roofs) { const villa = villaAt(x, y, worldHash, footprint); marks = villa.marks; if (villa.inside > 0) streets *= 1 - roofs; }
        } else if (plan) {
          color = blend(color, BLOCK_USES[plan.use].ground, 0.9);
          if (plan.use === 'square') tone = 0;
          if (roofs && sample.district !== 'manhattan') marks = fabricAt(plan.use, { u: cell.u - col * w - lane, v: cell.v - row * h - lane, w: w - lane, h: h - lane, random: salt => worldHash(plan.seed, salt, 503), pixel: footprint });
        }
        color = color.map(v => v + tone + (sample.quarter - 0.5) * 2);
        // Where two street grids meet, the buildings stop short of the seam between them.
        const shown = roofs * (hillside ? 1 : clamp((sample.quarterEdge - lane) / footprint + 0.5));
        for (const mark of marks) color = blend(color, mark.color, mark.cover * shown);
        color = blend(color, GROUND.street, streets * (suburb ? 0.75 : 0.95) * (0.45 + 0.55 * blocks));
      } else if (sample.surface === 'themepark') {
        const [a, b] = onSite(themePark, x, y);
        for (const mark of themeParkAt(a, b, themePark.width / 2, themePark.depth / 2, worldHash, footprint)) color = blend(color, mark.color, mark.cover);
      } else if (sample.surface === 'harbour') {
        const [a, b] = onSite(portSite, x, y);
        for (const mark of harbourAt(a, b, worldHash, footprint)) color = blend(color, mark.color, mark.cover);
      } else if (sample.surface === 'studio') {
        for (const [index, lot] of studioLots.entries()) {
          const [a, b] = onSite(lot, x, y);
          if (Math.abs(a) <= lot.width / 2 && Math.abs(b) <= lot.depth / 2) for (const mark of studioAt(a, b, lot.width, lot.depth, index, worldHash, footprint)) color = blend(color, mark.color, mark.cover * (0.5 + 0.5 * blocks));
        }
      } else if (sample.surface === 'airport') {
        const paved: Record<string, readonly number[]> = { runway: GROUND.runway, 'airport-apron': GROUND.apron, 'airport-taxiway': GROUND.taxiway, 'airport-pier': GROUND.terminal, 'airport-aircraft': GROUND.aircraft };
        if (paved[sample.part]) color = [...paved[sample.part]];
      }
      for (const stadium of stadiums) {
        const away = Math.sqrt((x - stadium.center[0]) ** 2 + (y - stadium.center[1]) ** 2) - Math.sqrt(stadium.width ** 2 + stadium.depth ** 2) / 2;
        clear = Math.min(clear, away);
        if (away < 0) { const [a, b] = onSite(stadium, x, y); for (const mark of stadiumAt(stadium, a, b, worldHash, footprint)) color = blend(color, mark.color, mark.cover); }
      }
      {
        const away = Math.sqrt((x - monacoStation.center[0]) ** 2 + (y - monacoStation.center[1]) ** 2) - monacoStation.width * 0.56;
        clear = Math.min(clear, away);
        if (away < 0) { const [a, b] = onSite(monacoStation, x, y); for (const mark of railStationAt(a, b, footprint)) color = blend(color, mark.color, mark.cover); }
      }
      color = color.map(v => v * shade);
      // The Beverly shore is one long beach.
      if (coast < 0.05 && sample.district === 'beverly') color = blend(color, [249, 238, 208], 0.95 * smooth((0.05 - coast) / 0.012));
      // A pale strand where open country meets the sea; the built-up shore and the neighbours' coasts have none.
      if (coast < 0.09 && (sample.surface === 'park' && sample.district === 'hollywood' || sample.surface === 'farm' || sample.surface === 'wood' || sample.surface === 'meadow')) color = blend(color, GROUND.shore, (1 - coast / 0.09) * 0.7);
    }
    const index = py * columns + px;
    ground[index * 3] = color[0] + texture; ground[index * 3 + 1] = color[1] + texture; ground[index * 3 + 2] = color[2] + texture;
    kinds[index] = KINDS.indexOf(sample.surface);
    let span = COARSEST;
    while (span > 1 && (span * footprint * 1.5 > clear || span * footprint > grain)) span >>= 1;
    spans[index] = span;
  };
  const fill = (px: number, py: number, size: number): void => {
    const a = py * columns + px, b = a + size, c = a + size * columns, d = c + size;
    if (!spans[a]) shadeAt(px, py);
    if (!spans[b]) shadeAt(px + size, py);
    if (!spans[c]) shadeAt(px, py + size);
    if (!spans[d]) shadeAt(px + size, py + size);
    if (size === 1) return;
    let even = spans[a] >= size && spans[b] >= size && spans[c] >= size && spans[d] >= size && kinds[a] === kinds[b] && kinds[a] === kinds[c] && kinds[a] === kinds[d];
    for (let k = 0; even && k < 3; k++) {
      const p = ground[a * 3 + k], q = ground[b * 3 + k], r = ground[c * 3 + k], t = ground[d * 3 + k];
      even = Math.max(p, q, r, t) - Math.min(p, q, r, t) <= EVENNESS[size];
    }
    if (!even) {
      const half = size >> 1;
      fill(px, py, half); fill(px + half, py, half); fill(px, py + half, half); fill(px + half, py + half, half);
      return;
    }
    for (let j = 0; j <= size; j++) for (let i = 0; i <= size; i++) {
      const at = a + j * columns + i;
      if (spans[at]) continue;
      const u = i / size, v = j / size;
      for (let k = 0; k < 3; k++) ground[at * 3 + k] = (ground[a * 3 + k] * (1 - u) + ground[b * 3 + k] * u) * (1 - v) + (ground[c * 3 + k] * (1 - u) + ground[d * 3 + k] * u) * v;
    }
  };
  for (let py = 0; py + 1 < rows; py += COARSEST) for (let px = 0; px + 1 < columns; px += COARSEST) fill(px, py, COARSEST);
  const data = new Uint8ClampedArray(width * height * 4), brush = new Brush(data, width, height, pixelRatio);
  for (let y = 0, to = 0; y < height; y++) for (let x = 0, from = y * columns * 3; x < width; x++, to += 4, from += 3) {
    data[to] = ground[from]; data[to + 1] = ground[from + 1]; data[to + 2] = ground[from + 2]; data[to + 3] = 255;
  }
  for (const building of view.buildings === false ? [] : world.airportBuildings) {
    const ring = building.rings[0].map(p => screen(p[0], p[1]));
    brush.polygon(ring.map(p => [p[0] + 1.5, p[1] + 2]), GROUND.terminalShadow, 0.3);
    brush.polygon(ring, GROUND.terminal);
  }
  // A touch of softness, a quarter from either side, first along the rows and then down the columns.
  const horizontal = new Uint16Array(width * height * 3);
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at += 3) {
    const here = (y * width + x) * 4, before = x ? here - 4 : here, after = x + 1 < width ? here + 4 : here;
    horizontal[at] = data[before] + 2 * data[here] + data[after];
    horizontal[at + 1] = data[before + 1] + 2 * data[here + 1] + data[after + 1];
    horizontal[at + 2] = data[before + 2] + 2 * data[here + 2] + data[after + 2];
  }
  const cropped = new Uint8ClampedArray(view.width * view.height * 4), line = width * 3;
  for (let y = 0, to = 0; y < view.height; y++) {
    const py = y + bleed;
    let here = py * line + bleed * 3;
    const above = py ? -line : 0, below = py + 1 < height ? line : 0;
    for (let x = 0; x < view.width; x++, to += 4, here += 3) {
      cropped[to] = horizontal[here + above] + 2 * horizontal[here] + horizontal[here + below] + 8 >> 4;
      cropped[to + 1] = horizontal[here + above + 1] + 2 * horizontal[here + 1] + horizontal[here + below + 1] + 8 >> 4;
      cropped[to + 2] = horizontal[here + above + 2] + 2 * horizontal[here + 2] + horizontal[here + below + 2] + 8 >> 4;
      cropped[to + 3] = 255;
    }
  }
  return { width: view.width, height: view.height, data: cropped };
}
