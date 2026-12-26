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

/** The stadium, seen from above: a paved apron, an oval of stands and the pitch. `a` and `b` are kilometres along its axes. */
export function stadiumAt(a: number, b: number, pixel: number): Mark[] {
  const marks: Mark[] = [], oval = (rx: number, ry: number): number => (1 - Math.hypot(a / rx, b / ry)) * Math.min(rx, ry);
  const add = (color: RGB, inside: number): void => { const cover = clamp(inside / pixel + 0.5); if (cover > 0) marks.push({ color, cover }); };
  add(FABRIC.path, oval(0.235, 0.205));
  add([150, 163, 186], oval(0.16, 0.128)); add([188, 200, 220], oval(0.157, 0.125)); add([166, 180, 204], oval(0.118, 0.09)); add([205, 214, 228], oval(0.115, 0.087));
  add([150, 212, 132], oval(0.085, 0.06));
  const pitch = box(a, b, -0.0525, -0.034, 0.0525, 0.034);
  add([134, 203, 118], pitch); add([255, 255, 255], Math.min(pitch, 0.0014 - pitch)); add([255, 255, 255], Math.min(pitch, 0.0008 - Math.abs(a)));
  add([255, 255, 255], 0.0008 - Math.abs(Math.hypot(a, b) - 0.00915));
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
