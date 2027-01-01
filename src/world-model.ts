import { districtUse, manhattanUse, type BlockUse } from './city-fabric';
import type { Geometry, Position } from 'geojson';
import type { Dataset, MapDatasets } from './dataset-loader';
import { beverlyHeight, smooth } from './terrain-elevation';
import { centralTerrain } from '../data/phase4-config';
import { beverlyHills } from '../data/source';

export type XY = readonly [number, number];
export type Surface = 'sea' | 'wood' | 'farm' | 'meadow' | 'lowdensity' | 'lowrise' | 'midrise' | 'highrise' | 'town' | 'park' | 'military' | 'airport' | 'foreign' | 'lake' | 'pier';
export const KM_X = 111.32 * Math.cos(40 * Math.PI / 180), KM_Y = 110.574;
export const toKm = (p: Position): XY => [(p[0] + 150) * KM_X, (p[1] - 40) * KM_Y];
export const toLngLat = (p: XY): [number, number] => [-150 + p[0] / KM_X, 40 + p[1] / KM_Y];
export function worldHash(x: number, y: number, salt = 0): number {
  let h = Math.imul(x | 0, 0x45d9f3b) ^ Math.imul(y | 0, 0x27d4eb2d) ^ Math.imul(salt, 0x165667b1);
  h = Math.imul(h ^ h >>> 16, 0x7feb352d);
  h = Math.imul(h ^ h >>> 15, 0x846ca68b);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
export function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
  const a = worldHash(i, j) * (1 - u) + worldHash(i + 1, j) * u;
  const b = worldHash(i, j + 1) * (1 - u) + worldHash(i + 1, j + 1) * u;
  return a * (1 - v) + b * v;
}
interface Shape { rings: XY[][]; properties: Record<string, string | number | boolean>; id: number; outline: Outline[]; }
interface Segment { a: XY; b: XY; width: number; }
const cellKey = (x: number, y: number): number => (x + 32768) * 65536 + (y + 32768);
export class SpatialIndex<T> {
  private readonly cells = new Map<number, T[]>();
  constructor(private readonly size: number) {}
  insert(item: T, west: number, south: number, east: number, north: number): void {
    for (let x = Math.floor(west / this.size); x <= Math.floor(east / this.size); x++) {
      for (let y = Math.floor(south / this.size); y <= Math.floor(north / this.size); y++) {
        const key = cellKey(x, y), cell = this.cells.get(key);
        if (cell) cell.push(item); else this.cells.set(key, [item]);
      }
    }
  }
  at(x: number, y: number): readonly T[] { return this.cells.get(cellKey(Math.floor(x / this.size), Math.floor(y / this.size))) ?? NONE; }
}
const NONE: readonly never[] = [];
/** Land outside the eleven districts that have been drawn: open country, painted from climate and relief alone. */
const OUTER_LAND: ReadonlySet<string> = new Set(['ottoman', 'east-region', 'marseille', 'hollywood', 'foreign']);
/** Numbers on a grid without edges, stored in blocks of 32 by 32 so that a filled-in grid costs a few bytes a point instead of a map entry. */
class Lattice<T extends Float64Array | Uint8Array> {
  private readonly chunks = new Map<number, T>();
  private lastKey = NaN;
  private last!: T;
  constructor(private readonly create: () => T) {}
  static index(i: number, j: number): number { return (i & 31) * 32 + (j & 31); }
  chunk(i: number, j: number): T {
    const key = cellKey(i >> 5, j >> 5);
    if (key === this.lastKey) return this.last;
    let values = this.chunks.get(key);
    if (!values) { values = this.create(); this.chunks.set(key, values); }
    this.lastKey = key; this.last = values;
    return values;
  }
}
/**
 * Distance to a set of line segments, capped at `reach`. Exact close to the lines, where it draws edges;
 * further away it is interpolated between lazily measured lattice points, which is all a soft gradient needs.
 */
export class DistanceField {
  private readonly far: SpatialIndex<Segment>;
  private readonly near: SpatialIndex<Segment>;
  private readonly nearReach: number;
  /** Measured distances; NaN where nothing has been measured yet. */
  private readonly nodes = new Lattice(() => new Float64Array(1024).fill(NaN));
  constructor(private readonly reach: number, private readonly lattice: number, private readonly exactWithin: number) {
    this.nearReach = Math.min(reach, exactWithin + lattice * 1.5);
    this.far = new SpatialIndex<Segment>(Math.max(1, reach / 3)); this.near = new SpatialIndex<Segment>(Math.max(0.25, this.nearReach));
  }
  add(a: XY, b: XY): void {
    const segment = { a, b, width: 0 }, west = Math.min(a[0], b[0]), south = Math.min(a[1], b[1]), east = Math.max(a[0], b[0]), north = Math.max(a[1], b[1]);
    this.far.insert(segment, west - this.reach, south - this.reach, east + this.reach, north + this.reach);
    this.near.insert(segment, west - this.nearReach, south - this.nearReach, east + this.nearReach, north + this.nearReach);
  }
  private nearest(index: SpatialIndex<Segment>, x: number, y: number): number {
    let d = this.reach;
    for (const s of index.at(x, y)) { const v = segmentDistance(x, y, s.a, s.b); if (v < d) d = v; }
    return d;
  }
  private node(i: number, j: number): number {
    const values = this.nodes.chunk(i, j), at = Lattice.index(i, j);
    let d = values[at];
    if (Number.isNaN(d)) { d = this.nearest(this.far, i * this.lattice, j * this.lattice); values[at] = d; }
    return d;
  }
  at(x: number, y: number): number {
    const u = x / this.lattice, v = y / this.lattice, i = Math.floor(u), j = Math.floor(v);
    const a = this.node(i, j), b = this.node(i + 1, j), c = this.node(i, j + 1), d = this.node(i + 1, j + 1);
    if (Math.min(a, b, c, d) < this.exactWithin) return this.nearest(this.near, x, y);
    const fu = u - i, fv = v - j;
    return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
  }
}
export function inRing(x: number, y: number, ring: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Answers the same question as `inRing`, but looks only at the edges level with the point: long outlines are cut into strips the first time they are asked about. */
class Outline {
  private readonly west: number; private readonly east: number; private readonly south: number; private readonly north: number;
  private strips: Uint32Array[] | undefined;
  private readonly count: number;
  constructor(private readonly ring: readonly XY[]) {
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
    for (const [x, y] of ring) { if (x < west) west = x; if (x > east) east = x; if (y < south) south = y; if (y > north) north = y; }
    this.west = west; this.east = east; this.south = south; this.north = north;
    this.count = ring.length > 24 && north > south ? Math.min(256, ring.length >> 2) : 0;
  }
  private strip(y: number): number { return Math.max(0, Math.min(this.count - 1, Math.floor((y - this.south) / (this.north - this.south) * this.count))); }
  private cut(): Uint32Array[] {
    const lists: number[][] = Array.from({ length: this.count }, () => []), ring = this.ring;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const from = this.strip(Math.min(ring[i][1], ring[j][1])), to = this.strip(Math.max(ring[i][1], ring[j][1]));
      for (let k = from; k <= to; k++) lists[k].push(i);
    }
    return lists.map(list => Uint32Array.from(list));
  }
  has(x: number, y: number): boolean {
    // The crossing rule leaves out the eastern and northern extremes, so points on them are outside as well.
    if (x < this.west || x >= this.east || y < this.south || y >= this.north) return false;
    if (!this.count) return inRing(x, y, this.ring);
    const strips = this.strips ??= this.cut(), edges = strips[this.strip(y)], ring = this.ring;
    let inside = false;
    for (let k = 0; k < edges.length; k++) {
      const i = edges[k], a = ring[i], b = ring[i ? i - 1 : ring.length - 1];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
}
function contains(s: Shape, x: number, y: number): boolean {
  if (!s.outline[0].has(x, y)) return false;
  for (let i = 1; i < s.outline.length; i++) if (s.outline[i].has(x, y)) return false;
  return true;
}
function shapes(data: Dataset): Shape[] {
  return data.features.flatMap((f, id) => {
    const g = f.geometry;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return [];
    return (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(polygon => {
      const rings = polygon.map(r => r.map(toKm));
      return { rings, properties: f.properties, id, outline: rings.map(ring => new Outline(ring)) };
    });
  });
}
function indexShapes(data: Dataset, size: number): SpatialIndex<Shape> {
  const index = new SpatialIndex<Shape>(size);
  for (const shape of shapes(data)) {
    const points = shape.rings[0];
    index.insert(shape, Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1])));
  }
  return index;
}
export function segmentDistance(x: number, y: number, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
}
function paths(g: Geometry): XY[][] {
  return g.type === 'LineString' ? [g.coordinates.map(toKm)] : g.type === 'MultiLineString' ? g.coordinates.map(r => r.map(toKm)) : [];
}
export interface WorldSample { district: string; surface: Surface; use?: BlockUse; elevation: number; density: number; angle: number; quarter: number; quarterEdge: number; tone: number; field: number; fieldEdge: number; part: string; }
/** Districts whose built-up density is modelled rather than read from block data. */
const URBAN_BASE: Readonly<Record<string, number>> = {
  central: 0.52, 'the-market': 0.5, uptown: 0.44, 'st-germain': 0.4, brooklyn: 0.38, harlem: 0.36, richmond: 0.17,
};
/** Density thresholds: the city thins from towers to open ground as density falls. */
export const DENSITY = { highrise: 0.74, midrise: 0.47, lowrise: 0.22, lowdensity: 0.09 } as const;
interface UrbanBlock { use: BlockUse; seed: number; }
interface Core { x: number; y: number; peak: number; spread: number; }
export interface ReliefContext { kind: 'sea' | 'city' | 'reserve' | 'foreign'; shore: number; border: number; far: number; arid: number; rise: number; range: number; }
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export class WorldModel {
  readonly bounds: readonly [number, number, number, number];
  readonly airportBuildings: readonly Shape[];
  private readonly land;
  private readonly districts;
  private readonly surfaces;
  private readonly parks;
  private readonly blocks;
  private readonly terrain;
  private readonly coast = new DistanceField(5, 0.5, 1.3);
  private readonly woodEdges = new DistanceField(0.65, 0.1, 0);
  private readonly urbanEdges = new DistanceField(2, 0.2, 0.5);
  private readonly border = new DistanceField(12, 0.5, 0.9);
  private readonly cityEdges = new DistanceField(2.5, 0.25, 0.4);
  private readonly baseEdges = new DistanceField(2.5, 0.25, 0.4);
  private readonly mixed = new Set<number>();
  /** For each quarter-kilometre cell without an outline, one more than the place of its district in `names`; 0 where it is not known yet. */
  private readonly uniform = new Lattice(() => new Uint8Array(1024));
  private readonly names: string[] = [];
  private readonly cores: Core[] = [];
  private readonly towns: XY[] = [];
  readonly stadium: XY | undefined;
  private readonly urbanBlocks = new Map<string, UrbanBlock>();
  private readonly airfield: XY | undefined;
  constructor(data: MapDatasets) {
    const vertices = shapes(data.districts).flatMap(s => s.rings[0]);
    this.bounds = vertices.length ? [Math.min(...vertices.map(p => p[0])), Math.min(...vertices.map(p => p[1])), Math.max(...vertices.map(p => p[0])), Math.max(...vertices.map(p => p[1]))] : [0, 0, 0, 0];
    this.land = indexShapes(data.land, 4); this.districts = indexShapes(data.districts, 2);
    // Farm plots are the reserve's default ground, so only the other surfaces need looking up per pixel.
    this.surfaces = indexShapes({ ...data.surface, features: data.surface.features.filter(f => f.properties.kind !== 'farm') }, 0.5); this.parks = indexShapes(data.parks, 1);
    for (const shape of [...shapes(data.districts), ...shapes(data.land)]) for (const ring of shape.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], pieces = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.12));
      for (let k = 0; k < pieces; k++) {
        const x0 = a[0] + (b[0] - a[0]) * k / pieces, y0 = a[1] + (b[1] - a[1]) * k / pieces, x1 = a[0] + (b[0] - a[0]) * (k + 1) / pieces, y1 = a[1] + (b[1] - a[1]) * (k + 1) / pieces;
        for (let cx = Math.floor(Math.min(x0, x1) * 4); cx <= Math.floor(Math.max(x0, x1) * 4); cx++) for (let cy = Math.floor(Math.min(y0, y1) * 4); cy <= Math.floor(Math.max(y0, y1) * 4); cy++) this.mixed.add(cellKey(cx, cy));
      }
    }
    this.blocks = indexShapes(data.blocks, 0.5); this.terrain = indexShapes(data.terrain, 1);
    for (const district of shapes(data.districts).filter(s => s.properties.id === 'beverly')) for (const ring of district.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!length) continue;
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, dx = (b[1] - a[1]) / length * 0.03, dy = (a[0] - b[0]) / length * 0.03;
      if (![this.districtAt(x + dx, y + dy), this.districtAt(x - dx, y - dy)].some(id => ['central', 'harlem'].includes(id))) continue;
      this.urbanEdges.add(a, b);
    }
    for (const wood of shapes(data.surface).filter(s => s.properties.kind === 'wood')) for (const ring of wood.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      this.woodEdges.add(a, b);
    }
    this.airportBuildings = shapes(data.blocks).filter(s => s.properties.zone === 'harlem' && s.rings[0].every(p => this.surfaces.at(p[0], p[1]).some(a => a.properties.kind === 'airport' && contains(a, p[0], p[1]))));
    for (const f of data.boundaries.features.filter(f => f.properties.kind === 'coastline')) for (const path of paths(f.geometry)) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        this.coast.add(a, b);
      }
    }
    for (const land of shapes(data.land)) for (const ring of land.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!length) continue;
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, dx = (b[1] - a[1]) / length * 0.01, dy = (a[0] - b[0]) / length * 0.01;
      if (this.districtAt(x + dx, y + dy) !== 'sea' && this.districtAt(x - dx, y - dy) !== 'sea') {
        // A land border of the territory: relief and ground cover stay continuous across it.
        if (land.properties.kind === 'monaco') this.border.add(a, b);
        continue;
      }
      this.coast.add(a, b);
    }
    for (const f of data.boundaries.features.filter(f => f.properties.kind === 'reserve-city')) for (const path of paths(f.geometry)) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        this.cityEdges.add(a, b);
      }
    }
    // The Fleet Port's ground rolls like the reserve's; it levels out where the base meets the city.
    for (const district of shapes(data.districts).filter(s => s.properties.id === 'fleet-port')) for (const ring of district.rings) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!length) continue;
      const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, dx = (b[1] - a[1]) / length * 0.03, dy = (a[0] - b[0]) / length * 0.03;
      if ([this.districtAt(x + dx, y + dy), this.districtAt(x - dx, y - dy)].some(id => URBAN_BASE[id] !== undefined)) this.baseEdges.add(a, b);
    }
    for (const town of shapes(data.blocks).filter(s => s.properties.kind === 'town')) {
      const ring = town.rings[0];
      this.towns.push([ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length]);
    }
    const airfield = shapes(data.surface).find(s => s.properties.kind === 'airport')?.rings[0];
    this.airfield = airfield && [airfield.reduce((sum, p) => sum + p[0], 0) / airfield.length, airfield.reduce((sum, p) => sum + p[1], 0) / airfield.length];
    // Density peaks where people actually gather: the two commercial cores, every landmark and every metro station.
    const points = (set: Dataset): Array<{ id: string; category: string; at: XY }> => set.features.flatMap(f =>
      f.geometry.type === 'Point' ? [{ id: String(f.properties.id), category: String(f.properties.category ?? ''), at: toKm(f.geometry.coordinates) }] : []);
    this.cores.push({ x: centralTerrain.core[0], y: centralTerrain.core[1], peak: 0.98, spread: 1.9 });
    this.stadium = points(data.pois).find(place => place.id === 'stadium')?.at;
    for (const place of points(data.pois)) {
      const district = this.districtAt(place.at[0], place.at[1]);
      if (URBAN_BASE[district] === undefined || place.category !== '地标') continue;
      const core = district === 'the-market' ? { peak: 0.92, spread: 1.6 } : district === 'richmond' ? { peak: 0.36, spread: 1.1 } : { peak: 0.6, spread: 1 };
      this.cores.push({ x: place.at[0], y: place.at[1], ...core });
    }
    for (const station of points(data.metro_stations)) {
      if (URBAN_BASE[this.districtAt(station.at[0], station.at[1])] !== undefined) this.cores.push({ x: station.at[0], y: station.at[1], peak: 0.55, spread: 1 });
    }
  }
  private lookupDistrict(x: number, y: number): string {
    const d = this.districts.at(x, y).find(s => contains(s, x, y));
    return String(d ? d.properties.id : this.land.at(x, y).find(s => contains(s, x, y))?.properties.kind ?? 'sea');
  }
  /** District, neighbouring land or sea at a point. Quarter-kilometre cells that no outline crosses are answered from a cache. */
  districtAt(x: number, y: number): string {
    const i = Math.floor(x * 4), j = Math.floor(y * 4), key = cellKey(i, j);
    if (this.mixed.has(key)) return this.lookupDistrict(x, y);
    const known = this.uniform.chunk(i, j), at = Lattice.index(i, j);
    if (known[at]) return this.names[known[at] - 1];
    const district = this.lookupDistrict((i + 0.5) / 4, (j + 0.5) / 4);
    let place = this.names.indexOf(district);
    if (place < 0) place = this.names.push(district) - 1;
    known[at] = place + 1;
    return district;
  }
  coastDistance(x: number, y: number): number {
    return this.coast.at(x, y);
  }
  urbanEdgeDistance(x: number, y: number): number {
    return this.urbanEdges.at(x, y);
  }
  /** Distance in km to the territory's land border, capped at 12. */
  borderDistance(x: number, y: number): number {
    return this.border.at(x, y);
  }
  /** Distance in km to the line where the city meets the reserve, capped at 2.5. */
  cityEdgeDistance(x: number, y: number): number {
    return this.cityEdges.at(x, y);
  }
  /**
   * Built-up density from 0 (open ground) to 1 (towers). It peaks at the commercial cores, landmarks and
   * stations, settles to a district's own level in between, and thins out towards the reserve and the airfield.
   */
  densityAt(x: number, y: number, district = this.districtAt(x, y)): number {
    const base = URBAN_BASE[district];
    if (base === undefined) return 0;
    let peak = 0;
    for (const core of this.cores) {
      const d = ((x - core.x) ** 2 + (y - core.y) ** 2) / (2 * core.spread * core.spread);
      if (d < 5) peak = Math.max(peak, core.peak * Math.exp(-d));
    }
    const grain = (noise(x * 0.33 + 11, y * 0.33 + 5) - 0.5) * 0.18 + (noise(x * 1.1 + 3, y * 1.1 + 17) - 0.5) * 0.12 + (noise(x * 2.9 + 7, y * 2.9 + 1) - 0.5) * 0.1;
    const airfield = this.airfield ? 0.4 + 0.6 * smooth((Math.hypot(x - this.airfield[0], y - this.airfield[1]) - 2.9) / 1.5) : 1;
    // Streets stop where the fields start: at its edge the town is built or it is not.
    return this.fringeAt(x, y) > 0.5 ? Math.max(0, Math.min(1, (Math.max(base, peak) + grain) * airfield)) : 0;
  }
  /**
   * How far the built-up area reaches towards the reserve line: 1 well inside the city, falling to nothing where
   * building stops. The edge is not the line itself. It retreats from it by anything up to a couple of kilometres,
   * so the city ends in an irregular fringe of open ground rather than along a surveyed boundary.
   */
  fringeAt(x: number, y: number): number {
    const edge = this.cityEdgeDistance(x, y);
    if (edge >= 2.45) return 1;
    const retreat = 1.7 * smooth((noise(x * 0.27 + 21, y * 0.27 + 9) * 0.8 + noise(x * 0.9 + 4, y * 0.9 + 15) * 0.2 - 0.3) / 0.45);
    return smooth((edge + 0.35 - retreat) / 0.7);
  }
  quarterAt(x: number, y: number, district = this.districtAt(x, y)): { angle: number; id: number; edge: number } {
    let distance = Infinity, second = Infinity, qi = 0, qj = 0;
    const cx = Math.floor(x / 2), cy = Math.floor(y / 2);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) {
      const dx = x - (i + 0.2 + 0.6 * worldHash(i, j, 1)) * 2, dy = y - (j + 0.2 + 0.6 * worldHash(i, j, 2)) * 2;
      const d = dx * dx + dy * dy;
      if (d < distance) { second = distance; distance = d; qi = i; qj = j; }
      else second = Math.min(second, d);
    }
    const id = worldHash(qi, qj, 3);
    const degrees = district === 'central' ? centralTerrain.angleDegrees : district === 'manhattan' ? (y >= 3.55 ? 0 : x < 2.75 ? 24 : 2) : (id - 0.5) * 75;
    return { angle: degrees * Math.PI / 180, id, edge: (Math.sqrt(second) - Math.sqrt(distance)) / 2 };
  }
  streetAt(x: number, y: number, angle: number, quarter: number): { u: number; v: number; w: number; h: number; col: number; row: number; x: number; y: number } {
    const w = 0.21 + quarter * 0.07, h = 0.16 + worldHash(Math.floor(quarter * 100000), 0) * 0.07;
    const c = Math.cos(angle), s = Math.sin(angle), u = x * c + y * s, v = -x * s + y * c;
    const col = Math.floor(u / w), row = Math.floor(v / h), cu = (col + 0.5) * w, cv = (row + 0.5) * h;
    return { u, v, w, h, col, row, x: cu * c - cv * s, y: cu * s + cv * c };
  }
  /**
   * Farmland is laid out in field systems: each neighbourhood of a couple of kilometres ploughs in its own
   * direction, with its own strip width, and the lanes between neighbourhoods read as hedgerows.
   */
  fieldAt(x: number, y: number, q = this.quarterAt(x, y, 'reserve')): { id: number; tone: number; edge: number; u: number; v: number } {
    const system = Math.floor(q.id * 100000), angle = (q.id - 0.5) * 2.4, c = Math.cos(angle), s = Math.sin(angle);
    const h = 0.17 + worldHash(system, 1, 66) * 0.17, w = 0.26 + worldHash(system, 2, 67) * 0.2;
    const u = x * c + y * s + 0.1 * Math.sin((-x * s + y * c) * 0.9 + system), v = -x * s + y * c + 0.08 * Math.sin((x * c + y * s) * 0.7 + system);
    const rb = (r: number): number => (r + (worldHash(r, system, 68) - 0.5) * 0.34) * h;
    let row = Math.floor(v / h);
    if (v < rb(row)) row--; else if (v >= rb(row + 1)) row++;
    const cb = (k: number): number => (k + (worldHash(k, row, 69 + system) - 0.5) * 0.62) * w;
    let col = Math.floor(u / w);
    if (u < cb(col)) col--; else if (u >= cb(col + 1)) col++;
    const id = Math.floor(worldHash(col, row, 70 + system) * 1000000);
    return { id, tone: Math.floor(worldHash(col, row, 71 + system) * 7), edge: Math.max(0, Math.min(v - rb(row), rb(row + 1) - v, u - cb(col), cb(col + 1) - u, q.edge)), u, v };
  }
  /** The use of a whole street block, decided once at its centre so that it never changes halfway across. */
  urbanBlockAt(district: string, quarter: number, col: number, row: number, x: number, y: number): UrbanBlock {
    const key = `${district}:${quarter}:${col}:${row}`;
    let block = this.urbanBlocks.get(key);
    if (!block) {
      const seed = Math.floor(worldHash(col, row, 500 + Math.floor(quarter * 100000)) * 1000000);
      block = { seed, use: districtUse(district, this.densityAt(x, y, district), worldHash(seed, 1, 501), noise(x * 0.42 + 23, y * 0.42 + 6) * 0.8 + noise(x * 1.3 + 2, y * 1.3 + 19) * 0.2) };
      if (this.urbanBlocks.size > 20000) this.urbanBlocks.clear();
      this.urbanBlocks.set(key, block);
    }
    return block;
  }
  private beverlyRidge(x: number, y: number): number {
    const ridge = Math.pow(beverlyHills.reduce((sum, hill) => {
      const dx = (x - hill.center[0]) / hill.sigmaX, dy = (y - hill.center[1]) / hill.sigmaY;
      return sum + Math.pow(hill.peak * Math.exp(-0.5 * (dx * dx + dy * dy)), 4);
    }, 0), 0.25);
    const detail = noise(x * 0.8, y * 0.8) * 0.7 + noise(x * 2.5, y * 2.5) * 0.3 - 0.5;
    return ridge * 0.85 + beverlyHeight(x, y) * 0.15 + detail * 60;
  }
  private forestAt(x: number, y: number, district: string, inside: boolean, height: number): boolean {
    if (district === 'beverly') {
      const threshold = 155 + 60 * noise(x * 1.7, y * 1.7) - (noise(x * 0.68 + 7, y * 0.68) - 0.5) * 190;
      const slope = Math.max(height, this.beverlyRidge(x, y) * 0.82);
      return slope > threshold || inside && (height > 105 || y > 7) && noise(x * 1.2, y * 1.2) > 0.62;
    }
    if (district !== 'reserve') return inside;
    const edge = this.woodEdges.at(x, y);
    const fringe = (noise(x * 0.9, y * 0.9) - 0.5) * 1.0 + (noise(x * 3, y * 3) - 0.5) * 0.2 + (noise(x * 9, y * 9) - 0.5) * 0.06;
    if ((inside ? edge : -edge) + fringe > 0 && noise(x * 0.8 + 40, y * 0.8 + 11) * 0.75 + noise(x * 2.6 + 7, y * 2.6) * 0.25 > 0.27) return true;
    // Beyond the mapped woods there are only copses, and every town keeps an irregular clearing around it.
    return this.wildAt(x, y) && !this.towns.some(town => Math.hypot(x - town[0], y - town[1]) < 0.4 + 0.4 * noise(x * 1.9 + town[0], y * 1.9 + town[1]));
  }
  /** 0 in the green south, 1 in the dry north: the border follows the climate rather than the other way round. */
  aridityAt(x: number, y: number): number {
    // The dry north ends at the eastern sea: the island beyond it is green. Further east the climate line lies a little higher.
    if (y < 33 || x > 133.5) return 0;
    y -= 0.17 * Math.max(0, x - 40);
    // Dry country begins just north of the border and a little way in from the ocean, never along a straight line.
    const inland = (x - 0.4) * 0.72 + (y - 34) * 0.695;
    return smooth((y - 32.4 - 4 * noise(x * 0.021 + 3, y * 0.021 + 7.7) - 4 * noise(x * 0.07, y * 0.07 + 2)) / 8) * smooth((inland - 1 - 6 * noise(x * 0.03 + 9, y * 0.03)) / 7);
  }
  /** The mountains between Monaco and Marseille: 0 off them, 1 along the crest line. They never reach the border itself. */
  rangeAt(x: number, y: number): number {
    if (x < 37.3 || x > 54 || y > 45) return 0;
    const sway = (noise(y * 0.13 + 3, 7.5) - 0.5) * 6 + (noise(y * 0.4, x * 0.2) - 0.5) * 3;
    return smooth((x - 37.4) / 4.5) * smooth((50.8 - 3.2 * smooth((15 - y) / 7) + sway - x) / 5) * smooth((45 - y) / 9);
  }
  /** How built-up the ground round Marseille's harbour is. The city itself is not drawn yet, only where it lies. */
  marseilleAt(x: number, y: number): number {
    const reach = Math.hypot((x - 52.2) / 5.4, (y + 1) / 5.6) + (noise(x * 0.5 + 3, y * 0.5 + 9) - 0.5) * 0.55 + (noise(x * 1.7, y * 1.7) - 0.5) * 0.2;
    return smooth((1 - reach) / 0.1);
  }
  /** How rugged the country beyond the border is: ranges in some places, plains in others. */
  ruggedAt(x: number, y: number): number {
    return 0.22 + 0.78 * smooth((noise(x * 0.034 + 13, y * 0.034 + 41) * 0.7 + noise(x * 0.09, y * 0.09 + 5) * 0.3 - 0.33) / 0.3);
  }
  /**
   * Whether open country is wooded. The same rule holds on both sides of the border, so the landscape carries
   * on across it, and across the reserve line too: rolling noise, denser in the hills near the border, thinner in the dry north.
   */
  wildAt(x: number, y: number): boolean {
    const upland = noise(x * 0.21 + 5, y * 0.21 + 2) * 0.55 + noise(x * 0.62 + 1, y * 0.62 + 8) * 0.3 + noise(x * 1.9, y * 1.9) * 0.1 + noise(x * 5.3, y * 5.3) * 0.05;
    return upland + 0.05 * (1 - smooth(this.borderDistance(x, y) / 6)) > 0.69 + 0.4 * this.aridityAt(x, y);
  }
  elevationAt(x: number, y: number, district = this.districtAt(x, y)): number {
    if (district === 'beverly') return beverlyHeight(x, y);
    if (district === 'reserve') return 8 + 70 * (noise(x * 0.24, y * 0.24) * 0.25 + noise(x * 0.75, y * 0.75) * 0.5 + noise(x * 1.8, y * 1.8) * 0.25);
    const ridge = (f: number): number => {
      const a = noise((x * 0.81 - y * 0.58) * f + 17, (x * 0.58 + y * 0.81) * f);
      const b = noise((x * 0.31 + y * 0.95) * f * 1.8, (-x * 0.95 + y * 0.31) * f * 1.8 + 31);
      return 1 - Math.abs((a * 0.6 + b * 0.4) * 2 - 1);
    };
    if (district === 'ottoman') return 40 + 560 * (ridge(0.23) * 0.5 + ridge(0.6) * 0.3 + ridge(1.5) * 0.14 + ridge(3.1) * 0.06);
    if (OUTER_LAND.has(district)) return 40 + 330 * (noise(x * 0.19, y * 0.19) * 0.5 + ridge(0.4) * 0.3 + ridge(1.1) * 0.15 + ridge(2.5) * 0.05);
    if (district === 'sea') return 0;
    let level = 4;
    if (this.hilly(x, y)) for (const band of this.terrain.at(x, y)) if (contains(band, x, y)) level = Math.max(level, Number(band.properties.level));
    return level;
  }
  /**
   * Relief used only for hill shading. Unlike the mapped elevation it is one continuous surface: the plain under
   * the city, the Beverly hills, the rolling reserve and the ranges beyond the border all run into each other.
   * The context holds everything that changes slowly, so the slope around a pixel costs four cheap evaluations.
   */
  reliefContext(x: number, y: number, district: string, coast = this.coastDistance(x, y)): ReliefContext {
    const border = this.borderDistance(x, y), foreign = OUTER_LAND.has(district);
    return {
      kind: district === 'sea' ? 'sea' : foreign ? 'foreign' : district === 'reserve' || district === 'fleet-port' ? 'reserve' : 'city',
      shore: 0.3 + 0.7 * smooth(coast / 1.6), border, far: smooth(border / 9) * (foreign ? this.ruggedAt(x, y) : 1), arid: this.aridityAt(x, y), range: foreign ? this.rangeAt(x, y) : 0,
      rise: 0.2 + 0.8 * smooth((district === 'fleet-port' ? this.baseEdges.at(x, y) : this.cityEdgeDistance(x, y)) / 2.5),
    };
  }
  /** Whether a point lies in the window where the Beverly hills rise. */
  hilly(x: number, y: number): boolean { return Math.min(x - 14.4, 30.2 - x, y - 1.6, 10.1 - y) > 0; }
  reliefAt(x: number, y: number, context: ReliefContext): number {
    if (context.kind === 'sea') return 0;
    const window = Math.min(x - 14.6, 30 - x, y - 1.8, 9.9 - y);
    const beverly = window > 0 ? this.beverlyRidge(x, y) * smooth(window / 2.4) : 0;
    if (context.kind === 'city') return 8 + beverly * context.shore;
    const rolling = 8 + 70 * (noise(x * 0.24, y * 0.24) * 0.25 + noise(x * 0.75, y * 0.75) * 0.5 + noise(x * 1.8, y * 1.8) * 0.25);
    if (context.kind === 'reserve') return (6 + (rolling - 6) * context.rise + beverly) * context.shore;
    const ridge = (f: number): number => {
      const a = noise((x * 0.81 - y * 0.58) * f + 17, (x * 0.58 + y * 0.81) * f);
      const b = noise((x * 0.31 + y * 0.95) * f * 1.8, (-x * 0.95 + y * 0.31) * f * 1.8 + 31);
      return 1 - Math.abs((a * 0.6 + b * 0.4) * 2 - 1);
    };
    const north = context.arid > 0 ? 40 + 560 * (ridge(0.23) * 0.5 + ridge(0.6) * 0.3 + ridge(1.5) * 0.14 + ridge(3.1) * 0.06) : 0;
    const east = context.arid < 1 ? 40 + 330 * (noise(x * 0.19, y * 0.19) * 0.5 + ridge(0.4) * 0.3 + ridge(1.1) * 0.15 + ridge(2.5) * 0.05) : 0;
    const mountains = context.range > 0 ? context.range * (120 + 1050 * Math.pow(ridge(0.15) * 0.62 + ridge(0.42) * 0.3 + ridge(1.1) * 0.08, 1.6)) : 0;
    return (lerp(rolling, lerp(east, north, context.arid), context.far) + mountains + beverly) * context.shore;
  }
  shadingElevationAt(x: number, y: number, district: string): number {
    return this.reliefAt(x, y, this.reliefContext(x, y, district));
  }
  sample(x: number, y: number): WorldSample {
    const district = this.districtAt(x, y), q = this.quarterAt(x, y, district);
    const candidates = this.surfaces.at(x, y);
    const kinds: string[] = candidates.length ? candidates.filter(s => contains(s, x, y)).map(s => String(s.properties.kind)) : NONE as unknown as string[];
    let field = district === 'reserve' ? this.fieldAt(x, y, q) : { id: 0, tone: 0, edge: 0 };
    const elevation = this.elevationAt(x, y, district);
    const nearby = this.blocks.at(x, y), block = nearby.length ? nearby.find(s => contains(s, x, y)) : undefined;
    let surface: Surface = 'lowrise', density = 0;
    if (district === 'sea') surface = kinds.includes('pier') ? 'pier' : 'sea';
    else if (OUTER_LAND.has(district)) surface = 'foreign';
    else if (kinds.includes('airport')) surface = 'airport';
    else if (kinds.includes('lake')) surface = 'lake';
    else if (this.parks.at(x, y).some(s => contains(s, x, y))) surface = 'park';
    else if (district === 'reserve' && this.towns.some(town => Math.abs(x - town[0]) < 0.43 && Math.hypot(x - town[0], y - town[1]) < 0.29 * (0.55 + 0.9 * noise(x * 2.7 + town[0], y * 2.7 + town[1])))) surface = 'town';
    else if (this.forestAt(x, y, district, kinds.includes('wood'), elevation)) surface = 'wood';
    else if (district === 'reserve') surface = 'farm';
    else if (district === 'beverly') {
      // The city's terraces climb a little way into the foot of the hills before the scattered houses begin.
      const foot = this.urbanEdgeDistance(x, y) < 0.15 + 0.9 * noise(x * 0.9 + 17, y * 0.9 + 4) * smooth((150 - elevation) / 90) * smooth((y - 5) / 2);
      surface = this.fringeAt(x, y) <= 0.5 ? this.wildAt(x, y) ? 'wood' : 'meadow' : foot ? 'lowrise' : 'lowdensity';
    }
    else if (district === 'fleet-port') {
      // The base keeps to the harbour; the rest of its ground is left as cover.
      surface = this.coastDistance(x, y) < 2.3 + 1.8 * noise(x * 0.35 + 2, y * 0.35) ? 'military' : noise(x * 0.6 + 8, y * 0.6 + 3) * 0.7 + noise(x * 2.1, y * 2.1) * 0.3 > 0.52 ? 'wood' : 'meadow';
    }
    else if (block && ['highrise', 'midrise', 'lowrise'].includes(String(block.properties.type))) surface = block.properties.type as Surface;
    else if (URBAN_BASE[district] !== undefined) {
      density = this.densityAt(x, y, district);
      surface = density > DENSITY.highrise ? 'highrise' : density > DENSITY.midrise ? 'midrise' : density > DENSITY.lowrise ? 'lowrise' : density > DENSITY.lowdensity ? 'lowdensity' : 'meadow';
      // Greens are irregular and more generous where the houses are; the commercial cores have none.
      const green = noise(x * 1.7 + 31, y * 1.7 + 13) * 0.75 + noise(x * 5.1, y * 5.1 + 2) * 0.25;
      if (surface !== 'highrise' && surface !== 'meadow' && green > (surface === 'lowdensity' ? 0.75 : surface === 'lowrise' ? 0.82 : 0.86)) surface = 'park';
      // Open ground left at the edge of town is the same country the reserve begins with, copses included.
      if (surface === 'meadow' && this.wildAt(x, y)) surface = 'wood';
    }
    if (surface === 'meadow') field = this.fieldAt(x, y);
    if (surface === 'highrise') density ||= 0.9; else if (surface === 'midrise') density ||= 0.6; else if (surface === 'lowrise' || surface === 'town') density ||= 0.34; else if (surface === 'lowdensity') density ||= 0.14;
    const use = district === 'manhattan' && block?.properties.kind === 'block' && ['highrise', 'midrise', 'lowrise'].includes(surface)
      ? manhattanUse(String(block.properties.block_id), String(block.properties.zone)) : undefined;
    return { district, surface, ...(use ? { use } : {}), elevation, density, angle: q.angle, quarter: q.id, quarterEdge: q.edge,
      tone: field.tone, field: field.id, fieldEdge: field.edge,
      part: ['airport-aircraft', 'airport-pier', 'runway', 'airport-taxiway', 'airport-apron'].find(k => kinds.includes(k)) ?? '' };
  }
}
