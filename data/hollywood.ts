import { featureCollection, intersect, polygon } from "@turf/turf";
import { chaikinOpen, closeRing, rectangleRing, resamplePath, type XY } from "./geometry";
import { fromSite, studioLots, themePark } from "./hollywood-sites";

export interface HollywoodRoad { id: string; name: string; roadClass: "motorway" | "arterial" | "local" | "rural" | "tunnel"; width: number; coordinates: readonly XY[]; }
export interface HollywoodPlace { id: string; name: string; category: string; position: XY; }

/** Passes near the inner points and through the ends. */
const curve = (controls: readonly XY[], step = 0.12): XY[] => resamplePath(chaikinOpen(controls, 4), step);
/** Where the tunnel goes under, on either side of the strait, and the junction it is joined to in Saint-Germain. */
export const tunnelWest: XY = [-10.9, 11.9], tunnelEast: XY = [1.25, 12.75], tunnelJunction: XY = [4, 13];
const square: XY = [-13.4, 12.2], studioGate: XY = [-17.9, 12.75], beside = (a: number, b: number): XY => fromSite(themePark, a, themePark.depth / 2 + b);

export const hollywoodRoads: readonly HollywoodRoad[] = [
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
  // One road winds over the mountains.
  { id: "hollywood-mountain-road", name: "", roadClass: "rural", width: 0.01, coordinates: curve([[-20.8, 13.3], [-22, 13.1], [-22.5, 14.2], [-23.4, 13.6], [-23.9, 14.9], [-24.9, 14.3], [-25.2, 12.9], [-26.1, 13.5], [-26.7, 12.4], [-27.9, 12.3]], 0.1) },
];
export const hollywoodPlaces: readonly HollywoodPlace[] = [
  { id: "disneyland", name: "迪士尼乐园", category: "乐园", position: beside(0, -0.15) },
  { id: "film-studios", name: "影视工业区", category: "地段", position: studioLots[0]!.center },
  { id: "hollywood-commerce", name: "好莱坞商业区", category: "地段", position: [-12.5, 12.35] },
  { id: "strait-tunnel", name: "跨海隧道", category: "交通", position: [-10.95, 11.9] },
];
/** Outlines of the places, for the ground and for touching them. `shore` is Hollywood's own outline: the park reaches down to the sea. */
export function hollywoodSurfaces(shore: readonly XY[]): { kind: "themepark" | "studio"; id: string; ring: readonly XY[] }[] {
  const { width, depth } = themePark, rx = width / 2, ry = depth / 2;
  // The northern half of the oval, and straight down from its ends past the coast.
  const outline = closeRing([...Array.from({ length: 49 }, (_, i): XY => fromSite(themePark, Math.cos(i * Math.PI / 48) * rx, Math.sin(i * Math.PI / 48) * ry)), fromSite(themePark, -rx, -ry - 1), fromSite(themePark, rx, -ry - 1)]);
  const local = (ring: readonly XY[]) => polygon([closeRing(ring).map(([x, y]) => [x, y])]);
  const park = intersect(featureCollection([local(outline), local(shore)]));
  if (!park || park.geometry.type !== "Polygon") throw new Error("The theme park must lie on the shore in one piece.");
  return [
    { kind: "themepark", id: "disneyland", ring: closeRing(park.geometry.coordinates[0]! as unknown as XY[]) },
    ...studioLots.map(({ center, width, depth, angle }) => ({ kind: "studio" as const, id: "film-studios", ring: rectangleRing(center, width, depth, angle) })),
  ];
}
