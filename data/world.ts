import { featureCollection, intersect, multiPolygon, polygon } from "@turf/turf";
import { germanCities } from "./germany";
import { closeRing, resamplePath, chaikinOpen, reversePath, roughenPath, stitchPaths, type XY } from "./geometry";
import { portIslets, portIsland } from "./hollywood";
import survey from "./world-survey.json";

/**
 * The world around Monaco, after the author's hand-drawn sketch. `scripts/survey-world.ts` works out its coasts, relief,
 * rivers and borders; here they are put together into countries and joined to the coast and borders of Monaco itself.
 * Monaco, Hollywood and Marseille keep their true size, and everything else was drawn at twice the size of the sketch.
 */
/** Places of the wider world that have a page of their own. */
export const worldPlaces: readonly { id: string; name: string; category: string; district: string; position: [number, number] }[] = [
  { id: "alexandria", name: "亚历山大港", category: "城市", district: "奥斯曼", position: [6.2, 56.4] },
  { id: "nile", name: "尼罗河", category: "河流", district: "奥斯曼", position: [96, 95] },
  // The passenger quay in Marseille's old harbour, where the ships to Magyar leave.
  { id: "marseille-old-port", name: "马赛老港", category: "交通", district: "马赛", position: [104.2, -18.4] },
  ...Object.entries(germanCities).map(([id, { name, position }]) => ({ id, name, category: "城市", district: "德意志", position: [position[0], position[1]] as [number, number] })),
];
export interface WorldLand { kind: "foreign" | "ottoman" | "marseille" | "hollywood"; id?: string; name?: string; ring: readonly XY[]; /** Further pieces of the same country, mostly islands. */ islands?: readonly (readonly XY[])[]; }
/** `left` and `right` are the countries on either side, looking along the line; Monaco is "monaco". */
export interface WorldBorder { id: string; left: string; right: string; coordinates: readonly XY[]; }
export interface WorldRiver { id: string; flow: number; /** The great river, which is also the border between Marseille and Germany. */ great?: true; /** The Nile, and the arms of its delta. */ nile?: true; coordinates: readonly XY[]; }

interface Territory { northWest: XY; northEast: XY; southEast: XY; northernBorder: readonly XY[]; easternBorder: readonly XY[]; monaco: readonly XY[]; }
interface Country { kind: WorldLand["kind"]; id?: string; name?: string; /** Round the country with its land on the left: borders ("-" if walked backwards) and points at sea. */ outline: (string | XY)[]; }

const COUNTRIES: readonly Country[] = [
  { kind: "ottoman", id: "ottoman", name: "奥斯曼", outline: ["north", "ottomanMarseille", "ottomanGerman", "-algeriaOttoman", "-nigeriaOttoman", [-9, 200], [-11, 60], [-9, 36]] },
  { kind: "marseille", id: "marseille", name: "马赛", outline: ["-east", [35, -12], [37, -50], [84, -50], [98, -62], "-marseilleGerman", "-ottomanMarseille"] },
  { kind: "foreign", id: "germany", name: "德意志", outline: ["marseilleGerman", [108, -82], "belgiumGerman", [329, -200], "-serbiaGerman", "-genoaGerman", "-ethiopiaGerman", "-algeriaGerman", "-ottomanGerman"] },
  { kind: "foreign", id: "nigeria", name: "尼日利亚", outline: ["nigeriaOttoman", "nigeriaAlgeria", "-nigeriaEthiopia", "-nigeriaCongo", [40, 262]] },
  { kind: "foreign", id: "congo", name: "刚果", outline: ["nigeriaCongo", "-congoEthiopia", [290, 262]] },
  { kind: "foreign", id: "ethiopia", name: "埃塞俄比亚", outline: ["congoEthiopia", "nigeriaEthiopia", "algeriaEthiopia", "ethiopiaGerman", "ethiopiaGenoa", [274, 98], [276.5, 110], [276, 125]] },
  // The only country in the world without a coast. It keeps the Ottoman lands and Ethiopia apart.
  { kind: "foreign", id: "algeria", name: "阿尔及利亚", outline: ["algeriaOttoman", "algeriaGerman", "-algeriaEthiopia", "-nigeriaAlgeria"] },
  { kind: "foreign", id: "genoa", name: "热那亚", outline: ["-ethiopiaGenoa", "genoaGerman", "genoaSerbia", [290, 50], [272, 54], [268, 70]] },
  { kind: "foreign", id: "serbia", name: "塞尔维亚", outline: ["-genoaSerbia", "serbiaGerman"] },
  { kind: "foreign", id: "belgium", name: "比利时", outline: ["-belgiumGerman", [100, -200]] },
  { kind: "foreign", id: "magyar-island", name: "马扎儿", outline: [[271, 89], [268, 70], [272, 54], [290, 50], [329, 50], [329, 150], [290, 150], [276, 125], [276.5, 110], [274, 98]] },
  // The five countries of Scandinavia, the western continent.
  { kind: "foreign", id: "svea", name: "斯维阿", outline: ["-hollywood", [-25, 30], [-13, 50], [-13, 250], [-204, 250], [-204, -41], "sveaKarelia", "sveaKalmar", "sveaHolland", [-14, -32], [-14, -10]] },
  { kind: "foreign", id: "kalmar", name: "卡尔玛", outline: ["-sveaKalmar", "kareliaKalmar", "-kalmarCopenhagen", "-hollandKalmar"] },
  { kind: "foreign", id: "karelia", name: "卡累利亚", outline: ["-sveaKarelia", [-204, -41], [-204, -249], [-116, -249], "-kareliaCopenhagen", "-kareliaKalmar"] },
  { kind: "foreign", id: "holland", name: "荷兰", outline: ["hollandKalmar", [-38, -80], "-sveaHolland"] },
  { kind: "foreign", id: "copenhagen", name: "哥本哈根", outline: ["kalmarCopenhagen", "kareliaCopenhagen", [-36, -249], [-36, -148]] },
];

const signedArea = (ring: readonly XY[]): number => ring.reduce((sum, a, i) => { const b = ring[(i + 1) % ring.length]!; return sum + (a[0] * b[1] - b[0] * a[1]) / 2; }, 0);
function inside(point: XY, ring: readonly XY[]): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) result = !result;
  }
  return result;
}
/** The longest stretch of a border that runs over land; what the survey carried on into the sea is left off. */
function ashore(path: readonly XY[], coasts: readonly (readonly XY[])[]): XY[] {
  const cuts: XY[][] = [[]];
  const on = (p: XY): boolean => coasts.some((ring) => inside(p, ring));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const p: XY = k === steps ? b : [a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps];
      if (!on(p)) { if (cuts.at(-1)!.length) cuts.push([]); }
      // Corners are kept, and of the points in between only the first and last of a stretch.
      else { const run = cuts.at(-1)!, corner = k === steps || k === 0; if (corner || !run.length) run.push(p); else if (k < steps && !on([a[0] + (b[0] - a[0]) * (k + 1) / steps, a[1] + (b[1] - a[1]) * (k + 1) / steps])) run.push(p); }
    }
  }
  const length = (run: readonly XY[]): number => run.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - run[i]![0], p[1] - run[i]![1]), 0);
  return cuts.sort((a, b) => length(b) - length(a))[0]!;
}

/** A border as it was surveyed, wandering a little more than the one-kilometre survey tells. */
export function surveyedBorder(id: "ottomanMonaco" | "monacoMarseille", seed: number): XY[] {
  return roughenPath(roughenPath(resamplePath((survey.borders as unknown as Record<string, XY[]>)[id]!, 0.5), 0.5, 2.6, seed, 4), 0.14, 0.7, seed + 1, 1);
}

export function buildWorld({ northWest, northEast, southEast, northernBorder, easternBorder, monaco }: Territory): { land: WorldLand[]; borders: WorldBorder[]; rivers: WorldRiver[]; lakes: readonly (readonly XY[])[] } {
  const coasts = survey.coast as unknown as XY[][];
  // Hollywood: the tip of the western continent, across the strait from Monaco.
  const hollywoodNorth: XY = [-28.5, 20], hollywoodSouth: XY = [-24, 3];
  const line = (controls: readonly XY[], step: number): XY[] => resamplePath(chaikinOpen(controls, 3), step);
  const hollywoodShore = roughenPath(roughenPath(line([hollywoodSouth, [-21, 5.6], [-17, 7], [-12.5, 8], [-9.6, 11.6], [-12, 15], [-17, 17], [-22, 18.2], hollywoodNorth], 0.15), 1.5, 5.5, 92, 2.5), 0.4, 1.4, 95, 1);
  const hollywood = roughenPath(line([hollywoodNorth, [-28.8, 15.5], [-27, 8.5], hollywoodSouth], 0.3), 0.9, 6, 93, 2);

  const lines = new Map<string, readonly XY[]>(Object.entries(survey.borders as unknown as Record<string, XY[]>).filter(([id]) => !["ottomanMonaco", "monacoMarseille"].includes(id)));
  // Seen from close by, a border wanders a little more than the one-kilometre survey tells. Those drawn with a ruler do not, and the great river only a little.
  for (const [index, [id, path]] of [...lines].entries()) if (!["nigeriaCongo", "congoEthiopia"].includes(id)) lines.set(id, roughenPath(resamplePath(path, 0.8), id === "marseilleGerman" ? 0.35 : 0.9, 3.4, 200 + index, 9));
  lines.set("north", northernBorder); lines.set("east", easternBorder); lines.set("hollywood", hollywood);
  // The survey starts the Ottoman border at Monaco's corner, give or take the last digit.
  lines.set("ottomanMarseille", [northEast, ...lines.get("ottomanMarseille")!.slice(1)]);
  for (const [corner, path] of [[northWest, northernBorder[0]], [southEast, easternBorder[0]]] as const) if (!path || Math.hypot(path[0] - corner[0], path[1] - corner[1]) > 1e-6) throw new Error("Monaco's borders must start at its coast.");

  const continents = multiPolygon(coasts.map((ring) => [closeRing(ring) as [number, number][]]));
  const sides = new Map<string, { left?: string; right?: string }>([...lines.keys()].map((id) => [id, {}]));
  const land: WorldLand[] = COUNTRIES.map(({ outline, ...country }) => {
    const ring: XY[] = [];
    for (const part of outline) {
      if (typeof part !== "string") { ring.push(part); continue; }
      const back = part.startsWith("-"), id = back ? part.slice(1) : part, path = lines.get(id);
      if (!path) throw new Error(`Unknown border ${id}.`);
      sides.get(id)![back ? "right" : "left"] = country.id!;
      for (const point of back ? reversePath(path) : path) { const last = ring.at(-1); if (!last || Math.hypot(last[0] - point[0], last[1] - point[1]) > 1e-9) ring.push(point); }
    }
    if (signedArea(ring) <= 0) throw new Error(`The outline of ${country.name} runs the wrong way round.`);
    const shape = intersect(featureCollection([continents, polygon([closeRing(ring) as [number, number][]])] as Parameters<typeof intersect>[0]["features"]));
    if (!shape) throw new Error(`${country.name} has no land.`);
    const pieces = (shape.geometry.type === "Polygon" ? [shape.geometry.coordinates] : shape.geometry.coordinates).map((rings) => {
      if (rings.length > 1) throw new Error(`${country.name} surrounds something.`);
      return closeRing(rings[0]! as unknown as XY[]);
    }).filter((piece) => Math.abs(signedArea(piece)) > 0.4).sort((a, b) => Math.abs(signedArea(b)) - Math.abs(signedArea(a)));
    return { ...country, ring: pieces[0]!, ...(pieces.length > 1 ? { islands: pieces.slice(1) } : {}) };
  });
  land.splice(2, 0, { kind: "hollywood", id: "hollywood", name: "好莱坞区", ring: closeRing(stitchPaths(hollywood, hollywoodShore)), islands: [portIsland, ...portIslets] });
  Object.assign(sides.get("hollywood")!, { left: "hollywood" }); sides.get("north")!.right = "monaco"; sides.get("east")!.left = "monaco";

  const borders = [...lines].map(([id, path]): WorldBorder => {
    const { left, right } = sides.get(id)!;
    if (!left || !right) throw new Error(`Border ${id} has a country on one side only.`);
    return { id: `country-${id}`, left, right, coordinates: ["north", "east", "hollywood"].includes(id) ? path : ashore(path, coasts) };
  });
  // Rivers that would run through the surveyed parts are left out: those have watercourses of their own.
  const home = [monaco, land.find((region) => region.kind === "hollywood")!.ring];
  const rivers = (survey.rivers as unknown as { flow: number; path: XY[]; great?: true; nile?: true }[]).filter(({ path }) => !path.some((point) => home.some((ring) => inside(point, ring))))
    .map(({ flow, path, great, nile }, index) => ({ id: great ? "great-river" : `world-river-${index + 1}`, flow, ...(great ? { great } : {}), ...(nile ? { nile } : {}), coordinates: great ? ashore(lines.get("marseilleGerman")!, coasts) : nile ? ashore(path, coasts) : path }));
  return { land, borders, rivers, lakes: (survey.lakes as unknown as XY[][]).map((ring) => closeRing(ring)) };
}
