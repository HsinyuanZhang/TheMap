/**
 * Surveys the world around Monaco: the author's sketch gives the layout, nature does the rest. Mountains are pushed up
 * along a few chains, rain and rivers wear them down, coasts break up at every scale, and borders then look for the
 * cheapest way between the points where they meet, which is along the rivers and the watersheds, as real ones are.
 *
 * It takes half a minute and changes nothing by itself, so it is not part of the build: run `npm run survey:world` after
 * editing the layout below and commit `data/world-survey.json`, which `data/world.ts` reads.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type XY = readonly [number, number];
// ---------------------------------------------------------------------------------------------------------- layout
// The sketch at twice its first size, in km, so that Monaco and Hollywood, which keep their true size, take up half of it.
const NORTH_WEST: XY = [0.4, 34], SOUTH_EAST: XY = [36.3, 0.4];
/** Monaco's land border: where the lowland ends in the north, its corner high in the mountains, and where the border leaves the eastern river for the watershed. */
const NORTH_FOOT: XY = [36.4, 35], NORTH_EAST: XY = [62.4, 43.4], RIVER_BEND: XY = [45, 15.4];
const HOLLYWOOD_NORTH: XY = [-28.5, 20], HOLLYWOOD_SOUTH: XY = [-24, 3];
const EAST: XY[] = [NORTH_WEST, [1.5, 42], [3, 52], [7, 64], [17, 80], [30, 97], [43, 121], [52, 147], [58, 173], [64, 189], [72, 200], [83, 214], [98, 226], [124, 232], [154, 234],
  [186, 229], [214, 223], [234, 209], [246, 191], [252, 176], [256, 160], [262, 145], [263, 128], [254, 108], [247, 92], [249, 67], [260, 45], [270, 30], [277, 14], [281, -4],
  [279, -22], [281, -40], [286, -60], [294, -78], [299, -96], [297, -114], [287, -131], [272, -141], [275, -152], [263, -157], [253, -153], [249, -145], [242, -143], [233, -150],
  [222, -155], [202, -162], [182, -158], [162, -144], [148, -126], [140, -112], [143, -96], [144, -76], [138, -58], [126, -44], [115, -38], [108, -36], [104, -31], [103, -24],
  [101, -22], [99.5, -26], [96, -29], [90, -25], [80, -17], [66, -10], [52, -4.5], [43, -1], SOUTH_EAST, [30, 12], [14, 14], [6, 26]];
const WEST: XY[] = [HOLLYWOOD_NORTH, [-31, 29], [-37, 41], [-51, 56], [-70, 63], [-92, 58], [-107, 47], [-114, 31], [-121, 22], [-134, 18], [-141, 6], [-143, -12], [-149, -37], [-157, -63],
  [-168, -91], [-172, -111], [-168, -128], [-157, -144], [-154, -164], [-154, -191], [-149, -214], [-140, -229], [-125, -223], [-108, -213], [-89, -203], [-79, -185], [-72, -165],
  [-70, -147], [-72, -130], [-65, -101], [-56, -76], [-44, -57], [-33, -41], [-26, -20], HOLLYWOOD_SOUTH, [-16, 8], [-13, 12], [-18, 16]];
const ISLAND: XY[] = [[276, 117], [275, 103], [280, 88], [293, 77], [306, 79], [314, 92], [312, 106], [300, 111], [292, 121], [283, 124]];
/** Mountain chains: where they run, how wide they are in km and how fast they rise. */
const RANGES: { line: XY[]; width: number; rise: number }[] = [
  { line: [[61, 0], [59, 15], [62, 30], [66, 44], [80, 52], [98, 58], [124, 64]], width: 13, rise: 1.35 },
  { line: [[206, 74], [207, 56], [222, 34], [234, 24], [238, 4], [254, -14], [268, -34]], width: 11, rise: 0.9 },
  { line: [[176, 96], [196, 118], [216, 146]], width: 22, rise: 0.62 },
  { line: [[80, 190], [104, 166], [120, 142], [136, 118], [153, 103]], width: 9, rise: 0.5 },
  // The mountains on either side of the Belgian border, which fill the south-west of Germany.
  { line: [[118, -98], [138, -90], [160, -92], [180, -92], [190, -106], [204, -128], [222, -148]], width: 13, rise: 1.35 },
  { line: [[132, -74], [152, -68], [174, -72], [192, -80]], width: 11, rise: 1.1 },
  { line: [[204, -98], [216, -116], [232, -136]], width: 10, rise: 1 },
  { line: [[-58, 44], [-92, 32], [-116, -2], [-136, -52], [-142, -104], [-130, -164], [-122, -204]], width: 14, rise: 1.5 },
  // The dry tablelands of northern Svea, between the main range and Hollywood.
  { line: [[-108, 22], [-84, 24], [-64, 26], [-48, 8]], width: 27, rise: 0.5 },
  { line: [[-46, 30], [-52, 8], [-66, -8], [-88, -12]], width: 8, rise: 0.55 },
  { line: [[286, 112], [297, 92]], width: 6, rise: 0.35 },
  // The mountains that fill the western half of Hollywood.
  { line: [[-38, 30], [-28, 17.5], [-24.2, 12], [-25.5, 3], [-36, -10]], width: 5, rise: 1.5 },
];
/** Where borders meet, and where they reach the sea (`sea` is a point well offshore beyond it). */
const NODE = { marseille: [68, 47], region: [102, 56], ottoman: [184, 70], genoa: [205, 74], north: [153, 104], far: [176, 146], serbia: [232, 27], scandinavia: [-131, -43.5], copenhagen: [-131, -162] } satisfies Record<string, XY>;
interface Course { from?: XY; to?: XY; fromSea?: XY; toSea?: XY; via?: XY[]; /** How far it may stray from the sketch, in km. */ width?: number; /** Drawn with a ruler, as across a desert. */ straight?: true; }
const BORDERS: Record<string, Course[]> = {
  // Monaco's reserve climbs to the crest of the mountains; from there eastwards the land is Marseille's, so that Germany proper touches Monaco nowhere.
  ottomanMonaco: [{ from: NORTH_FOOT, to: NORTH_EAST, via: [[42, 37.4], [48, 39.8], [55, 41.6]], width: 5 }],
  ottomanMarseille: [{ from: NORTH_EAST, to: NODE.marseille }],
  monacoMarseille: [{ from: RIVER_BEND, to: [56, 22.6], via: [[49, 18.6], [52.4, 21]], width: 3 }, { from: [56, 22.6], to: NORTH_EAST, via: [[58, 26], [60, 29], [60.4, 32], [61.8, 36], [61.6, 40]], width: 3.5 }],
  ottomanGerman: [{ from: NODE.marseille, to: NODE.region, via: [[82, 52]] }, { from: NODE.region, to: NODE.ottoman, via: [[128, 64], [156, 66]] }],
  ethiopiaGerman: [{ from: NODE.ottoman, to: NODE.genoa, via: [[195, 73]] }],
  ethiopiaGenoa: [{ from: NODE.genoa, toSea: [271, 89], via: [[225, 80], [248, 82]] }],
  nigeriaOttoman: [{ fromSea: [38, 212], to: NODE.north, via: [[74, 196], [98, 174], [118, 146], [136, 118]] }],
  ottomanEthiopia: [{ from: NODE.north, to: NODE.ottoman, via: [[166, 90], [176, 80]] }],
  congoEthiopia: [{ fromSea: [290, 186], to: [212, 168], straight: true }, { from: [212, 168], to: NODE.far, via: [[195, 158]] }],
  nigeriaEthiopia: [{ from: NODE.far, to: [164, 128], straight: true }, { from: [164, 128], to: NODE.north, via: [[157, 116]] }],
  nigeriaCongo: [{ fromSea: [160, 262], to: [160, 184], straight: true }, { from: [160, 184], to: NODE.far, via: [[166, 164]] }],
  genoaGerman: [{ from: NODE.genoa, to: NODE.serbia, via: [[203, 58], [216, 40]] }],
  genoaSerbia: [{ from: NODE.serbia, toSea: [305, 38], via: [[250, 30], [268, 32]] }],
  serbiaGerman: [{ from: NODE.serbia, toSea: [318, -24], via: [[234, 8], [250, -10], [270, -20]] }],
  // The western continent. Svea has the north, as far as the gap in the main range and the long river that rises behind it; Kalmar the south, as far as the crest of the
  // main range; Karelia the long strip between that crest and the western ocean; Holland the low
  // coast between that river's mouth and the next stream; and Copenhagen all of the south between Karelia and the
  // eastern ocean, with the islands off it, so that Kalmar only reaches the sea in the east.
  sveaKarelia: [{ fromSea: [-152, -41], to: NODE.scandinavia, via: [[-138, -42.5]], width: 7 }],
  kareliaKalmar: [{ from: NODE.scandinavia, to: NODE.copenhagen, via: [[-136, -54], [-140, -80], [-142, -104], [-136, -134]], width: 7 }],
  kareliaCopenhagen: [{ from: NODE.copenhagen, toSea: [-116, -238], via: [[-130, -164], [-124, -192], [-121, -210]], width: 7 }],
  sveaKalmar: [{ from: NODE.scandinavia, to: [-106, -46], via: [[-128, -43], [-116, -45]], width: 7 }, { from: [-106, -46], to: [-85, -91], via: [[-110, -60], [-106, -74], [-94, -86]], width: 5 }],
  hollandKalmar: [{ from: [-85, -91], toSea: [-50, -87], via: [[-74, -89], [-66, -88]], width: 4 }],
  sveaHolland: [{ from: [-85, -91], to: [-64, -37], via: [[-84, -76], [-80, -62], [-74, -48]], width: 7 }, { from: [-64, -37], toSea: [-38, -50], via: [[-58, -40], [-50, -45]], width: 4 }],
  kalmarCopenhagen: [{ fromSea: [-46, -148], to: [-101, -155], via: [[-72, -152], [-80, -154], [-87, -157], [-94, -152]], width: 4 }, { from: [-101, -155], to: NODE.copenhagen, via: [[-112, -158], [-122, -160]], width: 6 }],
  belgiumGerman: [{ fromSea: [112, -100], toSea: [226, -188], via: [[144, -100], [162, -92], [182, -92], [188, -106], [206, -130], [223, -152]] }],
};
/**
 * The great river. It rises in the mountains where Marseille, Monaco, the Ottoman lands and Germany come together, runs along
 * their eastern foot and round the hinterland of Marseille to the ocean, and is the border between Marseille and Germany all the way.
 */
const GREAT_RIVER: XY[] = [NODE.marseille, [70, 37], [69, 27], [71, 16], [77, 6], [88, 0], [100, -4], [110, -6], [116.5, -14], [118, -26], [117, -38], [116, -54]];
/** The Nile. It rises in the highlands of Ethiopia, crosses the Ottoman desert and reaches the sea at Alexandria, some forty kilometres of this map, or four hundred of the world, north of Monaco. */
const NILE: XY[] = [[200, 114], [190, 110], [177, 101], [165, 93], [150, 94], [136, 103], [121, 108], [106, 103], [95, 93], [83, 87], [70, 83], [57, 79], [46, 71], [35, 64], [24, 59.5], [15, 57.5], [5, 55.5], [-3, 55]];
/** The arms of its delta beside the main one. */
const DELTA: XY[][] = [[[18, 58.2], [12, 60.4], [7, 62.6], [2, 64]], [[17, 57.8], [11, 54.2], [6, 51], [-1, 48.5]]];
/**
 * Algeria. How much of the two borders that used to meet at its northern tip it takes over from the Ottomans and from Ethiopia, in km, and how much of the two at its
 * southern tip; and the corners its western and eastern sides are led by, from north to south.
 */
const ALGERIA: Record<'nigeria' | 'germany', [number, number]> & Record<'west' | 'east', XY[]> = { nigeria: [11, 12], germany: [38, 9], west: [[146, 100], [135, 92], [131, 82], [138, 73]], east: [[172, 109], [189, 104], [201, 92], [198, 81]] };
/** Borders that the city has been built up to. They stay as they were surveyed first, whatever happens to the country around them. */
const SETTLED = ['ottomanMonaco', 'monacoMarseille'];
/** Lakes fill the valley upstream of a point, to this many metres above it. */
const LAKES: { at: XY; size: number }[] = [{ at: [203, 104], size: 150 }, { at: [176, -28], size: 130 }, { at: [214, -62], size: 70 }, { at: [-104, -88], size: 120 }, { at: [116, 107], size: 90 }, { at: [150, 24], size: 45 }];

// ------------------------------------------------------------------------------------------------------------ noise
function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x | 0, 0x45d9f3b) ^ Math.imul(y | 0, 0x27d4eb2d) ^ Math.imul(salt, 0x165667b1);
  h = Math.imul(h ^ h >>> 16, 0x7feb352d); h = Math.imul(h ^ h >>> 15, 0x846ca68b);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
const ease = (t: number): number => { const v = Math.max(0, Math.min(1, t)); return v * v * (3 - 2 * v); };
/** Gradient noise, roughly -1 to 1. */
function noise(x: number, y: number, salt: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const corner = (a: number, b: number): number => { const t = hash(i + a, j + b, salt) * Math.PI * 2; return Math.cos(t) * (u - a) + Math.sin(t) * (v - b); };
  const s = u * u * u * (u * (u * 6 - 15) + 10), t = v * v * v * (v * (v * 6 - 15) + 10);
  const low = corner(0, 0) * (1 - s) + corner(1, 0) * s, high = corner(0, 1) * (1 - s) + corner(1, 1) * s;
  return (low * (1 - t) + high * t) * 1.5;
}
const length = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segment(x: number, y: number, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
}
const toPath = (x: number, y: number, path: readonly XY[]): number => { let d = Infinity; for (let i = 1; i < path.length; i++) d = Math.min(d, segment(x, y, path[i - 1]!, path[i]!)); return d; };
function inside(x: number, y: number, ring: readonly XY[]): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}
function smoothRing(ring: readonly XY[]): XY[] {
  let points = [...ring];
  for (let k = 0; k < 2; k++) points = points.flatMap((a, i) => { const b = points[(i + 1) % points.length]!; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]] as XY[]; });
  return points;
}

// ------------------------------------------------------------------------------------------------------- coastlines
const WESTERN = -205, SOUTHERN = -250, COLS = 536, ROWS = 502;
const FINE = 0.5, fineCols = (COLS - 1) * 2 + 1, fineRows = (ROWS - 1) * 2 + 1;
const clean = (ring: readonly XY[]): XY[] => smoothRing(ring);
const outlines = [clean(EAST), clean(WEST), clean(ISLAND)];
/** Distance to the edge of the drawn part, where the surveyed coasts of Monaco and Hollywood take over: nothing may move there. */
const fixed = (x: number, y: number): number => Math.min(...[NORTH_WEST, SOUTH_EAST, HOLLYWOOD_NORTH, HOLLYWOOD_SOUTH].map((p) => Math.hypot(x - p[0], y - p[1])));
function signed(x: number, y: number): number {
  let best = -Infinity;
  for (const ring of outlines) { const d = toPath(x, y, ring) ; const closing = segment(x, y, ring.at(-1)!, ring[0]!); best = Math.max(best, inside(x, y, ring) ? Math.min(d, closing) : -Math.min(d, closing)); }
  return best;
}
const coarseStep = 4, signedCols = Math.ceil(COLS / coarseStep) + 2, signedRows = Math.ceil(ROWS / coarseStep) + 2;
const signedGrid = new Float64Array(signedCols * signedRows);
for (let j = 0; j < signedRows; j++) for (let i = 0; i < signedCols; i++) signedGrid[j * signedCols + i] = signed(WESTERN + i * coarseStep, SOUTHERN + j * coarseStep);
function signedAt(x: number, y: number): number {
  const u = Math.max(0, Math.min(signedCols - 1.001, (x - WESTERN) / coarseStep)), v = Math.max(0, Math.min(signedRows - 1.001, (y - SOUTHERN) / coarseStep)), i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j;
  const at = (a: number, b: number): number => signedGrid[(j + b) * signedCols + i + a]!;
  return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
}
/** Positive on land, in km from the coast more or less. */
function landness(x: number, y: number): number {
  const reach = fixed(x, y);
  // Close to a fixed point the exact outline counts, and only ripples shorter than the distance to it are allowed.
  const free = (wavelength: number): number => ease(reach / wavelength - 0.15);
  // The ocean side of the western continent is cut up by fjords.
  const fjords = ease((-60 - x - 0.25 * (y + 60)) / 50), rugged = 0.42 + 1.05 * ease(0.55 + 1.5 * noise(x / 75, y / 75, 11)) + 0.55 * fjords;
  const bend = (wave: number, amount: number, salt: number): XY => { const k = amount * free(wave); return k ? [noise(x / wave, y / wave, salt) * k, noise(x / wave, y / wave, salt + 1) * k] : [0, 0]; };
  const a = bend(66, 24, 21), b = bend(25, 14 * rugged, 23), c = bend(10, 6.5 * rugged, 25);
  let d = signedAt(x + a[0] + b[0] + c[0], y + a[1] + b[1] + c[1]);
  if (reach < 14) { const exact = signed(x, y), t = ease((reach - 3) / 11); d = exact * (1 - t) + d * t; }
  if (Math.abs(d) < 24) {
    for (const [wave, amount, salt] of [[36, 10, 31], [15, 6.5, 32], [6.5, 3.2, 33], [2.8, 1.3, 34], [1.3, 0.5, 35]] as const) d += noise(x / wave, y / wave, salt) * amount * rugged * free(wave);
  }
  return d;
}
console.time('coast');
const field = new Float32Array(fineCols * fineRows);
for (let j = 0; j < fineRows; j++) for (let i = 0; i < fineCols; i++) field[j * fineCols + i] = landness(WESTERN + i * FINE, SOUTHERN + j * FINE);
// Leave out specks, and ponds cut off behind the coast.
{
  const seen = new Uint8Array(field.length), stack: number[] = [];
  for (let start = 0; start < field.length; start++) {
    if (seen[start]) continue;
    const land = field[start]! > 0, cells: number[] = [start]; seen[start] = 1; stack.push(start);
    let edge = false;
    while (stack.length) {
      const k = stack.pop()!, i = k % fineCols, j = (k - i) / fineCols;
      if (!i || !j || i === fineCols - 1 || j === fineRows - 1) edge = true;
      for (const n of [i ? k - 1 : -1, i < fineCols - 1 ? k + 1 : -1, j ? k - fineCols : -1, j < fineRows - 1 ? k + fineCols : -1]) if (n >= 0 && !seen[n] && (field[n]! > 0) === land) { seen[n] = 1; cells.push(n); stack.push(n); }
    }
    const area = cells.length * FINE * FINE, x = WESTERN + (start % fineCols) * FINE, y = SOUTHERN + Math.floor(start / fineCols) * FINE;
    const strait = land && x > -40 && x < 60 && y > -40 && y < 60;
    if (land ? area < (strait ? 2000 : 5) : !edge) for (const k of cells) field[k] = land ? -0.3 : 0.3;
  }
}
/** Marching squares: the lines where a grid passes through zero, as closed rings with land on the left. */
function contours(values: Float32Array, cols: number, rows: number, step: number): XY[][] {
  const next = new Map<number, number>(), points = new Map<number, XY>();
  const at = (i: number, j: number): number => i < 0 || j < 0 || i >= cols || j >= rows ? -1 : values[j * cols + i]! || -1e-6;
  const edge = (i: number, j: number, up: 0 | 1): number => {
    const key = ((j + 2) * (cols + 4) + i + 2) * 2 + up;
    if (!points.has(key)) { const a = at(i, j), b = up ? at(i, j + 1) : at(i + 1, j), t = a / (a - b); points.set(key, [WESTERN + (i + (up ? 0 : t)) * step, SOUTHERN + (j + (up ? t : 0)) * step]); }
    return key;
  };
  for (let j = -1; j < rows; j++) for (let i = -1; i < cols; i++) {
    const a = at(i, j) > 0, b = at(i + 1, j) > 0, c = at(i + 1, j + 1) > 0, d = at(i, j + 1) > 0, code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
    if (!code || code === 15) continue;
    const S = (): number => edge(i, j, 0), N = (): number => edge(i, j + 1, 0), W = (): number => edge(i, j, 1), E = (): number => edge(i + 1, j, 1), link = (from: number, to: number): void => { next.set(from, to); };
    if (code === 1) link(S(), W()); else if (code === 2) link(E(), S()); else if (code === 3) link(E(), W()); else if (code === 4) link(N(), E());
    else if (code === 5) { link(S(), W()); link(N(), E()); } else if (code === 6) link(N(), S()); else if (code === 7) link(N(), W());
    else if (code === 8) link(W(), N()); else if (code === 9) link(S(), N()); else if (code === 10) { link(E(), S()); link(W(), N()); }
    else if (code === 11) link(E(), N()); else if (code === 12) link(W(), E()); else if (code === 13) link(S(), E()); else link(W(), S());
  }
  const rings: XY[][] = [];
  while (next.size) {
    const start = next.keys().next().value!, ring: XY[] = [];
    let key = start;
    do { ring.push(points.get(key)!); const to = next.get(key); if (to === undefined) throw new Error('A contour does not close.'); next.delete(key); key = to; } while (key !== start);
    rings.push(ring);
  }
  return rings;
}
/** Leaves out the points a line can do without, to within `tolerance` km. */
function simplify(path: readonly XY[], tolerance: number): XY[] {
  const keep = new Uint8Array(path.length); keep[0] = keep[path.length - 1] = 1;
  const stack: [number, number][] = [[0, path.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!; let worst = tolerance, at = -1;
    for (let i = a + 1; i < b; i++) { const d = segment(path[i]![0], path[i]![1], path[a]!, path[b]!); if (d > worst) { worst = d; at = i; } }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return path.filter((_, i) => keep[i]);
}
function simplifyRing(ring: readonly XY[], tolerance: number): XY[] {
  const half = ring.length >> 1, a = simplify(ring.slice(0, half + 1), tolerance), b = simplify([...ring.slice(half), ring[0]!], tolerance);
  return [...a.slice(0, -1), ...b];
}
const round = (v: number): number => Math.round(v * 1000) / 1000;
const coast = contours(field, fineCols, fineRows, FINE).map((ring) => simplifyRing(ring, 0.075).map(([x, y]) => [round(x), round(y)] as XY));
console.timeEnd('coast');
console.log(`${coast.length} pieces of land, ${coast.reduce((sum, ring) => sum + ring.length, 0)} points of coast`);

// --------------------------------------------------------------------------------------------- mountains and rivers
const CELLS = COLS * ROWS, land = new Uint8Array(CELLS), shore = new Float32Array(CELLS), X = (k: number): number => WESTERN + k % COLS, Y = (k: number): number => SOUTHERN + Math.floor(k / COLS);
for (let k = 0; k < CELLS; k++) { const i = k % COLS, j = Math.floor(k / COLS); shore[k] = field[j * 2 * fineCols + i * 2]!; land[k] = shore[k]! > 0 && i > 0 && j > 0 && i < COLS - 1 && j < ROWS - 1 ? 1 : 0; }
/**
 * How dry the country is, 0 to 1. The world lies on the southern half of its planet, so the north is the hot side: desert behind Monaco, and only towards the
 * equator rain again. On the western continent the tablelands of northern Svea lie in the lee of the main range.
 */
export function dryness(x: number, y: number): number {
  if (x < -5) return 0.8 * ease((y + 14 + 9 * noise(x / 30, y / 30, 52)) / 24) * ease((x + 128) / 22);
  if (x > 269 && y < 130) return 0;
  const tropics = ease((x + 0.9 * (y - 190) - 180 + 14 * noise(x / 34, y / 34, 53)) / 36) * ease((y - 140) / 20);
  return (1 - 0.85 * tropics) * ease((y - 40 - 0.13 * Math.max(0, x - 40) - 9 * noise(x / 40, y / 40, 51)) / 26);
}
const rise = new Float64Array(CELLS), rain = new Float64Array(CELLS), height = new Float64Array(CELLS);
for (let k = 0; k < CELLS; k++) if (land[k]) {
  const x = X(k), y = Y(k), wx = x + 15 * noise(x / 46, y / 46, 41) + 3 * noise(x / 9, y / 9, 43), wy = y + 15 * noise(x / 46, y / 46, 42) + 3 * noise(x / 9, y / 9, 44);
  let up = 0.02 + 0.05 * ease(0.45 + noise(x / 48, y / 48, 45)) + 0.035 * ease(0.3 + noise(x / 17, y / 17, 46));
  for (const range of RANGES) { const d = toPath(wx, wy, range.line) / range.width; if (d < 3) up += range.rise * Math.exp(-d * d) * (0.72 + 0.5 * noise(x / 15, y / 15, 47)); }
  rise[k] = Math.max(0.005, up); rain[k] = 1 - 0.88 * dryness(x, y); height[k] = 0.001 * hash(k, 0, 48) + 0.0005 * shore[k]!;
}
const NEIGHBOURS = [1, -1, COLS, -COLS, COLS + 1, COLS - 1, -COLS + 1, -COLS - 1], STEPS = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
class Heap {
  private readonly keys = new Float64Array(CELLS * 4); private readonly items = new Int32Array(CELLS * 4); size = 0;
  push(key: number, item: number): void { let i = this.size++; while (i) { const p = i - 1 >> 1; if (this.keys[p]! <= key) break; this.keys[i] = this.keys[p]!; this.items[i] = this.items[p]!; i = p; } this.keys[i] = key; this.items[i] = item; }
  pop(): number {
    const top = this.items[0]!, key = this.keys[--this.size]!, item = this.items[this.size]!; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= this.size) break; if (c + 1 < this.size && this.keys[c + 1]! < this.keys[c]!) c++; if (this.keys[c]! >= key) break; this.keys[i] = this.keys[c]!; this.items[i] = this.items[c]!; i = c; }
    this.keys[i] = key; this.items[i] = item; return top;
  }
}
const receiver = new Int32Array(CELLS), stepTo = new Float64Array(CELLS), order = new Int32Array(CELLS), flow = new Float64Array(CELLS), firstBranch = new Int32Array(CELLS), nextBranch = new Int32Array(CELLS), heap = new Heap();
let count = 0;
/** Finds the way down to the sea from everywhere, over the lowest sill where there is none, and adds up the water on it. */
function drain(): void {
  const done = new Uint8Array(CELLS), level = Float64Array.from(height); count = 0; heap.size = 0;
  for (let k = 0; k < CELLS; k++) if (!land[k]) { done[k] = 1; level[k] = 0; if (NEIGHBOURS.some((n) => land[k + n])) heap.push(0, k); }
  while (heap.size) {
    const k = heap.pop(); if (land[k]) order[count++] = k;
    for (let n = 0; n < 8; n++) { const m = k + NEIGHBOURS[n]!; if (!land[m] || done[m]) continue; done[m] = 1; receiver[m] = k; stepTo[m] = STEPS[n]!; level[m] = Math.max(height[m]!, level[k]! + 1e-7); heap.push(level[m]!, m); }
  }
  // Where the ground falls by itself, water takes the steepest way.
  for (let q = 0; q < count; q++) { const k = order[q]!; let best = 0; for (let n = 0; n < 8; n++) { const m = k + NEIGHBOURS[n]!, s = (level[k]! - level[m]!) / STEPS[n]!; if (s > best) { best = s; receiver[k] = m; stepTo[k] = STEPS[n]!; } } }
  for (const course of [great, nile]) course.forEach((k, i) => { if (i) { const to = course[i - 1]!, off = Math.abs(k - to); receiver[k] = to; stepTo[k] = off === 1 || off === COLS ? 1 : Math.SQRT2; } });
  // From the sea upwards, each cell after the one it drains into: along the sketched rivers that is not always the order of height.
  firstBranch.fill(-1); const shore: number[] = [];
  for (let q = 0; q < count; q++) { const k = order[q]!, r = receiver[k]!; if (land[r]) { nextBranch[k] = firstBranch[r]!; firstBranch[r] = k; } else shore.push(k); }
  let end = 0; for (const k of shore) order[end++] = k;
  for (let q = 0; q < end; q++) for (let m = firstBranch[order[q]!]!; m !== -1; m = nextBranch[m]!) order[end++] = m;
  if (end !== count) throw new Error('Water runs in a circle.');
  flow.set(rain);
  for (let q = count - 1; q >= 0; q--) { const k = order[q]!; flow[receiver[k]!]! += flow[k]!; }
}
const cellOf = (p: XY): number => Math.round(p[1] - SOUTHERN) * COLS + Math.round(p[0] - WESTERN);
/** The cells of a sketched river from the sea to its spring: it keeps to the sketch, winding as it goes. */
function sketched(sketch: readonly XY[]): number[] {
  const from = cellOf(sketch[0]!), to = cellOf(sketch.at(-1)!), cost = new Float64Array(CELLS).fill(Infinity), back = new Int32Array(CELLS).fill(-1); cost[from] = 0; heap.size = 0; heap.push(0, from);
  while (heap.size) {
    const k = heap.pop(); if (k === to) break;
    for (let n = 0; n < 8; n++) {
      const m = k + NEIGHBOURS[n]!, off = toPath(X(m), Y(m), sketch); if (off > 9) continue;
      const total = cost[k]! + STEPS[n]! * Math.max(0.12, 1 + (off / 6) ** 2 * 0.5 + 1.5 * noise(X(m) / 4.5, Y(m) / 4.5, 83) + 0.5 * noise(X(m) / 11, Y(m) / 11, 84) + (land[m] ? 0 : 3));
      if (total < cost[m]!) { cost[m] = total; back[m] = k; heap.push(total, m); }
    }
  }
  const cells: number[] = []; for (let k = to; k !== -1; k = back[k]!) cells.push(k);
  // Only the last cell before the land is at sea.
  return cells.slice(cells.findIndex((k) => land[k]) - 1);
}
const great = sketched(GREAT_RIVER), nile = sketched(NILE);
const greatIndex = new Map(great.map((k, i) => [k, i]));
if ([...great.slice(1), ...nile.slice(1)].some((k) => !land[k])) throw new Error('A sketched river runs through the sea.');
// Springs and snow of the whole massif feed it from the start.
rain[great.at(-1)!]! += 2500;
// The Nile brings its water from the rains of the highlands and loses none worth drawing on the way.
rain[nile.at(-1)!]! += 3600;
console.time('erosion');
for (let pass = 0; pass < 90; pass++) {
  // Its valley falls steadily towards the sea, whatever the ground around it does.
  const top = height.reduce((a, b) => Math.max(a, b), 0);
  for (const [course, fall] of [[great, 0.16], [nile, 0.3]] as const) course.forEach((k, i) => { if (i) height[k] = Math.min(height[k]!, top * (0.0004 * i + fall * (i / course.length) ** 2.6)); });
  drain();
  for (let q = 0; q < count; q++) {
    const k = order[q]!, r = receiver[k]!, wear = 0.3 * Math.sqrt(flow[k]!) / stepTo[k]!;
    height[k] = (height[k]! + rise[k]! + wear * Math.max(0, land[r] ? height[r]! : 0)) / (1 + wear);
  }
  // Slopes creep: this rounds the crests and keeps valley floors wider than a single cell.
  const before = Float64Array.from(height), creep = pass > 84 ? 0.1 : 0.03;
  for (let q = 0; q < count; q++) { const k = order[q]!; height[k] += creep * (before[k + 1]! + before[k - 1]! + before[k + COLS]! + before[k - COLS]! - 4 * before[k]!); }
}
for (let pass = 0; pass < 2; pass++) { // settles the last cell-to-cell flicker of the steepest faces
  const before = Float64Array.from(height);
  for (let q = 0; q < count; q++) { const k = order[q]!; height[k] = (4 * before[k]! + 2 * (before[k + 1]! + before[k - 1]! + before[k + COLS]! + before[k - COLS]!) + before[k + COLS + 1]! + before[k + COLS - 1]! + before[k - COLS + 1]! + before[k - COLS - 1]!) / 16; }
}
drain();
console.timeEnd('erosion');
// Nearly all of the land lies below the highest few peaks, which are cut off at 2900 m.
const peak = Float64Array.from(height).filter((h) => h > 0).sort(), metres = 2900 / peak[Math.floor(peak.length * 0.997)]!;
for (let k = 0; k < CELLS; k++) height[k] = Math.min(2900, height[k]! * metres);
// Every line runs through the same slightly displaced points, so that a border on a river lies exactly on it.
const place = (k: number): XY => [X(k) + (hash(k, 1, 61) - 0.5) * 0.62, Y(k) + (hash(k, 2, 61) - 0.5) * 0.62];
/** Rounds a line off without moving its ends. */
const relax = (path: readonly XY[], passes = 2): XY[] => { let p = [...path]; for (let n = 0; n < passes; n++) p = p.map((q, i) => i && i < p.length - 1 ? [(p[i - 1]![0] + 2 * q[0] + p[i + 1]![0]) / 4, (p[i - 1]![1] + 2 * q[1] + p[i + 1]![1]) / 4] : q); return p; };
const curve = (path: readonly XY[]): XY[] => { let p = [...path]; for (let n = 0; n < 2; n++) p = p.flatMap((a, i) => i === p.length - 1 ? [a] : [i ? [a[0] * 0.75 + p[i + 1]![0] * 0.25, a[1] * 0.75 + p[i + 1]![1] * 0.25] : a, ...(i < p.length - 2 ? [[a[0] * 0.25 + p[i + 1]![0] * 0.75, a[1] * 0.25 + p[i + 1]![1] * 0.75] as XY] : [])] as XY[]); return p; };
const RIVER = 190, riverCell = new Uint8Array(CELLS);
for (let k = 0; k < CELLS; k++) if (land[k] && flow[k]! > RIVER) riverCell[k] = 1;

// Lakes: dam a river and let the valley behind it fill to the size wanted.
const lakeField = new Float32Array(CELLS), lakes: XY[][] = [];
for (const { at, size } of LAKES) {
  let dam = -1, best = Infinity;
  for (let k = 0; k < CELLS; k++) if (riverCell[k]) { const d = length(at, [X(k), Y(k)]) - 2 * Math.log(flow[k]!); if (d < best) { best = d; dam = k; } }
  const filled = new Set<number>([dam]), rim = new Heap(); let level = height[dam]!;
  const upstream = (m: number): boolean => { for (let n = 0, k = m; n < 400 && land[k]; n++, k = receiver[k]!) if (k === dam) return true; return false; };
  const look = (k: number): void => { for (const n of NEIGHBOURS) { const m = k + n; if (land[m] && !filled.has(m) && upstream(m)) rim.push(height[m]!, m); } };
  look(dam);
  while (filled.size < size && rim.size) { const m = rim.pop(); if (filled.has(m)) continue; filled.add(m); level = Math.max(level, height[m]!); look(m); }
  for (const k of filled) { lakeField[k] = 1; height[k] = level; }
}
// Shores are rounded off and then roughened a little, so that no lake shows the grid it was found on.
for (let pass = 0; pass < 2; pass++) {
  const before = Float32Array.from(lakeField);
  for (let k = COLS + 1; k < CELLS - COLS - 1; k++) lakeField[k] = (4 * before[k]! + 2 * (before[k + 1]! + before[k - 1]! + before[k + COLS]! + before[k - COLS]!) + before[k + COLS + 1]! + before[k + COLS - 1]! + before[k - COLS + 1]! + before[k - COLS - 1]!) / 16;
}
for (let k = 0; k < CELLS; k++) if (lakeField[k]! > 0) lakeField[k]! += 0.5 * noise(X(k) / 3.1, Y(k) / 3.1, 91) - 0.4;
for (const ring of contours(lakeField, COLS, ROWS, 1)) if (Math.abs(ring.reduce((sum, a, i) => { const b = ring[(i + 1) % ring.length]!; return sum + a[0] * b[1] - a[1] * b[0]; }, 0)) > 12) lakes.push(simplifyRing(smoothRing(ring), 0.06).map(([x, y]) => [round(x), round(y)] as XY));

// Rivers: from the sea up along the larger branch each time; what is left over are the tributaries.
interface River { flow: number; path: XY[]; great?: true; /** The Nile, and the arms of its delta. */ nile?: true; }
const rivers: River[] = [], used = new Uint8Array(CELLS), upstreamOf = new Map<number, number[]>();
for (let k = 0; k < CELLS; k++) if (riverCell[k]) { const list = upstreamOf.get(receiver[k]!); if (list) list.push(k); else upstreamOf.set(receiver[k]!, [k]); }
const mouths = [...upstreamOf].flatMap(([to, from]) => land[to] ? [] : from).sort((a, b) => flow[b]! - flow[a]!);
const starts: [number, number][] = mouths.map((k) => [receiver[k]!, k]);
while (starts.length) {
  const [end, first] = starts.shift()!, path: number[] = [end]; let k: number | undefined = first;
  while (k !== undefined) { path.push(k); used[k] = 1; const from: number[] = (upstreamOf.get(k) ?? []).sort((a, b) => flow[b]! - flow[a]!); for (const other of from.slice(1)) starts.push([k, other]); k = from[0]; }
  if (path.length < 9 || greatIndex.has(first)) continue;
  rivers.push({ ...(first === nile[1] ? { nile: true } : {}), flow: Math.round(flow[first]!), path: simplify(curve(relax(path.reverse().map(place))), 0.05).map(([x, y]) => [round(x), round(y)] as XY) });
}
for (const [n, arm] of DELTA.entries()) {
  // An arm leaves the main one where that runs, and winds to the sea.
  const main = rivers.find((river) => river.nile)!.path, start = main.reduce((best, p) => length(p, arm[0]!) < length(best, arm[0]!) ? p : best);
  const winding = curve([start, ...arm.slice(1)]).map(([x, y], i) => i ? [x + 1.1 * noise(x / 2.6, y / 2.6, 93 + n), y + 1.1 * noise(x / 2.6, y / 2.6, 95 + n)] as XY : [x, y] as XY);
  rivers.push({ nile: true, flow: 1100, path: simplify(curve(winding), 0.04).map(([x, y]) => [round(x), round(y)] as XY) });
}
const greatPath = simplify(curve(relax([...great].reverse().map((k, i) => i ? place(k) : NODE.marseille), 1)), 0.05).map(([x, y]) => [round(x), round(y)] as XY);
rivers.unshift({ flow: Math.round(flow[great[1]!]!), path: greatPath, great: true });
console.log(`${rivers.length} rivers, ${rivers.reduce((s, r) => s + r.path.length, 0)} points; ${lakes.length} lakes; the largest river carries ${Math.round(Math.max(...rivers.map((r) => r.flow)))}`);

// ---------------------------------------------------------------------------------------------------------- borders
/** Ground already taken by a border, and next to one: two borders may meet at a point, but not run side by side. */
const taken = new Float32Array(CELLS);
const take = (cells: readonly number[]): void => { for (const k of cells) { taken[k] = 40; for (const n of NEIGHBOURS) taken[k + n] = Math.max(taken[k + n]!, 5); } };
take(great);
function route(course: Course): XY[] {
  const from = course.from ?? course.fromSea!, to = course.to ?? course.toSea!, guide = [from, ...(course.via ?? []), to];
  if (course.straight) return [from, to];
  const a = cellOf(from), b = cellOf(to), cost = new Float64Array(CELLS).fill(Infinity), back = new Int32Array(CELLS).fill(-1); cost[a] = 0; heap.size = 0; heap.push(0, a);
  while (heap.size) {
    const k = heap.pop(); if (k === b) break;
    for (let n = 0; n < 8; n++) {
      const m = k + NEIGHBOURS[n]!, i = m % COLS, j = Math.floor(m / COLS);
      if (i < 1 || j < 1 || i > COLS - 2 || j > ROWS - 2) continue;
      const off = toPath(X(m), Y(m), guide);
      if (off > 26) continue;
      let price = land[m] ? 1 : 1.3;
      if (riverCell[m] && riverCell[k] && (receiver[k] === m || receiver[m] === k)) price = 0.22;
      else if (land[m]) {
        // A watershed gathers no water and stands above the country on both sides of it.
        const over = height[m]! - (height[m + 6]! + height[m - 6]! + height[m + 6 * COLS]! + height[m - 6 * COLS]!) / 4;
        price -= 0.62 * ease(over / 240) * (flow[m]! < 2.5 ? 1 : 0.35);
        price += 0.5 * (riverCell[m] ? 1 : 0);
      }
      price += (off / (course.width ?? 17)) ** 2 * 0.4 + 0.45 * noise(X(m) / 5, Y(m) / 5, 81) + 0.3 * noise(X(m) / 13, Y(m) / 13, 82);
      price = Math.max(0.15, price);
      if (m !== b) price += taken[m]!;
      const total = cost[k]! + price * STEPS[n]!;
      if (total < cost[m]!) { cost[m] = total; back[m] = k; heap.push(total, m); }
    }
  }
  const cells: number[] = []; for (let k = b; k !== -1; k = back[k]!) cells.push(k);
  if (cells.at(-1) !== a) throw new Error(`No way from ${from} to ${to}.`);
  take(cells);
  const path = cells.reverse().map(place); path[0] = from; path[path.length - 1] = to;
  return simplify(curve(relax(path)), 0.05);
}
const borders: Record<string, XY[]> = Object.fromEntries(Object.entries(BORDERS).map(([id, courses]) => [id, courses.flatMap((course, i) => route(course).slice(i ? 1 : 0)).map(([x, y]) => [round(x), round(y)] as XY)]));
const before = JSON.parse(readFileSync(resolve('data/world-survey.json'), 'utf8')) as { borders: Record<string, XY[]> };
for (const id of SETTLED) borders[id] = before.borders[id]!;
borders.marseilleGerman = [...greatPath, GREAT_RIVER.at(-1)!];
{ // Algeria, the one country without a coast, lies between the Ottoman lands and Ethiopia from Nigeria down to Germany, so that those two do not touch.
  const length = (path: readonly XY[]): number => path.slice(1).reduce((sum, p, n) => sum + Math.hypot(p[0] - path[n]![0], p[1] - path[n]![1]), 0);
  /** Cuts a border at the point nearest to a distance from its end, or from its start. */
  const cut = (id: string, distance: number, fromStart = false): [XY[], XY[]] => {
    const path = borders[id]!, goal = fromStart ? distance : length(path) - distance, at = path.reduce((best, _, n) => Math.abs(length(path.slice(0, n + 1)) - goal) < Math.abs(length(path.slice(0, best + 1)) - goal) ? n : best, 1);
    return [path.slice(0, at + 1), path.slice(at)];
  };
  const [nigeriaOttoman, northWest] = cut('nigeriaOttoman', ALGERIA.nigeria[0]), [nigeriaEthiopia, northEast] = cut('nigeriaEthiopia', ALGERIA.nigeria[1]);
  const [ottomanGerman, southWest] = cut('ottomanGerman', ALGERIA.germany[0]), [southEast, ethiopiaGerman] = cut('ethiopiaGerman', ALGERIA.germany[1], true);
  const side = (from: XY, corners: XY[], to: XY): XY[] => { const stops = [from, ...corners, to]; return stops.slice(1).flatMap((stop, n) => route({ from: stops[n]!, to: stop, width: 4 }).slice(n ? 1 : 0)).map(([x, y]) => [round(x), round(y)]); };
  const made: Record<string, XY[]> = { nigeriaOttoman, nigeriaEthiopia, ottomanGerman, ethiopiaGerman, algeriaOttoman: side(northWest[0]!, ALGERIA.west, southWest[0]!) };
  // The western side takes the place of the border that the two used to share, and the others come last: the order decides on the small bends, see `buildWorld`.
  const all = Object.entries(borders).map(([id, path]): [string, XY[]] => id === 'ottomanEthiopia' ? ['algeriaOttoman', made.algeriaOttoman!] : [id, made[id] ?? path]);
  for (const id of Object.keys(borders)) delete borders[id];
  Object.assign(borders, Object.fromEntries(all), { algeriaEthiopia: side(northEast[0]!, ALGERIA.east, southEast.at(-1)!), nigeriaAlgeria: [...northWest, ...[...northEast].reverse().slice(1)], algeriaGerman: [...southWest, ...southEast.slice(1)] });
}
console.log(`${Object.keys(borders).length} borders, ${Object.values(borders).reduce((s, p) => s + p.length, 0)} points`);

// ----------------------------------------------------------------------------------------------------------- relief
/** Heights in 90 steps, finer low down, and for the sea the distance from the coast. Each is written as its difference from what its neighbours suggest. */
const LEVELS = 90, tone = new Int16Array(CELLS);
const offshore = new Float64Array(CELLS);
{ // distance to land, in cells, by two sweeps
  for (let k = 0; k < CELLS; k++) offshore[k] = land[k] ? 0 : 1e6;
  const pass = (k: number, ns: number[]): void => { for (const n of ns) { const m = NEIGHBOURS[n]!; if (k + m >= 0 && k + m < CELLS && Math.abs((k + m) % COLS - k % COLS) < 2) offshore[k] = Math.min(offshore[k]!, offshore[k + m]! + STEPS[n]!); } };
  for (let k = 0; k < CELLS; k++) pass(k, [1, 3, 6, 7]); for (let k = CELLS - 1; k >= 0; k--) pass(k, [0, 2, 4, 5]);
}
for (let k = 0; k < CELLS; k++) tone[k] = land[k] ? Math.max(1, Math.round(LEVELS * Math.sqrt(Math.min(1, Math.max(0, height[k]!) / 2900)))) : -Math.min(12, Math.round(Math.sqrt(offshore[k]! * (0.75 + 0.5 * noise(X(k) / 40, Y(k) / 40, 71))) * 1.5));
let heights = '';
for (let k = 0; k < CELLS; k++) {
  const i = k % COLS, w = i ? tone[k - 1]! : 0, s = k >= COLS ? tone[k - COLS]! : 0, d = i && k >= COLS ? tone[k - COLS - 1]! : 0;
  const expected = d >= Math.max(w, s) ? Math.min(w, s) : d <= Math.min(w, s) ? Math.max(w, s) : w + s - d, off = tone[k]! - expected;
  // Printable characters from '#', small differences first, leaving out the backslash.
  const code = 35 + (off > 0 ? off * 2 - 1 : -off * 2); heights += String.fromCharCode(code >= 92 ? code + 1 : code);
}
writeFileSync(resolve('data/world-survey.json'), JSON.stringify({ coast, lakes, rivers, borders, relief: { west: WESTERN, south: SOUTHERN, step: 1, columns: COLS, rows: ROWS, top: 2900, levels: LEVELS, heights } }) + '\n');
if (process.env.SURVEY_DEBUG) writeFileSync(process.env.SURVEY_DEBUG, Buffer.from(Float32Array.from(height).buffer));
