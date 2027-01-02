import { chaikinOpen, resamplePath, type XY } from "./geometry";
import { REPUBLIC_BRIDGE } from "./crossings";
import { germanCities } from "./germany";
import { monacoStation } from "./stations-main";

export interface Railway { id: string; name: string; roadClass: "rail" | "rail-tunnel"; width: number; coordinates: readonly XY[]; /** It crosses a border, and has a page of its own. */ route?: true; }
const track = (controls: readonly XY[]): XY[] => resamplePath(chaikinOpen(controls, 4), 0.15);
/** A main line as an engineer would lay it: long straights, each joined to the next by one even curve of the given radius in km. */
function aligned(corners: readonly (XY | readonly [number, number, number])[]): XY[] {
  const line: XY[] = [];
  corners.forEach(([cx, cy, radius = 0], i) => {
    const before = corners[i - 1], after = corners[i + 1];
    if (!before || !after) { line.push([cx, cy]); return; }
    const unit = ([tx, ty]: readonly number[]): XY => { const length = Math.hypot(tx! - cx, ty! - cy); return [(tx! - cx) / length, (ty! - cy) / length]; };
    const a = unit(before), b = unit(after), half = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1]))) / 2, middle = unit([cx + a[0] + b[0], cy + a[1] + b[1]]);
    const centre: XY = [cx + middle[0] * radius / Math.sin(half), cy + middle[1] * radius / Math.sin(half)], reach = radius / Math.tan(half);
    const from = Math.atan2(cy + a[1] * reach - centre[1], cx + a[0] * reach - centre[0]), to = Math.atan2(cy + b[1] * reach - centre[1], cx + b[0] * reach - centre[0]);
    const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from)), steps = Math.max(2, Math.ceil(Math.abs(turn) * radius / 0.15));
    for (let k = 0; k <= steps; k++) line.push([centre[0] + radius * Math.cos(from + turn * k / steps), centre[1] + radius * Math.sin(from + turn * k / steps)]);
  });
  return resamplePath(line, 0.15);
}
const [x, y] = monacoStation.center, south: XY = [x, y - monacoStation.width / 2], north: XY = [x, y + monacoStation.width / 2];
/** Where the line from Hollywood goes under the strait and comes up again. */
export const railTunnel: readonly [XY, XY] = [[-10.75, 11.1], [4.7, 12.05]];
/** Marseille's own station stands by its harbour. */
export const marseilleStation: XY = [107.9, -17.4];

/** The branch to the Fleet Port's harbour, and the point on it where the line to Alexandria goes straight on. */
const fleetBranch = track([north, [x - 0.02, 13.6], [15.1, 14.6], [15.3, 16], [15, 17.8], [14.1, 19.8], [13, 21.9], [12.3, 23.7], [11.5, 25.6], [10.1, 26.9], [8.3, 27.25], [6.6, 27.75], [5, 27.7]]);
const parting = fleetBranch.findIndex((point) => point[1] > 22.6), [px, py] = fleetBranch[parting]!, [qx, qy] = fleetBranch[parting - 1]!;
const onward = (distance: number): XY => { const step = Math.hypot(px - qx, py - qy); return [px + (px - qx) / step * distance, py + (py - qy) / step * distance]; };

/**
 * The railways that meet in Monaco station. The coast line follows the shore from Marseille, runs straight along the foot of the Beverly hills
 * and turns north for the station; one branch goes on to the Fleet Port's harbour, another under the strait to the docks on Baltimore Island.
 */
export const railways: readonly Railway[] = [
  { id: "rail-coast", name: "滨海铁路", roadClass: "rail", width: 0.02, route: true, coordinates: aligned([south, [15.4, 1, 1.5], [36.4, 2.3, 5], [46.6, 0, 6], [54.5, -4.2, 5], [71, -4.9, 5], [79, -9.2, 5], [87, -9.6, 3], [93, -18.4, 2.5], [97, -18.7, 3], [107.9, -12.3, 1.5], marseilleStation]) },
  { id: "rail-fleet-port", name: "舰队港支线", roadClass: "rail", width: 0.02, coordinates: fleetBranch },
  // North over the border beside the A1's border post, then along the desert road, on its seaward side.
  { id: "alexandria-railway", name: "亚历山大铁路", roadClass: "rail", width: 0.02, route: true, coordinates: aligned([[px, py], [...onward(2.5), 2], [11.7, 36.5, 5], [7.8, 45, 5], [7.7, 51.5, 4], [5.9, 55.7]]) },
  { id: "rail-hollywood-west", name: "", roadClass: "rail", width: 0.02, coordinates: track([[-12.19, 9.2], [-12.1, 10.1], [-11.75, 10.9], railTunnel[0]]) },
  { id: "rail-strait-tunnel", name: "", roadClass: "rail-tunnel", width: 0.02, coordinates: track([railTunnel[0], [-9.6, 11.3], [-6.5, 11.25], [-2.5, 11.6], [1.5, 11.95], railTunnel[1]]) },
  { id: "rail-hollywood-east", name: "港口支线", roadClass: "rail", width: 0.02, coordinates: track([railTunnel[1], [6.6, 12.1], [8.6, 12], [10.6, 11.95], [12.4, 12], [13.9, 11.75], [14.8, 11.45], [x - 0.02, 11.75], south]) },
  // The railway to Germany leaves Marseille station beside the coast line and crosses the great river on the lower deck of the Republic Bridge, a little east of the road.
  { id: "republic-railway", name: "共和国铁路", roadClass: "rail", width: 0.02, route: true, coordinates: aligned([[marseilleStation[0] + 0.15, marseilleStation[1]], [108.05, -12.6, 1.5], [REPUBLIC_BRIDGE[0][0] + 0.11, REPUBLIC_BRIDGE[0][1] - 0.05, 3], [REPUBLIC_BRIDGE[1][0] + 0.11, REPUBLIC_BRIDGE[1][1] - 0.05, 3], [115.2, -3.6, 4], [125, -2.4, 8], [146, -7.4, 10], [166.5, -21, 12], [178.4, -33.8, 8], [germanCities.berlin.position[0] + 0.1, germanCities.berlin.position[1]]]) },
];
