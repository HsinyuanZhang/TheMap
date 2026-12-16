import { MAP_LIGHT } from './map-light';
import { smooth } from './terrain-elevation';
import { noise, toKm, worldHash, type Surface, type WorldModel, type XY } from './world-model';

/** `close` is the zoom at which Manhattan's surveyed blocks take over from the painted ground, fading in over `fade`. */
export const PAINT = { tileSize: 512, bleed: 4, minzoom: 7, maxzoom: 14, close: 13.5, fade: 0.3, cacheBytes: 32 * 1024 * 1024 } as const;
export const SURFACE_COLORS: Record<Surface, readonly [number, number, number]> = {
  sea: [20, 25, 31], wood: [50, 64, 52], farm: [78, 85, 73], meadow: [70, 81, 70], lowdensity: [76, 84, 80],
  lowrise: [84, 90, 95], midrise: [88, 94, 100], highrise: [95, 101, 109], town: [85, 90, 92],
  park: [62, 82, 64], military: [74, 82, 88], airport: [72, 78, 84], foreign: [60, 66, 58], lake: [30, 39, 48], pier: [92, 98, 104],
};
/** Field tones stay close to the farm colour: from a distance farmland is one mottled surface, not a quilt. */
const FIELDS = [[81, 88, 75], [76, 83, 72], [84, 90, 78], [72, 80, 69], [82, 84, 74], [79, 87, 75], [75, 81, 71]];
const OPEN = [70, 78, 66], ARID = [74, 68, 58];
export interface PaintView { west: number; north: number; east: number; south: number; width: number; height: number; buildings?: boolean; pixelRatio?: number; }
export interface Pixels { width: number; height: number; data: Uint8ClampedArray; }
/** One painted pixel per device pixel: the ground is drawn already filtered, so supersampling it buys nothing. */
export function paintPixelRatio(deviceRatio: number): number {
  if (!Number.isFinite(deviceRatio) || deviceRatio <= 0) throw new Error('Invalid paint pixel ratio.');
  return Math.min(4, Math.ceil(deviceRatio));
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
 * Nothing is stamped on top. Streets and field boundaries are area-filtered, so they dissolve into a tone when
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
  for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
    const x = west + (px + 0.5) / (sx * pixelRatio), y = north - (py + 0.5) / (sy * pixelRatio), sample = world.sample(x, y);
    let color: number[], texture = (noise(x * 3, y * 3) - 0.5) * 2;
    const coast = world.coastDistance(x, y);
    if (sample.surface === 'sea') {
      color = blend([...SURFACE_COLORS.sea], [30, 38, 46], 1 - smooth(coast / 4.2));
      color = blend(color, [44, 54, 65], smooth(1 - coast / 0.45) * 0.55);
      texture = (noise(x * 0.28, y * 0.28) - 0.5) * 4;
      color = color.map(v => v * (1 - Math.min(0.1, Math.hypot(x - 19, y - 17.5) / 520)));
    } else {
      const relief = world.reliefContext(x, y, sample.district, coast);
      // The plain under the city is level: only ground with real relief pays for a slope.
      const level = relief.kind === 'city' && !world.hilly(x, y);
      const east = level ? 0 : world.reliefAt(x + step, y, relief), west = level ? 0 : world.reliefAt(x - step, y, relief);
      const up = level ? 0 : world.reliefAt(x, y + step, relief), down = level ? 0 : world.reliefAt(x, y - step, relief);
      const ex = (east - west) * 8 / (step * 2000), ey = (up - down) * 8 / (step * 2000);
      const illumination = (-ex * MAP_LIGHT.east * lightSide - ey * MAP_LIGHT.north * lightSide + lightUp) / Math.hypot(ex, ey, 1);
      let shade = 0.8 + 0.4 * illumination;
      color = [...SURFACE_COLORS[sample.surface]];
      if (sample.surface === 'wood') {
        const mottle = noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy;
        color = blend([42, 54, 44], [62, 78, 61], mottle);
        texture += (noise(x * 19, y * 19) - 0.5) * 4 * smooth((scale - 60) / 80);
      } else if (sample.surface === 'farm' || sample.surface === 'meadow') {
        // Fields run on past the reserve line into the unbuilt edge of town, and close to the border they give
        // out into rough pasture, which is also what lies beyond it.
        const tilled = smooth((relief.border - 0.3) / 2.4);
        color = blend([...SURFACE_COLORS.farm], FIELDS[sample.tone], fields);
        color = blend(color, [58, 68, 56], clamp((0.007 - sample.fieldEdge) / footprint + 0.5) * 0.42 * fields);
        color = blend(blend([...OPEN], ARID, relief.arid * 0.6), color, tilled);
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 5;
      } else if (sample.surface === 'foreign') {
        // The same country as inside the border, a shade dimmer: woods on the hills, pasture below, dry ground to the north.
        color = world.wildAt(x, y) ? blend([42, 54, 44], [62, 78, 61], noise(x * 2.5, y * 2.5) * 0.45 + noise(x * 9, y * 9) * 0.55 * canopy) : blend([...OPEN], ARID, relief.arid);
        color = color.map(v => v * (1 - 0.14 * smooth(relief.border / 2.5)));
        texture += (noise(x * 0.7 + 9, y * 0.7) - 0.5) * 5;
        shade = lerp(shade, 0.72 + 0.5 * illumination, relief.far);
      } else if (sample.surface === 'military') {
        color = blend([68, 76, 81], [84, 92, 98], noise(x * 0.8, y * 0.8) * 0.7 + noise(x * 3.2, y * 3.2) * 0.3);
        const yard = world.streetAt(x, y, 0.3, 0.5);
        color = blend(color, [112, 120, 128], (1 - (1 - stripeCoverage(yard.u, 0.42, 0.012, footprint)) * (1 - stripeCoverage(yard.v, 0.3, 0.012, footprint))) * 0.3 * blocks);
      } else if (sample.surface === 'park') {
        texture += (noise(x * 6, y * 6) - 0.5) * 3 * canopy;
      } else if (['lowdensity', 'lowrise', 'midrise', 'highrise', 'town'].includes(sample.surface)) {
        const suburb = sample.surface === 'lowdensity';
        color = [...SURFACE_COLORS[sample.surface]];
        // A street grid per neighbourhood. Suburban blocks are larger and their lanes fainter.
        const cell = world.streetAt(x, y, sample.angle, sample.quarter), grain = suburb ? 1.55 : 1;
        const lane = suburb ? 0.009 : sample.surface === 'highrise' ? 0.017 : 0.013;
        let streets = 1 - (1 - stripeCoverage(cell.u, cell.w * grain, lane, footprint)) * (1 - stripeCoverage(cell.v, cell.h * grain, lane, footprint));
        streets = Math.max(streets, clamp((lane * 0.5 - sample.quarterEdge) / footprint + 0.5));
        let tone = (worldHash(Math.floor(cell.u / (cell.w * grain)), Math.floor(cell.v / (cell.h * grain)), Math.floor(sample.quarter * 10000)) - 0.5) * (suburb ? 4 : 8) * blocks;
        if (sample.district === 'beverly' && suburb) {
          // On the hillside the lanes follow the contours instead: one every 24 m of climb. The grid survives only on level ground.
          const height = (east + west + up + down) / 4, climb = Math.hypot(east - west, up - down) / (step * 2), steep = smooth((climb - 25) / 50);
          streets = streets * (1 - steep) + stripeCoverage(height + 6 * noise(x * 2.1, y * 2.1), 24, 2.4, Math.max(0.02, climb * footprint)) * steep;
          tone *= 1 - steep;
          texture += (noise(x * 7, y * 7) - 0.5) * 4 * canopy + (noise(x * 1.3 + 5, y * 1.3) - 0.5) * 5;
        }
        color = color.map(v => v + tone + (sample.quarter - 0.5) * 2);
        color = blend(color, color.map(v => v + 38), streets * (suburb ? 0.4 : 0.7) * (0.35 + 0.65 * blocks));
      } else if (sample.surface === 'airport') {
        // An airfield is mostly grass: only the runways, taxiways and apron are paved.
        color = blend([...SURFACE_COLORS.farm], OPEN, 0.6);
        if (sample.part === 'runway') color = [38, 42, 47];
        const airportColors: Record<string, number[]> = { 'airport-apron': [102, 108, 115], 'airport-taxiway': [56, 62, 68], 'airport-pier': [132, 138, 146], 'airport-aircraft': [178, 184, 192] };
        if (airportColors[sample.part]) color = [...airportColors[sample.part]];
        texture += (noise(x * 5, y * 5) - 0.5) * 3;
      }
      color = color.map(v => v * shade);
      if (sample.district !== 'ottoman' && sample.district !== 'east-region') {
        if (coast < 0.1) color = blend(color, [112, 120, 128], (1 - coast / 0.1) * 0.35);
        if (coast < 0.65 / scale) color = blend(color, [138, 146, 154], 0.75);
      }
    }
    const index = (py * width + px) * 4;
    for (let c = 0; c < 3; c++) data[index + c] = color[c] + texture;
    data[index + 3] = 255;
  }
  for (const building of view.buildings === false ? [] : world.airportBuildings) {
    const ring = building.rings[0].map(p => screen(p[0], p[1]));
    brush.polygon(ring.map(p => [p[0] + 2, p[1] + 3]), [22, 26, 30], 0.35);
    brush.polygon(ring, [142, 149, 156]);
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
