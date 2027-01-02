import { portQuay } from '../data/hollywood-sites';
import { monacoStation } from '../data/stations-main';
import { crescentGap, stadiumReach, type Stadium } from '../data/stadiums';

/**
 * What a city block is used for, and the buildings that stand on it seen from above.
 *
 * Each district has its own mix: offices and a few apartment towers in Manhattan and the Central district, old
 * terraces around courtyards and garden squares in Uptown and Saint-Germain, detached villas with pools on the
 * Beverly hillside, crowded rows and patches of industry in Harlem and Brooklyn. From a distance only the block's ground colour is left of it.
 */
export type BlockUse = 'office' | 'apartment' | 'market' | 'terrace' | 'square' | 'row' | 'works' | 'vacant' | 'house' | 'villa';
type RGB = readonly [number, number, number];
export interface UseStyle { ground: RGB; building: RGB; }
export const BLOCK_USES: Readonly<Record<BlockUse, UseStyle>> = {
  office: { ground: [244, 235, 218], building: [234, 222, 201] },
  apartment: { ground: [229, 228, 238], building: [203, 201, 221] },
  market: { ground: [245, 230, 214], building: [230, 206, 183] },
  terrace: { ground: [240, 230, 226], building: [222, 204, 199] },
  square: { ground: [204, 234, 186], building: [204, 234, 186] },
  row: { ground: [236, 231, 221], building: [218, 209, 193] },
  works: { ground: [222, 224, 228], building: [198, 202, 210] },
  vacant: { ground: [241, 235, 214], building: [226, 217, 192] },
  house: { ground: [238, 237, 227], building: [217, 212, 200] },
  villa: { ground: [227, 239, 208], building: [250, 248, 243] },
};
export const FABRIC = { lawn: [207, 232, 189] as RGB, garden: [218, 235, 202] as RGB, path: [247, 243, 232] as RGB, pool: [118, 199, 236] as RGB, edge: 0.9 } as const;

/**
 * The use of a block outside Manhattan, from its district, how built-up it is, a random number
 * of its own, and `industry`, a slowly varying 0..1 field that gathers the works into quarters. */
export function districtUse(district: string, density: number, pick: number, industry = 0): BlockUse {
  switch (district) {
    case 'central': return pick < (density > 0.5 ? 0.84 : 0.72) ? 'office' : 'apartment';
    case 'the-market': return pick < 0.66 ? 'market' : 'row';
    case 'uptown': case 'st-germain': return pick < 0.075 ? 'square' : 'terrace';
    case 'beverly': return 'house';
    case 'harlem': case 'brooklyn': return industry > (district === 'brooklyn' ? 0.68 : 0.57) && pick < 0.88 ? 'works' : 'row';
    // Still filling up: works in one part, houses in another, and staked-out empty lots in between.
    case 'richmond': return industry > 0.63 ? (pick < 0.7 ? 'works' : 'vacant') : pick < (industry < 0.45 ? 0.75 : 0.25) ? 'vacant' : 'house';
    // Shops and offices where it is dense, and round them streets of small houses with some apartment blocks.
    case 'hollywood': return density > 0.5 ? (pick < 0.45 ? 'market' : pick < 0.86 ? 'office' : 'apartment') : pick < 0.05 ? 'square' : pick < 0.24 ? 'apartment' : pick < 0.62 ? 'house' : 'row';
    case 'reserve': return 'house';
    default: return 'row';
  }
}
function textHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ hash >>> 15, 2246822519);
  return ((hash ^ hash >>> 13) >>> 0) / 4294967296;
}
/** Manhattan's blocks are surveyed one by one: offices and shops, with some apartment towers, more of them uptown on the grid. */
export function manhattanUse(blockId: string, zone: string): BlockUse {
  return textHash(blockId) < (zone === 'grid' ? 0.18 : zone === 'financial' ? 0.07 : 0.13) ? 'apartment' : 'office';
}

/** A colour laid over the block's ground, and how much of the pixel it covers. */
export interface Mark { color: RGB; cover: number; }
export interface Plot { u: number; v: number; w: number; h: number; random: (salt: number) => number; pixel: number; }
const clamp = (n: number): number => Math.max(0, Math.min(1, n));
/** Distance from a point to the edge of a box, positive inside. */
const box = (u: number, v: number, u0: number, v0: number, u1: number, v1: number): number => Math.min(u - u0, u1 - u, v - v0, v1 - v);

/** What covers one point of a block. Lengths are kilometres, measured from the block's corner. */
export function fabricAt(use: BlockUse, plot: Plot): Mark[] {
  const { u, v, w, h, random, pixel } = plot, style = BLOCK_USES[use], marks: Mark[] = [];
  const edge = style.building.map(c => c * FABRIC.edge) as unknown as RGB;
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  // A footprint with a darker rim, so that neighbouring roofs stay apart.
  const roof = (inside: number, color: RGB = style.building): void => { add(edge, inside); add(color, inside - Math.max(0.0012, pixel * 0.7)); };
  if (use === 'office') {
    const count = random(1) < 0.35 ? 1 : random(1) < 0.8 ? 2 : 3, lot = w / count, i = Math.min(count - 1, Math.floor(u / lot)), a = i * lot, gap = 0.0045;
    if (count > 1 && random(20 + i) < 0.14) { add(FABRIC.path, box(u, v, a + gap, gap, a + lot - gap, h - gap)); add(FABRIC.lawn, box(u, v, a + lot * 0.25, h * 0.25, a + lot * 0.75, h * 0.75)); return marks; }
    roof(box(u, v, a + gap, gap, a + lot - gap, h - gap));
    // The tower stands back from the edge of its podium.
    const sx = lot * (0.2 + random(30 + i) * 0.1), sy = h * (0.18 + random(40 + i) * 0.14), shift = (random(50 + i) - 0.5) * h * 0.14;
    roof(box(u, v, a + sx, sy + shift, a + lot - sx, h - sy + shift), [222, 206, 180]);
  } else if (use === 'apartment') {
    add(FABRIC.lawn, box(u, v, 0.005, 0.005, w - 0.005, h - 0.005), 0.8);
    const slabs = random(1) < 0.5, count = slabs ? 3 : 2, lot = w / count, i = Math.min(count - 1, Math.floor(u / lot)), c = (i + 0.5) * lot;
    if (slabs) roof(box(u, v, c - 0.0085, h * (i % 2 ? 0.12 : 0.24), c + 0.0085, h * (i % 2 ? 0.76 : 0.88)));
    else for (const r of [0.28, 0.72]) roof(box(u, v, c - 0.0155, h * r - 0.0155, c + 0.0155, h * r + 0.0155));
  } else if (use === 'terrace') {
    // One continuous row of houses around the block, a shared garden inside, sometimes a wing across it.
    if (random(6) < 0.12) {
      // Here and there a detached mansion in its own garden breaks the row.
      add(FABRIC.garden, box(u, v, 0.004, 0.004, w - 0.004, h - 0.004));
      roof(Math.max(box(u, v, w * 0.26, h * 0.52, w * 0.74, h * 0.72), box(u, v, w * 0.26, h * 0.3, w * 0.26 + 0.016, h * 0.72), box(u, v, w * 0.74 - 0.016, h * 0.3, w * 0.74, h * 0.72)));
      return marks;
    }
    const depth = 0.016 + random(1) * 0.005, outer = box(u, v, 0.003, 0.003, w - 0.003, h - 0.003);
    if (random(2) < 0.72) add(FABRIC.garden, outer - depth);
    const wing = random(3) < 0.55 ? w * (0.4 + random(4) * 0.2) : -1;
    const ring = Math.min(outer, depth - outer), across = wing < 0 ? -1 : Math.min(outer, 0.007 - Math.abs(u - wing));
    const passage = Math.abs(u - w * (0.2 + 0.6 * random(5))) - 0.0028;
    roof(Math.max(v < h / 2 ? Math.min(ring, passage) : ring, across));
  } else if (use === 'square') {
    const du = u - w / 2, dv = v - h / 2, ring = box(u, v, 0.012, 0.012, w - 0.012, h - 0.012);
    add(FABRIC.path, Math.min(ring, 0.0045 - ring)); add(FABRIC.path, Math.min(ring, 0.002 - Math.abs(du * h - dv * w) / Math.hypot(w, h))); add(FABRIC.path, Math.min(ring, 0.002 - Math.abs(du * h + dv * w) / Math.hypot(w, h)));
    add(FABRIC.path, 0.016 - Math.hypot(du, dv)); add(FABRIC.pool, 0.008 - Math.hypot(du, dv));
  } else if (use === 'market') {
    // Deep commercial buildings, cut through by an arcade in each direction.
    const outer = box(u, v, 0.003, 0.003, w - 0.003, h - 0.003), cu = w * (0.32 + random(1) * 0.36), cv = h * (0.35 + random(2) * 0.3);
    roof(Math.min(outer, Math.abs(u - cu) - 0.0035, Math.abs(v - cv) - 0.0035));
    add(FABRIC.path, Math.min(0.013 - Math.abs(u - cu), 0.011 - Math.abs(v - cv)));
  } else if (use === 'row') {
    // Narrow houses packed along both sides of the block, with sheds filling most of the yards behind them.
    const lot = 0.026, i = Math.floor(u / lot), near = v < h / 2, d = near ? v : h - v, k = 60 + i * 4 + (near ? 0 : 1);
    const u0 = Math.max(0.004, i * lot + 0.0008), u1 = Math.min((i + 1) * lot - 0.0008, w - 0.004);
    if (u1 - u0 > 0.008) {
      roof(box(u, d, u0, 0.0035, u1, 0.0035 + 0.022 + random(k) * 0.008));
      if (random(k + 2) < 0.6) roof(box(u, d, u0 + 0.004 * random(k), h / 2 - 0.022, u1, h / 2 - 0.006));
    }
  } else if (use === 'works') {
    // Long sheds with ridged roofs, and a yard with a pair of tanks.
    const count = random(1) < 0.4 ? 1 : 2, split = count === 1 ? h : h * (0.42 + random(2) * 0.16), upper = count === 2 && v > split, v0 = upper ? split + 0.004 : 0.006, v1 = upper || count === 1 ? h - 0.006 : split - 0.004;
    if (random(8) < 0.24) {
      // The old factories have closed: a shell with half its roof gone, and scrub in the yard.
      add(FABRIC.garden, box(u, v, 0.006, 0.006, w - 0.006, h - 0.006), 0.55);
      const shell = box(u, v, w * 0.14, h * 0.16, w * 0.8, h * 0.8);
      add([186, 187, 190], Math.min(shell, 0.004 - shell)); add([206, 206, 207], Math.min(shell, w * (0.35 + random(9) * 0.2) - u));
      return marks;
    }
    const yard = random(upper ? 4 : 3) < 0.55 ? 0.05 + random(5) * 0.03 : 0, shed = box(u, v, 0.006, v0, w - 0.006 - yard, v1);
    roof(shed);
    const ridge = 0.021, along = Math.abs(u / ridge - Math.floor(u / ridge) - 0.5) * ridge;
    add([184, 189, 199], Math.min(shed - 0.002, 0.0012 - along), 0.8);
    if (yard) for (const t of [0.3, 0.7]) roof(0.0105 - Math.hypot(u - (w - 0.006 - yard / 2), v - (v0 + (v1 - v0) * t)), [210, 214, 221]);
  } else if (use === 'vacant') {
    // Bare ground with scrub on it; on some lots the first tracks have been cut, on a few the first house stands.
    const lot = box(u, v, 0.006, 0.006, w - 0.006, h - 0.006);
    for (let i = 0; i < 3; i++) add(FABRIC.garden, Math.min(lot, 0.012 + random(6 + i) * 0.022 - Math.hypot(u - w * (0.2 + 0.6 * random(10 + i)), (v - h * (0.2 + 0.6 * random(14 + i))) * 1.4)), 0.8);
    if (random(1) < 0.45) add(FABRIC.path, Math.min(lot, 0.0022 - Math.abs(v - h * 0.5)));
    if (random(2) < 0.2) roof(box(u, v, w * 0.3, h * 0.62, w * 0.3 + 0.014, h * 0.62 + 0.011));
  } else if (use === 'house') {
    add(FABRIC.garden, box(u, v, 0.004, 0.004, w - 0.004, h - 0.004), 0.7);
    const rows = Math.max(2, Math.floor(h / 0.05)), lh = h / rows, lots = Math.max(2, Math.floor(w / 0.036)), lw = w / lots;
    const i = Math.min(lots - 1, Math.floor(u / lw)), j = Math.min(rows - 1, Math.floor(v / lh)), k = 70 + i * 13 + j * 101;
    if (random(k) < 0.88) {
      const cx = (i + 0.5 + (random(k + 1) - 0.5) * 0.25) * lw, cy = (j + 0.5 + (random(k + 2) - 0.5) * 0.3) * lh, a = 0.0055 + random(k + 3) * 0.003, b = 0.0045 + random(k + 4) * 0.0025;
      roof(box(u, v, cx - a, cy - b, cx + a, cy + b));
    }
  }
  return marks;
}

/** Monaco station from above: three ribbed glass vaults over the tracks, platforms running out at both ends, and the square in front. `a` runs along the tracks. */
export function railStationAt(a: number, b: number, pixel: number): Mark[] {
  const marks: Mark[] = [], { width, depth, hall } = monacoStation;
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  const ground = box(a, b, -width / 2, -depth / 2, width / 2, depth / 2), throat = box(a, b, -width / 2, -hall / 2, width / 2, hall / 2), shed = box(a, b, -width / 2 + 0.05, -hall / 2, width / 2 - 0.05, hall / 2);
  add([246, 240, 228], ground); add([250, 250, 250], Math.min(ground, 0.004 - Math.abs(Math.abs(a) - 0.16))); add([150, 205, 134], Math.min(ground - 0.004, 0.008 - Math.hypot((a / 0.032 - Math.round(a / 0.032)) * 0.032, b - 0.122)));
  const lane = hall / 8, track = Math.abs(b / lane - Math.floor(b / lane) - 0.5) * lane;
  add([216, 212, 206], throat); add([244, 243, 240], Math.min(throat, track - 0.0062)); add([128, 132, 146], Math.min(throat, 0.0016 - track));
  const vault = hall / 3, across = (b + hall / 2) / vault, edge = Math.min(across - Math.floor(across), 1 - across + Math.floor(across)) * vault;
  add([128, 146, 168], shed); add([196, 218, 232], Math.min(shed - 0.003, edge - 0.002)); add([222, 236, 244], Math.min(shed - 0.003, edge - 0.014)); add([244, 250, 252], Math.min(shed - 0.003, 0.001 - Math.abs(a / 0.02 - Math.round(a / 0.02)) * 0.02));
  const front = box(a, b, -0.07, hall / 2, 0.07, hall / 2 + 0.026); add([176, 130, 104], front); add([214, 172, 142], front - 0.003); add([150, 104, 82], box(a, b, 0.07, hall / 2, 0.084, hall / 2 + 0.014));
  return marks;
}
/** The four stadiums seen from above: the grounds, the roof, a strip of seats in the club's colour, and the pitch. `a` and `b` are km along the stadium's own axes. */
export function stadiumAt(stadium: Stadium, a: number, b: number, random: (i: number, j: number, salt: number) => number, pixel: number): Mark[] {
  const marks: Mark[] = [], { shape, rx, ry, width, depth, roof, front } = stadium, size = Math.min(rx, ry);
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  const reach = stadiumReach(stadium, a, b), turn = Math.atan2(b / ry, a / rx) / (Math.PI * 2) + 0.5;
  // Distance to the nearest of `count` spokes, in km, and which sector a point lies in.
  const spoke = (count: number, shift = 0): number => { const t = turn * count + shift; return Math.abs(t - Math.round(t)) / count * Math.PI * 2 * Math.sqrt(a * a + b * b); };
  const tree = (spacing: number, size: number, share: number, where: number, salt: number): void => {
    const i = Math.floor(a / spacing), j = Math.floor(b / spacing);
    if (random(i, j, salt) < share) { const x = (i + 0.3 + 0.4 * random(i, j, salt + 1)) * spacing, y = (j + 0.3 + 0.4 * random(i, j, salt + 2)) * spacing; add([150, 205, 134], Math.min(where, size - Math.sqrt((a - x) ** 2 + (b - y) ** 2))); }
  };
  const field = (x: number, y: number, hx: number, hy: number): void => { const d = box(a, b, x - hx, y - hy, x + hx, y + hy); add([146, 210, 128], d); add([255, 255, 255], Math.min(d, 0.0011 - Math.abs(d - 0.004))); add([255, 255, 255], Math.min(d - 0.004, 0.0008 - Math.abs(a - x))); };
  const cars = (x0: number, y0: number, x1: number, y1: number): void => {
    const d = box(a, b, x0, y0, x1, y1), i = Math.floor(a / 0.0062), j = Math.floor(b / 0.021); add([222, 222, 228], d);
    if (random(i, j, 971) < 0.7) add(([[168, 180, 200], [214, 140, 128], [246, 246, 248], [132, 146, 172]] as const)[Math.floor(random(i, j, 972) * 4)]!, Math.min(d - 0.003, 0.0022 - Math.abs(a - (i + 0.5) * 0.0062), 0.0046 - Math.abs(b - (j + 0.5) * 0.021)));
  };
  let seats: RGB, top: RGB, rib: RGB, ribs: number;
  if (shape === 'crown') {
    const out = Math.sqrt(a * a + b * b), plaza = width / 2 - out;
    add([246, 232, 214], plaza); add([240, 206, 178], Math.min(plaza, 0.011 - spoke(12, 0.5))); add([250, 244, 234], Math.min(plaza - 0.012, 0.006 - Math.abs(out - 0.262)));
    tree(0.034, 0.0095, 0.75, Math.min(plaza - 0.008, out - 0.285, spoke(12, 0.5) - 0.016), 961);
    seats = [214, 102, 88]; top = Math.floor(turn * 12 + 0.5) % 2 ? [246, 176, 150] : [255, 250, 244]; rib = [226, 196, 150]; ribs = 12;
  } else if (shape === 'square') {
    add(FABRIC.path, (1 - Math.hypot(a / (width / 2), b / (depth / 2))) * depth / 2);
    seats = [206, 92, 150]; top = [238, 240, 246]; rib = [214, 218, 230]; ribs = 28;
  } else if (shape === 'crescents') {
    const out = Math.sqrt((a / (width / 2)) ** 2 + (b / (depth / 2)) ** 2), park = (1 - out) * depth / 2;
    add([196, 232, 176], park);
    const lake = (1 - Math.hypot((a + 0.43) / 0.1, (b - 0.02) / 0.15)) * 0.1 + 0.012 * Math.sin(5 * Math.atan2(b, a + 0.43)), walk = Math.min(Math.abs(out - 0.84) * depth / 2, Math.abs(b - 0.05 * Math.sin(a * 11)), spoke(4, 0.5));
    tree(0.04, 0.015, 0.62, Math.min(park - 0.012, walk - 0.014, reach * size - size * 1.28, -lake - 0.008), 965);
    add([250, 246, 232], Math.min(park, 0.0052 - walk)); add([250, 240, 214], Math.min(park, lake + 0.006)); add([160, 207, 244], Math.min(park, lake));
    add([246, 240, 226], (1.16 - reach) * size);
    seats = [196, 78, 84]; top = [250, 250, 252]; rib = [208, 84, 90]; ribs = 24;
  } else {
    const grounds = box(a, b, -width / 2, -depth / 2, width / 2, depth / 2);
    add([212, 234, 196], grounds); add([240, 240, 244], (1.22 - reach) * size); add([240, 240, 244], Math.min(grounds, 0.007 - Math.abs(b)));
    if (a < -0.22) { field(-0.3, 0.125, 0.05, 0.078); field(-0.42, 0.125, 0.05, 0.078); cars(-0.5, -0.215, -0.245, -0.03); }
    if (a > 0.22) { field(0.3, -0.125, 0.05, 0.078); field(0.42, -0.125, 0.05, 0.078); const hall = box(a, b, 0.25, 0.05, 0.36, 0.19); add([132, 166, 204], hall); add([204, 222, 242], hall - 0.004); add([176, 200, 228], Math.min(hall - 0.004, 0.0015 - Math.abs((a / 0.0275 - Math.round(a / 0.0275)) * 0.0275))); cars(0.385, 0.05, 0.5, 0.215); }
    tree(0.03, 0.0095, 0.8, Math.min(grounds - 0.004, 0.02 - grounds), 968);
    seats = [88, 132, 196]; top = [214, 230, 248]; rib = [255, 255, 255]; ribs = 16;
  }
  // Roof, seats and turf. The crescents stop short of the ends.
  const sides = shape === 'crescents' ? Math.abs(b) - crescentGap * ry : Infinity, wall = Math.min((1 - reach) * size, sides), turf: RGB = [150, 212, 132];
  add([150, 163, 186], wall); add(top, wall - 0.003); add(rib, Math.min(wall - 0.003, 0.0013 - spoke(ribs, shape === 'crown' ? 0.5 : 0)));
  if (shape === 'square') { add([226, 96, 166], Math.min(wall - 0.002, 0.0035 - Math.abs(wall - 0.006))); for (const x of [-1, 1]) for (const y of [-1, 1]) add([120, 132, 158], 0.006 - Math.hypot(a - x * rx * 0.99, b - y * ry * 0.99)); }
  const open = (roof - reach) * size;
  add([128, 140, 164], Math.min(open + 0.0025, sides)); add(seats, Math.min(open, sides)); add([255, 255, 255], Math.min(open, sides, 0.0008 - Math.abs(reach - (roof + front) / 2) * size));
  const bowl = (front - reach) * size;
  if (shape === 'octagon') { const track = (1 - Math.sqrt((Math.max(Math.abs(a) - 0.036, 0) / 0.046) ** 2 + (b / 0.046) ** 2)) * 0.046 * 1; add(turf, bowl); add([222, 142, 112], track + 0.012); add([250, 226, 212], Math.min(track + 0.012, 0.0006 - Math.abs(track + 0.006))); add(turf, track); }
  else { add([236, 238, 240], bowl); add(turf, bowl - 0.003); }
  const halfLength = shape === 'octagon' ? 0.045 : 0.0525, halfWidth = shape === 'octagon' ? 0.029 : 0.034, pitch = box(a, b, -halfLength, -halfWidth, halfLength, halfWidth), stripe = Math.floor((a + halfLength) / (halfLength / 5)) & 1;
  add(stripe ? [128, 199, 112] : [140, 208, 123], pitch); add([255, 255, 255], Math.min(pitch, 0.0014 - pitch)); add([255, 255, 255], Math.min(pitch, 0.0008 - Math.abs(a)));
  add([255, 255, 255], 0.0008 - Math.abs(Math.hypot(a, b) - 0.00915));
  const area = box(Math.abs(a), b, halfLength - 0.0165, -0.02, halfLength + 1, 0.02); add([255, 255, 255], Math.min(pitch, 0.0007 - Math.abs(area)));
  return marks;
}

const hypot = Math.hypot;
/** The ground colours of the theme park's quarters, one after the other round the middle. */
const QUARTERS: readonly RGB[] = [[250, 219, 222], [252, 236, 200], [205, 236, 226], [224, 217, 245], [214, 236, 204], [250, 224, 204], [207, 228, 247]];
const ROOFS: readonly RGB[] = [[240, 170, 176], [246, 205, 130], [134, 204, 190], [182, 168, 226], [160, 208, 142], [242, 178, 138], [142, 188, 232]];
/** The theme park seen from above, in the manner of its own map: a round square in the middle, coloured quarters about it, a lagoon with an island and a railway all the way round. `a` and `b` are km from the middle; `rx` and `ry` half its size. */
export function themeParkAt(a: number, b: number, rx: number, ry: number, random: (i: number, j: number, salt: number) => number, pixel: number): Mark[] {
  const marks: Mark[] = [], small = Math.min(rx, ry);
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  const radius = hypot(a / rx, b / ry), turn = (Math.atan2(b / ry, a / rx) / (Math.PI * 2) + 1.04 + 0.035 * Math.sin(radius * 6.5 + 0.6)) % 1, edge = (1 - radius) * small;
  add([190, 224, 172], edge);
  if (edge < 0) {
    // Between the oval and the sea: a paved waterfront with rows of trees.
    marks.push({ color: [255, 250, 238], cover: 1 });
    const size = 0.16, i = Math.floor(a / size), u = a - (i + 0.5) * size, j = Math.floor(b / 0.09), v = b - (j + 0.5) * 0.09;
    if (random(i, j, 917) < 0.8) add([150, 208, 138], 0.014 - hypot(u, v));
    return marks;
  }
  // Quarters, parted by avenues from the middle outwards.
  const sector = turn * QUARTERS.length, index = Math.floor(sector) % QUARTERS.length, off = Math.min(sector - Math.floor(sector), Math.ceil(sector) - sector || 0) / QUARTERS.length * Math.PI * 2 * radius * small;
  const quarter = Math.min((0.84 - radius) * small, (radius - 0.17) * small);
  add(QUARTERS[index]!, quarter);
  // Halls and rides: larger towards the outside, each quarter with roofs of its own colour.
  const size = 0.115, i = Math.floor(a / size), j = Math.floor(b / size), cx = (i + 0.5) * size, cy = (j + 0.5) * size, cr = hypot(cx / rx, cy / ry), pick = random(i, j, 911);
  if (cr > 0.24 && cr < 0.8 && pick < 0.66) {
    const u = a - cx, v = b - cy, w = 0.02 + random(i, j, 912) * 0.027, h = 0.018 + random(i, j, 913) * 0.024;
    const ring = pick < 0.13 ? 0.03 - hypot(u, v) : Math.min(w - Math.abs(u), h - Math.abs(v));
    const inside = Math.min(ring, quarter - 0.01, off - 0.022);
    add([255, 255, 255], inside); add(ROOFS[index]!, inside - 0.0035);
    if (pick < 0.13) for (const r of [0.012]) add([255, 255, 255], Math.min(inside, 0.002 - Math.abs(hypot(u, v) - r)));
  } else if (cr < 0.95 && random(i, j, 914) < 0.7) add([168, 212, 148], Math.min(0.012 + random(i, j, 915) * 0.014 - hypot(a - cx, b - cy), edge), 0.9);
  // Avenues, the promenade round the quarters and the square in the middle.
  add([255, 250, 238], Math.min(0.015 - off, quarter + 0.02));
  add([255, 250, 238], 0.02 - Math.abs(radius - 0.55) * small);
  add([255, 250, 238], (0.19 - radius) * small); add([196, 230, 178], (0.13 - radius) * small); add([255, 250, 238], (0.075 - radius) * small); add([118, 199, 236], (0.05 - radius) * small);
  // The lagoon, with an island in it.
  const lake = (1 - hypot((a + rx * 0.46) / (rx * 0.25), (b - ry * 0.28) / (ry * 0.24))) * ry * 0.24 + 0.03 * Math.sin(a * 23 + b * 9);
  add([255, 250, 238], lake + 0.022); add([140, 203, 240], lake); add([178, 218, 158], lake - 0.15);
  const pond = (1 - hypot((a - rx * 0.5) / (rx * 0.17), (b + ry * 0.36) / (ry * 0.13))) * ry * 0.13;
  add([255, 250, 238], pond + 0.018); add([140, 203, 240], pond);
  // A roller coaster: one looping line.
  const loop = Math.abs(hypot((a - rx * 0.3) / 0.3, (b - ry * 0.52) / 0.15) - 1 + 0.16 * Math.sin(3 * Math.atan2(b - ry * 0.52, a - rx * 0.3))) * 0.15;
  add([222, 104, 96], 0.005 - loop);
  // The railway.
  const track = Math.abs(radius - 0.91) * small;
  add([255, 255, 255], 0.011 - track); add([150, 132, 120], 0.005 - track);
  return marks;
}
const BOXES: readonly RGB[] = [[205, 106, 90], [84, 132, 184], [226, 164, 84], [104, 162, 128], [176, 182, 194], [236, 236, 238]];
/** The harbour seen from above: cranes along the quays, stacks of containers behind them, sheds further back and tanks at the eastern end. */
export function harbourAt(a: number, b: number, random: (i: number, j: number, salt: number) => number, pixel: number): Mark[] {
  const marks: Mark[] = [];
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  // How far from the nearest quay, and how far along it.
  let inland = Infinity, along = 0;
  for (let i = 1; i < portQuay.length; i++) {
    const [x, y] = portQuay[i - 1]!, dx = portQuay[i]![0] - x, dy = portQuay[i]![1] - y, length = Math.sqrt(dx * dx + dy * dy);
    const at = Math.max(0, Math.min(length, ((a - x) * dx + (b - y) * dy) / length)), ex = a - x - dx * at / length, ey = b - y - dy * at / length, d = Math.sqrt(ex * ex + ey * ey);
    if (d < inland) { inland = d; along = at; }
  }
  add([240, 240, 243], 0.1 - inland);
  if (inland < 0.1) { // cranes reach out over the edge of the quay
    const u = along / 0.15 - Math.floor(along / 0.15) - 0.5;
    add([222, 112, 70], Math.min(0.011 - Math.abs(u * 0.15), 0.07 - inland)); add([250, 226, 200], Math.min(0.003 - Math.abs(u * 0.15), 0.066 - inland));
    return marks;
  }
  if (b > 0.4) return marks; // the railway and the main road
  if (a > 1.74 && b > -0.46) {
    const s = 0.13, i = Math.floor(a / s), j = Math.floor(b / s), inside = i >= 14 && i < 17 && j >= -3 && j < 2, d = inside ? 0.046 - hypot(a - (i + 0.5) * s, b - (j + 0.5) * s) : -1;
    add([206, 226, 190], Math.min(0.34 - b, a - 1.76, 2.27 - a, b + 0.43)); add([168, 174, 188], d); add([246, 247, 250], d - 0.006); add([222, 226, 234], d - 0.026);
  } else if (b > 0.14) {
    const w = 0.24, i = Math.floor(a / w), u = a - i * w, hall = Math.min(u - 0.014, w - 0.014 - u, b - 0.165, 0.365 - b);
    add([150, 166, 192], hall); add(random(i, 3, 931) < 0.5 ? [196, 210, 230] : [214, 218, 228], hall - 0.004); add([176, 192, 216], Math.min(hall - 0.004, 0.002 - Math.abs(b - 0.265)));
  } else {
    const w = 0.3, h = 0.082, i = Math.floor(a / w), j = Math.floor(b / h), u = a - i * w, v = b - j * h, stack = Math.min(u - 0.016, w - 0.016 - u, v - 0.011, h - 0.011 - v, inland - 0.11);
    const box = (k: number, l: number): RGB => BOXES[Math.floor(random(k, l, 933) * BOXES.length)]!, k = Math.floor(a / 0.022), l = Math.floor(b / 0.0102);
    // From afar a stack is one muted colour; from close by its containers come apart.
    const near = clamp(1.5 - pixel / 0.016), tone = box(i * 7 + 1, j * 5 + 2);
    add([tone[0] * 0.55 + 96, tone[1] * 0.55 + 98, tone[2] * 0.55 + 100], stack); if (near) add(box(k, l), stack, near * 0.66);
  }
  return marks;
}
/** A film lot seen from above: rows of sound stages with curved roofs, here and there an open-air street or a water tank. */
export function studioAt(a: number, b: number, width: number, depth: number, lot: number, random: (i: number, j: number, salt: number) => number, pixel: number): Mark[] {
  const marks: Mark[] = [], edge = Math.min(width / 2 - Math.abs(a), depth / 2 - Math.abs(b));
  const add = (color: RGB, inside: number, strength = 1): void => { const cover = clamp(inside / pixel + 0.5) * strength; if (cover > 0) marks.push({ color, cover }); };
  const w = 0.17, h = 0.125, i = Math.floor(a / w), j = Math.floor(b / h), u = a - i * w, v = b - j * h, pick = random(i + lot * 97, j, 921), plot = Math.min(edge - 0.02, u - 0.011, w - 0.011 - u, v - 0.011, h - 0.011 - v);
  if (Math.min(width / 2 - Math.abs((i + 0.5) * w) - w / 2, depth / 2 - Math.abs((j + 0.5) * h) - h / 2) < -0.02) add([205, 229, 188], plot);
  else if (pick < 0.68) {
    add([176, 172, 196], plot); add([214, 210, 230], plot - Math.max(0.0015, pixel * 0.7));
    // The crown of the curved roof, and the ribs across it.
    add([232, 229, 243], Math.min(plot - 0.004, 0.02 - Math.abs(v - h / 2)));
    const rib = Math.abs(u / 0.024 - Math.floor(u / 0.024) - 0.5) * 0.024;
    add([196, 192, 215], Math.min(plot - 0.003, 0.0011 - rib), 0.8);
  } else if (pick < 0.76) { add([240, 238, 232], plot); add([118, 199, 236], plot - 0.014); }
  else if (pick < 0.92) marks.push(...fabricAt('terrace', { u, v, w, h, random: salt => random(i * 31 + salt, j + lot * 53, 922), pixel }).map(mark => ({ ...mark, cover: mark.cover * clamp((edge - 0.02) / pixel + 0.5) })));
  else add([205, 229, 188], plot);
  return marks;
}

/** The Beverly hillside is not laid out in blocks: large houses, most with a pool, are scattered between the lanes. */
export function villaAt(x: number, y: number, random: (i: number, j: number, salt: number) => number, pixel: number): { inside: number; marks: Mark[] } {
  const size = 0.086, i = Math.floor(x / size), j = Math.floor(y / size), marks: Mark[] = [];
  if (random(i, j, 801) > 0.8) return { inside: -1, marks };
  const angle = random(i, j, 802) * Math.PI, c = Math.cos(angle), s = Math.sin(angle);
  const dx = x - (i + 0.5 + (random(i, j, 803) - 0.5) * 0.42) * size, dy = y - (j + 0.5 + (random(i, j, 804) - 0.5) * 0.42) * size;
  const a = dx * c + dy * s, b = -dx * s + dy * c, half = 0.0165 + random(i, j, 805) * 0.006;
  const main = box(a, b, -half, 0, half, 0.0145), wing = box(a, b, -half, -0.0165, -half + 0.013, 0.0145), house = Math.max(main, wing);
  const add = (color: RGB, inside: number): void => { const cover = clamp(inside / pixel + 0.5); if (cover > 0) marks.push({ color, cover }); };
  const terrace = box(a, b, -half - 0.004, -0.021, half + 0.004, 0.018);
  add(FABRIC.path, terrace);
  if (random(i, j, 806) < 0.72) add(FABRIC.pool, box(a, b, -half + 0.0175, -0.0165, half - 0.001, -0.0065));
  add([205, 198, 184], house); add(BLOCK_USES.villa.building, house - Math.max(0.0012, pixel * 0.7));
  return { inside: terrace, marks };
}
