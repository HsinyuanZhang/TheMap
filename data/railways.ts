import { chaikinOpen, resamplePath, type XY } from "./geometry";
import { monacoStation } from "./stations-main";

export interface Railway { id: string; name: string; roadClass: "rail" | "rail-tunnel"; width: number; coordinates: readonly XY[]; }
const track = (controls: readonly XY[]): XY[] => resamplePath(chaikinOpen(controls, 4), 0.15);
const [x, y] = monacoStation.center, south: XY = [x, y - monacoStation.width / 2], north: XY = [x, y + monacoStation.width / 2];
/** Where the line from Hollywood goes under the strait and comes up again. */
export const railTunnel: readonly [XY, XY] = [[-10.75, 11.1], [4.7, 12.05]];
/** Marseille's own station stands by its harbour. */
export const marseilleStation: XY = [107.9, -17.4];

/**
 * The railways that meet in Monaco station. The coast line follows the shore from Marseille, skirts the Beverly hills by the sea
 * and turns north for the station; one branch goes on to the Fleet Port's harbour, another under the strait to the docks on Baltimore Island.
 */
export const railways: readonly Railway[] = [
  { id: "rail-coast", name: "滨海铁路", roadClass: "rail", width: 0.02, coordinates: track([south, [x, 11.3], [15.5, 9.8], [15.4, 7.2], [15.35, 4.6], [15.4, 2.9], [15.75, 1.7], [16.9, 0.75], [18.4, 0.1], [20.2, 0.3], [21.8, 1.15], [23.6, 1.6], [25.4, 1.3], [27, 0.45], [28.8, 0.05],
    [30.6, 0.3], [32.4, 1.4], [34.3, 1.9], [36.4, 2.3], [38.9, 1.5], [41.2, -0.8], [43.6, -0.5], [46.6, 0.3], [49.6, -1.7], [52.4, -4], [55.4, -5.7], [58.2, -3.9], [60.8, -2.4], [63.6, -4.3], [66.2, -6.3], [70.6, -4.9], [74.2, -6.6], [77.8, -9.2], [82, -9.9], [86, -9.6],
    [89.6, -12], [92, -15.6], [94.4, -18], [97.4, -18.9], [100.4, -17], [103.4, -14.9], [106, -13.6], [108.2, -14.6], marseilleStation]) },
  { id: "rail-fleet-port", name: "舰队港支线", roadClass: "rail", width: 0.02, coordinates: track([north, [x - 0.02, 13.6], [15.1, 14.6], [15.3, 16], [15, 17.8], [14.1, 19.8], [13, 21.9], [12.3, 23.7], [11.5, 25.6], [10.1, 26.9], [8.3, 27.25], [6.6, 27.75], [5, 27.7]]) },
  { id: "rail-hollywood-west", name: "", roadClass: "rail", width: 0.02, coordinates: track([[-12.19, 9.2], [-12.1, 10.1], [-11.75, 10.9], railTunnel[0]]) },
  { id: "rail-strait-tunnel", name: "", roadClass: "rail-tunnel", width: 0.02, coordinates: track([railTunnel[0], [-9.6, 11.3], [-6.5, 11.25], [-2.5, 11.6], [1.5, 11.95], railTunnel[1]]) },
  { id: "rail-hollywood-east", name: "港口支线", roadClass: "rail", width: 0.02, coordinates: track([railTunnel[1], [6.6, 12.1], [8.6, 12], [10.6, 11.95], [12.4, 12], [13.9, 11.75], [14.8, 11.45], [x - 0.02, 11.75], south]) },
];
