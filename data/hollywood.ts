import { featureCollection, intersect, polygon } from "@turf/turf";
import { chaikinOpen, closeRing, rectangleRing, resamplePath, roughenPath, type XY } from "./geometry";
import { stadiumPlate, stadiums } from "./stadiums";
import { fromSite, portQuay, portSite, studioLots, themePark } from "./hollywood-sites";

export interface HollywoodRoad { id: string; name: string; roadClass: "motorway" | "arterial" | "local" | "rural" | "tunnel" | "bridge" | "rail"; width: number; coordinates: readonly XY[]; }
export interface HollywoodPlace { id: string; name: string; category: string; position: XY; }

/** Passes near the inner points and through the ends. */
const curve = (controls: readonly XY[], step = 0.12): XY[] => resamplePath(chaikinOpen(controls, 4), step);
/** Where the tunnel goes under, on either side of the strait, and the junction it is joined to in Saint-Germain. */
export const tunnelWest: XY = [-10.9, 11.9], tunnelEast: XY = [1.25, 12.75], tunnelJunction: XY = [4, 13];
const square: XY = [-13.4, 12.2], studioGate: XY = [-17.9, 12.75], beside = (a: number, b: number): XY => fromSite(themePark, a, themePark.depth / 2 + b);

const port = (a: number, b: number): XY => fromSite(portSite, a, b);
/** The island: a natural shore with headlands and coves all round, except along the quays. */
const portShore: readonly XY[] = [[2.2, -0.56], [2.42, -0.86], [2.9, -1.02], [3.3, -0.86], [3.2, -0.5], [2.84, -0.28], [2.72, 0.08], [2.94, 0.3], [3.46, 0.34], [3.92, 0.62], [3.74, 0.86], [3.2, 0.82], [2.74, 0.98], [2.5, 0.84], [2.2, 1.02], [2.06, 1.42], [1.5, 1.66], [1, 1.52], [0.72, 1.2], [0.42, 1.06],
  [0.2, 1.3], [0.06, 1.78], [-0.5, 2.02], [-1.2, 2.06], [-1.62, 1.84], [-1.7, 1.46], [-1.94, 1.22], [-2.3, 1.38], [-2.9, 1.36], [-3.3, 1.02], [-3.2, 0.74], [-2.86, 0.62], [-2.7, 0.3], [-2.84, 0.02], [-3.36, -0.14], [-3.82, -0.34], [-3.6, -0.66], [-3, -0.7], [-2.62, -0.96], [-2.24, -0.86], [-1.92, -1.06], [-1.62, -1.42], [-1.26, -1.34], [-1.05, -1.05]];
/** Breaks a line up at every scale, the way the sea does, without moving its ends. */
const weathered = (path: readonly XY[], seed: number): XY[] => [[0.34, 1], [0.17, 0.42], [0.08, 0.17]].reduce<XY[]>((line, [amplitude, wavelength], k) => roughenPath(line, amplitude!, wavelength!, seed + k, 0.2), resamplePath(path, 0.045));
export const portIsland: readonly XY[] = closeRing([...portQuay, ...weathered(chaikinOpen(portShore, 1), 77).slice(1, -1)].map(([a, b]) => port(a, b)));
/** Rocks and islets off its ends. */
export const portIslets: readonly (readonly XY[])[] = ([[-4.25, 0.35, 0.3, 0.17], [4.1, -0.25, 0.2, 0.3], [-2.55, 2.1, 0.24, 0.13]] as const).map(([a, b, along, across], k) => {
  const oval = Array.from({ length: 13 }, (_, i): XY => [a + along * Math.cos(i * Math.PI / 6), b + across * Math.sin(i * Math.PI / 6)]);
  return closeRing(roughenPath(roughenPath(resamplePath(oval, 0.03), 0.12, 0.35, 90 + k, 0.05), 0.05, 0.12, 95 + k, 0.05).map(([x, y]) => port(x, y)));
});
const portRoad = curve([[-13.55, 11.05], [-13.05, 10.3], [-12.65, 9.4], [-12.6, 8.5], [-12.75, 7], [-13.05, 5.6], port(0.95, 1.2), port(0.8, 0.62)]);
const portRail = curve([[-12.05, 11.15], [-12.15, 10.2], [-12.2, 9.2], [-12.2, 8.4], [-12.3, 6.9], [-12.55, 5.5], port(1.6, 1.1), port(1.35, 0.7), port(0.8, 0.47), port(-0.4, 0.46), port(-1.8, 0.46)]);
/** The stretch of a line that crosses the water between Hollywood and its harbour. */
const overWater = (path: readonly XY[]): XY[] => path.filter(([, y]) => y < 8.95 && y > 4.3);

export const hollywoodRoads: readonly HollywoodRoad[] = [
  // The harbour is reached by a road and a railway, each on a bridge of its own.
  { id: "port-road-bridge", name: "", roadClass: "bridge", width: 0.05, coordinates: overWater(portRoad) },
  { id: "port-rail-bridge", name: "", roadClass: "bridge", width: 0.03, coordinates: overWater(portRail) },
  { id: "port-road", name: "", roadClass: "motorway", width: 0.05, coordinates: portRoad },
  { id: "port-rail", name: "", roadClass: "rail", width: 0.02, coordinates: portRail },
  { id: "port-rail-siding", name: "", roadClass: "rail", width: 0.02, coordinates: curve([port(0.55, 0.465), port(0.1, 0.53), port(-0.4, 0.54), port(-1.7, 0.54)]) },
  { id: "port-main", name: "", roadClass: "arterial", width: 0.024, coordinates: curve([port(-1.8, 0.63), port(0.8, 0.62), port(2.1, 0.6)]) },
  ...([[-0.68, -0.9], [0.7, -0.6], [1.68, -0.46]] as const).map(([a, b], index): HollywoodRoad => ({ id: `port-yard-${index + 1}`, name: "", roadClass: "local", width: 0.014, coordinates: curve([port(a, 0.615), port(a, b)]) })),
  // The link across the strait: an open stretch on each side and the tunnel between them.
  { id: "strait-tunnel", name: "跨海隧道", roadClass: "tunnel", width: 0.05, coordinates: curve([tunnelWest, [-8.6, 11.9], [-4.2, 12.6], [-1, 12.7], tunnelEast]) },
  { id: "strait-tunnel-west", name: "", roadClass: "motorway", width: 0.05, coordinates: curve([tunnelWest, [-12, 11.95], square]) },
  { id: "strait-tunnel-east", name: "", roadClass: "motorway", width: 0.05, coordinates: curve([tunnelEast, [2.6, 12.8], tunnelJunction]) },
  // The main street runs on from the tunnel to the foot of the mountains, with a loop round the park and the studios.
  { id: "hollywood-main", name: "", roadClass: "arterial", width: 0.03, coordinates: curve([square, [-15, 12.45], [-16.5, 12.5], studioGate, [-18.9, 12.9], [-20.8, 13.3]]) },
  { id: "hollywood-north", name: "", roadClass: "arterial", width: 0.024, coordinates: curve([square, [-13.3, 13.6], [-14.6, 14.5], [-15.2, 15.3], [-16.6, 16.35], [-18.2, 16.3], [-18.8, 15], [-18.3, 13.8], studioGate]) },
  { id: "hollywood-south", name: "", roadClass: "arterial", width: 0.024, coordinates: curve([square, [-13.25, 11.3], [-14, 10.75], beside(1.3, 0.2), beside(0, 0.3), beside(-1.3, 0.2), [-18.75, 9.3], [-19, 10.3], [-18.5, 11.7], studioGate]) },
  { id: "hollywood-park-gate", name: "", roadClass: "arterial", width: 0.02, coordinates: curve([beside(0.3, -0.12), beside(0.3, 0.27), [-16.2, 11.4], [-15.9, 12.48]]) },
  { id: "hollywood-studio-south", name: "", roadClass: "local", width: 0.014, coordinates: curve([[-18.9, 9.6], [-19.6, 9.35], [-20.5, 9.1], [-21.9, 8.7]]) },
  { id: "hollywood-stadium", name: "", roadClass: "local", width: 0.014, coordinates: curve([[-15.45, 12.47], [-15.42, 12.88], [-15.46, 13.235]]) },
  // One road winds over the mountains.
  { id: "hollywood-mountain-road", name: "", roadClass: "rural", width: 0.01, coordinates: curve([[-20.8, 13.3], [-22, 13.1], [-22.5, 14.2], [-23.4, 13.6], [-23.9, 14.9], [-24.9, 14.3], [-25.2, 12.9], [-26.1, 13.5], [-26.7, 12.4], [-27.9, 12.3]], 0.1) },
];
export const hollywoodPlaces: readonly HollywoodPlace[] = [
  { id: "disneyland", name: "迪士尼乐园", category: "乐园", position: beside(0, -0.15) },
  { id: "film-studios", name: "影视工业区", category: "地段", position: studioLots[0]!.center },
  { id: "hollywood-commerce", name: "好莱坞商业区", category: "地段", position: [-12.5, 12.35] },
  { id: "strait-tunnel", name: "跨海隧道", category: "交通", position: [-10.95, 11.9] },
  ...stadiums.filter((stadium) => stadium.district === "好莱坞区").map((stadium) => ({ id: stadium.id, name: stadium.name, category: "地标", position: stadiumPlate(stadium) })),
  { id: "baltimore-island", name: "巴尔的摩岛（港）", category: "交通", position: port(-0.3, 0.95) },
  { id: "west-checkpoint", name: "西部口岸", category: "口岸", position: [-27.75, 12.55] },
];
/** The ground taken up by the harbour, where it lies on the island. */
const portYard: readonly XY[] = [[-1.05, -1.5], [-1.12, -0.72], [-1.42, -0.5], [-1.46, 0.02], [-1.92, 0.1], [-1.96, 0.7], [-0.6, 0.72], [0.9, 0.68], [2.16, 0.68], [2.34, 0.34], [2.26, -0.3], [2.2, -0.565], [2, -0.8], [2, -1.5]];
/** Outlines of the places, for the ground and for touching them. `shore` is Hollywood's own outline: the park reaches down to the sea. */
export function hollywoodSurfaces(shore: readonly XY[]): { kind: "themepark" | "studio" | "harbour"; id: string; ring: readonly XY[] }[] {
  const { width, depth } = themePark, rx = width / 2, ry = depth / 2;
  // The northern half of the oval, and straight down from its ends past the coast.
  const outline = closeRing([...Array.from({ length: 49 }, (_, i): XY => fromSite(themePark, Math.cos(i * Math.PI / 48) * rx, Math.sin(i * Math.PI / 48) * ry)), fromSite(themePark, -rx, -ry - 1), fromSite(themePark, rx, -ry - 1)]);
  const local = (ring: readonly XY[]) => polygon([closeRing(ring).map(([x, y]) => [x, y])]);
  const park = intersect(featureCollection([local(outline), local(shore)]));
  if (!park || park.geometry.type !== "Polygon") throw new Error("The theme park must lie on the shore in one piece.");
  const yard = intersect(featureCollection([local(portYard.map(([a, b]) => port(a, b))), local(portIsland)]));
  if (!yard || yard.geometry.type !== "Polygon") throw new Error("The harbour must be in one piece.");
  return [
    { kind: "harbour", id: "baltimore-island", ring: closeRing(yard.geometry.coordinates[0]! as unknown as XY[]) },
    { kind: "themepark", id: "disneyland", ring: closeRing(park.geometry.coordinates[0]! as unknown as XY[]) },
    ...studioLots.map(({ center, width, depth, angle }) => ({ kind: "studio" as const, id: "film-studios", ring: rectangleRing(center, width, depth, angle) })),
  ];
}

/** Ships along the quays and in the docks: a hull each, and on it the cargo in a few colours. `tone` picks the colour. */
export const portShips: readonly { tone: number; ring: readonly XY[] }[] = [
  [-0.62, -1.085, 0.42, 0], [-0.172, -0.5, 0.36, 1], [0.246, -0.35, 0.3, 1], [0.7, -0.785, 0.34, 0], [1.118, -0.38, 0.32, 1], [1.492, -0.3, 0.28, 1], [1.9, -0.645, 0.36, 0], [-0.95, -1.8, 0.36, 0], [1.25, -1.45, 0.4, 0],
].flatMap(([a, b, long, upright], ship) => {
  const turn = (along: number, across: number): XY => upright ? port(a! + across, b! + along) : port(a! + along, b! + across);
  const half = long! / 2, beam = 0.03, hull = closeRing([turn(-half, -beam * 0.8), turn(half - 0.06, -beam), turn(half, 0), turn(half - 0.06, beam), turn(-half, beam * 0.8)]);
  const bays = Math.floor((long! - 0.12) / 0.045);
  return [{ tone: 0, ring: hull }, { tone: 1, ring: closeRing([turn(-half + 0.012, -beam * 0.7), turn(-half + 0.04, -beam * 0.7), turn(-half + 0.04, beam * 0.7), turn(-half + 0.012, beam * 0.7)]) },
    ...Array.from({ length: bays }, (_, bay) => { const from = -half + 0.05 + bay * 0.045; return { tone: 2 + (ship * 3 + bay * 2 + (bay >> 1)) % 4, ring: closeRing([turn(from, -beam * 0.78), turn(from + 0.038, -beam * 0.78), turn(from + 0.038, beam * 0.78), turn(from, beam * 0.78)]) }; })];
});
