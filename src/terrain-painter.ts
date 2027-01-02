import { onSite, portSite, studioLots, themePark } from '../data/hollywood-sites';
import { BLOCK_USES, fabricAt, harbourAt, stadiumAt, studioAt, themeParkAt, villaAt, type Mark } from './city-fabric';
import { MAP_LIGHT } from './map-light';
import { smooth } from './terrain-elevation';
import { noise, toKm, worldHash, type Surface, type WorldModel, type XY } from './world-model';

/** `close` is the zoom at which Manhattan's surveyed blocks take over from the painted ground, fading in over `fade`. */
export const PAINT = { tileSize: 512, bleed: 4, minzoom: 4, maxzoom: 15, close: 13.5, fade: 0.3, cacheBytes: 32 * 1024 * 1024 } as const;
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
  shallows: [184, 221, 248], deep: [131, 187, 234], shore: [246, 241, 224], hedge: [198, 220, 178], pasture: [224, 236, 203], arid: [243, 229, 196], dune: [238, 217, 175], ochre: [226, 201, 163], oasis: [209, 226, 176], rock: [219, 212, 201], snow: [250, 251, 253],
  canopy: [[176, 215, 158], [198, 229, 180]], street: [255, 255, 255], yard: [236, 233, 224], yardLane: [250, 249, 245],
  runway: [203, 200, 220], apron: [221, 219, 235], taxiway: [213, 210, 228], terminal: [200, 196, 221], aircraft: [255, 255, 255], terminalShadow: [150, 146, 176],
} as const;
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
const blend = (a: number[], b: readonly number[], amount: number): number[] => a.map((v, i) => v + (b[i] - v) * amount);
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
  const data = new Uint8ClampedArray(width * height * 4), brush = new Brush(data, width, height, pixelRatio);
  const screen = (x: number, y: number): XY => [(x - west) * sx, (north - y) * sy];
  const lightUp = Math.sin(MAP_LIGHT.altitude * Math.PI / 180), lightSide = Math.cos(MAP_LIGHT.altitude * Math.PI / 180);
  const footprint = 1 / (scale * pixelRatio), step = Math.max(0.03, footprint * 0.75);
  // How much of each kind of fine structure survives at this scale (pixels per kilometre).
  const blocks = smooth((scale - 22) / 40), fields = smooth((scale - 14) / 30), canopy = smooth((scale - 30) / 60);
  const roofs = view.buildings === false ? 0 : smooth((scale - 105) / 65);
  const stadiumAngle = world.stadium ? world.quarterAt(world.stadium[0], world.stadium[1]).angle : 0;
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const x = west + (px + 0.5) / (sx * pixelRatio), y = north - (py + 0.5) / (sy * pixelRatio), sample = world.sample(x, y);
    let color: number[], texture = (noise(x * 3, y * 3) - 0.5) * 1.2;
    const coast = world.coastDistance(x, y);
    if (sample.surface === 'sea') {
      // The water deepens in colour away from every coast, first over the shelf and then over the open ocean.
      color = blend([...SURFACE_COLORS.sea], GROUND.deep, smooth((-world.worldHeightAt(x, y) - 3.5) / 8));
      color = blend(color, GROUND.shallows, Math.max(smooth(1 - coast / 0.9) * 0.8, 0.45 * (1 - coast / 5)));
      texture = (noise(x * 0.28, y * 0.28) - 0.5) * 2;
    } else {
      const relief = world.reliefContext(x, y, sample.district, coast, sample.surface);
      // The plain under the city is level: only ground with real relief pays for a slope.
      const level = relief.kind === 'city' && !world.hilly(x, y);
      const east = level ? 0 : world.reliefAt(x + step, y, relief), west = level ? 0 : world.reliefAt(x - step, y, relief);
      const up = level ? 0 : world.reliefAt(x, y + step, relief), down = level ? 0 : world.reliefAt(x, y - step, relief);
      const ex = (east - west) * 8 / (step * 2000), ey = (up - down) * 8 / (step * 2000);
      const illumination = (-ex * MAP_LIGHT.east * lightSide - ey * MAP_LIGHT.north * lightSide + lightUp) / Math.hypot(ex, ey, 1);
      // Level ground keeps its colour exactly; slopes are only tinted, the way relief is on a light map.
      const built = sample.density > 0 || sample.surface === 'military' || sample.surface === 'airport';
      let shade = Math.max(0.86, Math.min(1.04, 1 + (illumination - lightUp) * (built ? 0.2 : 0.32)));
      color = [...SURFACE_COLORS[sample.surface]];
      if (sample.surface === 'wood') {
        const mottle = noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy;
        color = blend([...GROUND.canopy[0]], GROUND.canopy[1], mottle);
        texture += (noise(x * 19, y * 19) - 0.5) * 3 * smooth((scale - 60) / 80);
      } else if (sample.surface === 'farm' || sample.surface === 'meadow') {
        // Fields run on past the reserve line into the unbuilt edge of town, and close to the border they give
        // out into rough pasture, which is also what lies beyond it.
        const tilled = smooth((relief.border - 0.3) / 2.4);
        color = blend([...SURFACE_COLORS.farm], FIELDS[sample.tone], fields);
        color = blend(color, GROUND.hedge, clamp((0.007 - sample.fieldEdge) / footprint + 0.5) * 0.55 * fields);
        color = blend(blend([...GROUND.pasture], GROUND.arid, relief.arid * 0.6), color, tilled);
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 2.5;
      } else if (sample.surface === 'foreign') {
        // Close to the border the country goes on as it is inside it. Further out climate and height decide: woods and
        // pasture, steppe and sand in the north, rock above the trees and snow on the highest crests.
        const away = smooth((relief.border - 1.5) / 9), dry = relief.arid, height = (east + west + up + down) / 4, patch = noise(x * 0.23 + 3, y * 0.23 + 8), fine = noise(x * 0.33 + 1, y * 0.33 + 6);
        const canopyTone = blend([...GROUND.canopy[0]], GROUND.canopy[1], noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy);
        color = blend([...GROUND.pasture], blend([...GROUND.arid], GROUND.dune, 0.9 * smooth((noise(x * 0.05 + 7, y * 0.05) * 0.7 + patch * 0.3 - 0.35) / 0.35)), dry);
        if (dry) color = blend(color, GROUND.oasis, dry * 0.75 * smooth(1.1 - world.riverDistance(x, y) / 2));
        const slopes = smooth((height - 260) / 500) * (1 - smooth((height - 900) / 420));
        const woods = clamp(world.woodedAt(x, y) * 0.85 + slopes * 0.5 + (fine - 0.5) * 0.5) * (1 - 0.92 * dry);
        color = blend(color, canopyTone, lerp(world.wildAt(x, y) ? 1 : 0, woods, away));
        color = blend(color, SURFACE_COLORS.foreign, 0.3 * smooth(relief.border / 2.5) * (1 - away));
        color = blend(color, dry > 0.5 ? GROUND.ochre : GROUND.rock, 0.9 * away * smooth((height - 780 - 420 * (patch - 0.5)) / 620));
        color = blend(color, GROUND.snow, 0.95 * away * (1 - 0.75 * dry) * smooth((height - 1560 - 520 * (patch - 0.5)) / 420));
        if (sample.district === 'marseille') color = blend(color, SURFACE_COLORS.midrise, 0.95 * world.marseilleAt(x, y));
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 2.5;
        // Out here the relief is real height, so slopes are drawn steeper than they are, but never run into a flat dark tone.
        const sun = illumination - lightUp;
        shade = lerp(shade, sun < 0 ? 1 - 0.33 * Math.tanh(-sun * 1.5) : 1 + 0.07 * Math.tanh(sun * 2.6), relief.far);
      } else if (sample.surface === 'military') {
        color = blend([...SURFACE_COLORS.military], GROUND.yard, noise(x * 0.8, y * 0.8) * 0.7 + noise(x * 3.2, y * 3.2) * 0.3);
        const yard = world.streetAt(x, y, 0.3, 0.5);
        color = blend(color, GROUND.yardLane, (1 - (1 - stripeCoverage(yard.u, 0.42, 0.012, footprint)) * (1 - stripeCoverage(yard.v, 0.3, 0.012, footprint))) * 0.8 * blocks);
      } else if (sample.surface === 'park') {
        texture += (noise(x * 6, y * 6) - 0.5) * 2 * canopy;
      } else if (['lowdensity', 'lowrise', 'midrise', 'highrise', 'town'].includes(sample.surface)) {
        // One street grid per district, whatever the density does within it, so that no block is cut by a change of grid.
        const suburb = sample.district === 'richmond' || ['beverly', 'hollywood'].includes(sample.district) && sample.surface === 'lowdensity';
        color = [...SURFACE_COLORS[sample.surface]];
        // A street grid per neighbourhood. Suburban blocks are larger and their lanes fainter.
        const cell = world.streetAt(x, y, sample.angle, sample.quarter), grain = suburb ? 1.55 : 1;
        // Side streets are 6 to 10 m wide, narrower than the avenues drawn over them.
        const lane = suburb ? 0.006 : sample.surface === 'highrise' ? 0.01 : 0.008;
        let streets = 1 - (1 - stripeCoverage(cell.u, cell.w * grain, lane, footprint)) * (1 - stripeCoverage(cell.v, cell.h * grain, lane, footprint));
        streets = Math.max(streets, clamp((lane * 0.5 - sample.quarterEdge) / footprint + 0.5));
        let tone = (worldHash(Math.floor(cell.u / (cell.w * grain)), Math.floor(cell.v / (cell.h * grain)), Math.floor(sample.quarter * 10000)) - 0.5) * (suburb ? 3 : 6) * blocks;
        if (suburb && sample.district !== 'richmond') {
          // On the hillside the lanes follow the contours instead: one every 24 m of climb. The grid survives only on level ground.
          const height = (east + west + up + down) / 4, climb = Math.hypot(east - west, up - down) / (step * 2), steep = smooth((climb - 25) / 50);
          streets = streets * (1 - steep) + stripeCoverage(height + 6 * noise(x * 2.1, y * 2.1), 24, 2.8, Math.max(0.02, climb * footprint)) * steep;
          tone *= 1 - steep;
          texture += (noise(x * 7, y * 7) - 0.5) * 2 * canopy + (noise(x * 1.3 + 5, y * 1.3) - 0.5) * 3;
        }
        const hillside = suburb && sample.district !== 'richmond', w = cell.w * grain, h = cell.h * grain;
        const col = Math.floor(cell.u / w), row = Math.floor(cell.v / h), c = Math.cos(sample.angle), s = Math.sin(sample.angle), cu = (col + 0.5) * w, cv = (row + 0.5) * h;
        const plan = hillside ? undefined : sample.use ? { use: sample.use, seed: 0 } : sample.district === 'manhattan' ? undefined
          : world.urbanBlockAt(sample.district, sample.quarter, col, row, cu * c - cv * s, cu * s + cv * c);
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
        const clear = roofs * (hillside ? 1 : clamp((sample.quarterEdge - lane) / footprint + 0.5));
        for (const mark of marks) color = blend(color, mark.color, mark.cover * clear);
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
      const stadium = world.stadium;
      if (stadium && Math.abs(x - stadium[0]) < 0.3 && Math.abs(y - stadium[1]) < 0.3) {
        const c = Math.cos(stadiumAngle), s = Math.sin(stadiumAngle), dx = x - stadium[0], dy = y - stadium[1];
        for (const mark of stadiumAt(dx * c + dy * s, -dx * s + dy * c, footprint)) color = blend(color, mark.color, mark.cover);
      }
      color = color.map(v => v * shade);
      // The Beverly shore is one long beach.
      if (coast < 0.05 && sample.district === 'beverly') color = blend(color, [249, 238, 208], 0.95 * smooth((0.05 - coast) / 0.012));
      // A pale strand where open country meets the sea; the built-up shore and the neighbours' coasts have none.
      if (coast < 0.09 && (sample.surface === 'farm' || sample.surface === 'wood' || sample.surface === 'meadow')) color = blend(color, GROUND.shore, (1 - coast / 0.09) * 0.7);
    }
    const index = (py * width + px) * 4;
    for (let c = 0; c < 3; c++) data[index + c] = color[c] + texture;
    data[index + 3] = 255;
  }
  for (const building of view.buildings === false ? [] : world.airportBuildings) {
    const ring = building.rings[0].map(p => screen(p[0], p[1]));
    brush.polygon(ring.map(p => [p[0] + 1.5, p[1] + 2]), GROUND.terminalShadow, 0.3);
    brush.polygon(ring, GROUND.terminal);
  }
  const horizontal = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++) {
    const i = (y * width + x) * 4 + c;
    horizontal[i] = (data[(y * width + Math.max(0, x - 1)) * 4 + c] + 2 * data[i] + data[(y * width + Math.min(width - 1, x + 1)) * 4 + c]) / 4;
  }
  const cropped = new Uint8ClampedArray(view.width * view.height * 4);
  for (let y = 0; y < view.height; y++) for (let x = 0; x < view.width; x++) for (let c = 0; c < 4; c++) {
    const px = x + bleed, py = y + bleed;
    cropped[(y * view.width + x) * 4 + c] = (horizontal[(Math.max(0, py - 1) * width + px) * 4 + c] + 2 * horizontal[(py * width + px) * 4 + c] + horizontal[(Math.min(height - 1, py + 1) * width + px) * 4 + c]) / 4;
  }
  return { width: view.width, height: view.height, data: cropped };
}
