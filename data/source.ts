import {
  chaikinOpen,
  closeRing,
  resamplePath,
  roughenPath,
  curvedBoundary,
  windingBoundary,
  reversePath,
  splitPathAtX,
  splitPathAtY,
  stitchPaths,
  type XY as GeometryXY,
} from "./geometry";

export type XY = readonly [number, number];
export type Ring = readonly XY[];

export interface DistrictDefinition {
  id: string;
  name: string;
  kind: "urban" | "military" | "reserve";
  ring: Ring;
}

export interface LandDefinition {
  kind: "monaco" | "ottoman" | "east-region";
  id?: string;
  name?: string;
  ring: Ring;
}

export interface PointDefinition {
  id: string;
  name: string;
  category: string;
  district: string;
  position: XY;
}

export interface StationDefinition {
  id: string;
  name: string;
  district: string;
  position: XY;
}

export interface TransitLineDefinition {
  id: string;
  color: string;
  stations: readonly string[];
  routes?: Readonly<Record<string, Ring>>;
}

export interface RoadDefinition {
  id: string;
  name: string;
  roadClass: "motorway" | "arterial" | "street" | "local" | "hillroad" | "rural";
  width: number;
  coordinates: Ring;
}

export interface ParkDefinition {
  id: string;
  name: string;
  kind: "park";
  ring: Ring;
}

export interface BoundaryDefinition {
  id: string;
  kind: "coastline" | "north-border" | "reserve-city";
  coordinates: Ring;
}

/** Where the coast meets the northern and the eastern land border, and where those two borders meet. */
export const borderNorthWest: XY = [0.4, 34];
export const borderSouthEast: XY = [36.3, 0.4];
export const borderNorthEast: XY = [36.4, 35];

/**
 * The shore from the northern border round the cape to the eastern border. The cape itself, from the foot of
 * St-Germain to the east end of Manhattan, is built up to the water's edge and keeps its surveyed line; the rest
 * is natural coast: a harbour bay under the Fleet Port, shallow bays along the west shore, and headlands where
 * the Beverly hills and the reserve reach the sea.
 */
export const coastlineControls: readonly XY[] = [
  borderNorthWest, [-0.7, 32.7], [-1.5, 31.4],
  [0.2, 30.5], [2.4, 30.1], [4, 29], [4.5, 27.6], [3.3, 26.5], [1.4, 26.2],
  [-0.2, 25.5], [-1.1, 24], [-0.6, 22.4],
  [0.7, 20.9], [1.2, 19.3], [0.5, 17.8],
  [-0.6, 16.3], [-1, 14.6], [0, 13.2], [0.6, 12.1],
  [-0.2, 11], [0.1, 8.6], [-0.35, 6.4], [-0.15, 4.4],
  [-0.8, 2.8], [-1.6, 1.3], [-2.1, -0.2], [-1.9, -1.4], [-1, -2],
  [0.3, -1.85], [1.5, -1.2], [3.1, -0.85], [5, -0.5], [7, -0.25],
  [9, 0.05], [13, 0.3],
  [15.2, 0.7], [17, -0.4], [18.8, -1.3], [20.6, -0.9], [22.2, 0.5], [24, 0.9], [25.8, 0.1],
  [27.6, -0.9], [29.6, -1.2], [31.4, -0.2], [33.2, 0.6], [34.8, 0.1], borderSouthEast,
];

const smoothCoastline = chaikinOpen(coastlineControls, 3);
// The built-up cape lies between these two points of the smoothed shore; only the coast outside it is roughened.
const capeStart = smoothCoastline.findIndex(([x, y]) => x < 1 && y < 10.6);
const capeEnd = smoothCoastline.findIndex(([x, y], index) => index > capeStart && x > 11.4 && y < 2);
if (capeStart < 1 || capeEnd <= capeStart) throw new Error("The cape must lie inside the coastline.");
const naturalShore = (path: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(path, 0.09), 0.16, 1.3, seed, 1.2);

export const coastline: readonly XY[] = [
  ...naturalShore(smoothCoastline.slice(0, capeStart + 1), 11).slice(0, -1),
  ...smoothCoastline.slice(capeStart, capeEnd + 1),
  ...naturalShore(smoothCoastline.slice(capeEnd), 12).slice(1),
] as readonly XY[];

const [coastNorth25, coast25ToEast] = splitPathAtY(coastline, 25);
const [coast25To17, coast17ToEast] = splitPathAtY(coast25ToEast, 17);
const [coast17To9, coast9ToEast] = splitPathAtY(coast17ToEast, 9);
const west9 = coast17To9[coast17To9.length - 1]!;
const west17 = coast25To17[coast25To17.length - 1]!;
const west25 = coastNorth25[coastNorth25.length - 1]!;
const coast9To17 = reversePath(coast17To9);
const coast17To25 = reversePath(coast25To17);
const southernCoast = coast9ToEast;
const [coast9ToManhattanPoint, coastManhattanPointToEast] = splitPathAtX(southernCoast, 9);
const coastSplitPoint = coastline.reduce((nearest, point) =>
  Math.abs(point[0] - 28) < Math.abs(nearest[0] - 28) ? point : nearest,
);
const coastSplitIndex = coastManhattanPointToEast.indexOf(coastSplitPoint);
if (coastSplitIndex < 0) throw new Error("The x≈28 coastal vertex must remain on the southern coast path.");
const coast9To28 = coastManhattanPointToEast.slice(0, coastSplitIndex + 1);
const coast28ToEast = coastManhattanPointToEast.slice(coastSplitIndex);
const manhattanSouthEast = coast9ToManhattanPoint[coast9ToManhattanPoint.length - 1]!;

const manhattanStGermain = curvedBoundary(west9 as GeometryXY, [9, 9], 0.22, 0.4, 6);
const stGermainSouth = windingBoundary([9, 9], [16, 9], 0.65, 2.1);
const [stGermainSouthWest, stGermainSouthEast] = splitPathAtX(stGermainSouth, 10.5);
const [marketCentral, marketBeverly] = splitPathAtX(stGermainSouthEast, 15);
const stGermainCentral = stGermainSouthWest;
const centralNorthEast = marketCentral.at(-1)!;
const centralCoastPoint = coast9To28.reduce((nearest, point) => Math.abs(point[0] - 15) < Math.abs(nearest[0] - 15) ? point : nearest);
const centralCoastIndex = coast9To28.indexOf(centralCoastPoint);
const centralBeverly = windingBoundary(centralCoastPoint, centralNorthEast, 0.7, 0.7);
const marketHarlem = windingBoundary([16, 9], [16, 17], 0.65, 0.7);
const stGermainUptownFull = windingBoundary(west17 as GeometryXY, [16, 17], 0.75, 1.1);
const [stGermainUptown, marketUptown] = splitPathAtX(stGermainUptownFull, 10.5);
const stGermainMarket = windingBoundary(stGermainCentral.at(-1)! as GeometryXY, stGermainUptown.at(-1)! as GeometryXY, 0.55, 1.3);
const uptownBrooklyn = windingBoundary([16, 17], [16, 25], 0.65, 1.9);
const uptownFleetPort = windingBoundary(west25 as GeometryXY, [13, 25], 0.65, 2.5, curvedBoundary(west25 as GeometryXY, [13, 25], 0.2, 2.5));
const uptownReserve = windingBoundary([13, 25], [16, 25], 0.25, 0.4);
// The line where the city meets the reserve is the edge everyone sees from the air, so it is drawn like a
// surveyed boundary too: no straight runs, no regular waves.
const reserveLine = (controls: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(chaikinOpen(controls, 3), 0.1), 0.12, 1.1, seed, 0.8);
const brooklynReserveFull = reserveLine([[16, 25], [18, 25.6], [20, 24.6], [22, 24.9], [24, 25.8], [26, 25.1], [28, 25]], 41);
const [brooklynReserve, richmondReserve] = splitPathAtX(brooklynReserveFull, 22.8);
const fleetPortReserve = windingBoundary([13, 25], [13, 34], 0.65, 0.5, curvedBoundary([13, 25], [13, 34], 0.16, 0.5, 6));
const manhattanBeverly = curvedBoundary(manhattanSouthEast as GeometryXY, [9, 9], 0.16, 1.5, 6);
// Land borders wander the way surveyed borders do, about the lines y = 34 and x = 36. The north border still
// passes through the checkpoint at [13, 34], where the Fleet Port and the reserve meet.
const naturalBorder = (controls: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(chaikinOpen(controls, 3), 0.12), 0.14, 1.6, seed, 1);
const fleetPortNorth = naturalBorder([borderNorthWest, [2.4, 34.5], [4.8, 33.6], [7.4, 34.4], [10.2, 33.5], [13, 34]], 21);
const reserveNorth = naturalBorder([[13, 34], [15.6, 34.6], [18.4, 33.5], [21.5, 34.3], [24.6, 35], [27.8, 33.8], [30.8, 33.2], [33.6, 34.4], borderNorthEast], 22);
const northernBorder = stitchPaths(fleetPortNorth, reserveNorth);
/** The eastern land border, from the coast north to the corner. */
export const easternBorder: readonly XY[] = naturalBorder([borderSouthEast, [35.5, 3.2], [36.6, 6.4], [37, 9.8], [35.8, 13.2], [35.2, 16.8],
  [36.4, 20.2], [37.1, 23.6], [36, 27], [35.4, 30.4], [36.6, 33], borderNorthEast], 23);
// Beyond the territory the neighbours carry on well past any view of the map, with coasts and a mutual border of their own.
const farEdge = { east: 160, north: 150 } as const;
const neighbourBorder = naturalBorder([borderNorthEast, [39.5, 35.9], [43, 34.2], [47, 35.4], [52, 33.6], [57, 34.9], [63, 33], [70, 34.6], [78, 32.8],
  [87, 34.4], [97, 32.6], [108, 34.8], [120, 33.2], [133, 35], [146, 33.4], [farEdge.east, 34.5]], 24);
const reserveEastRaw = reserveLine([coast28ToEast[0]!, [28.2, 2.5], [27.6, 5.5], [28.1, 8.5], [29.2, 11.5], [28.3, 14.5], [27.4, 17.5],
  [28.1, 20.5], [28.9, 23], [28, 25]], 42);
const [eastCoastTo17, eastUpper] = splitPathAtY(reserveEastRaw, 17);
const [eastLower, eastMiddle] = splitPathAtY(eastCoastTo17, 9);
const reserveEastBoundary = stitchPaths(eastLower, eastMiddle, eastUpper);
const beverlyHarlem = windingBoundary([16, 9], eastLower.at(-1)! as GeometryXY, 0.4, 0.9);
const harlemBrooklynFull = windingBoundary([16, 17], eastMiddle.at(-1)! as GeometryXY, 0.75, 0.9);
const [harlemBrooklyn, harlemRichmond] = splitPathAtX(harlemBrooklynFull, 23.0);
const brooklynRichmond = windingBoundary(harlemBrooklyn.at(-1)! as GeometryXY, brooklynReserve.at(-1)! as GeometryXY, 0.5, -1.2);
const farShore = (controls: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(chaikinOpen(controls, 3), 0.2), 0.3, 2.4, seed, 1.5);
const ottomanWestCoast = farShore([borderNorthWest, [-0.8, 35.3], [-2.4, 36.4], [-3, 38.2], [-4.8, 39.9], [-7.6, 40.9], [-8.6, 43.4], [-11.2, 45.6],
  [-14.6, 46.6], [-15.8, 49.6], [-18.6, 52.4], [-22.4, 53.6], [-23.6, 57], [-27, 60], [-31.5, 61.5], [-33, 65.5], [-37, 69], [-42, 71], [-43.5, 76],
  [-48, 80], [-54, 82.5], [-56, 88], [-61, 93], [-68, 96], [-70, 103], [-76, 109], [-84, 113], [-87, 121], [-94, 128], [-103, 133], [-106, 142],
  [-112, farEdge.north]], 31);
const eastRegionSouthCoast = farShore([borderSouthEast, [38.2, -0.4], [40.6, -1.7], [43.4, -1.3], [45.6, 0.5], [48.4, 1.9], [51.6, 1.2], [54.4, -1],
  [57.8, -2.6], [61.5, -1.8], [64.5, 0.6], [68.5, 2.2], [73, 1], [77, -1.6], [82, -3.2], [88, -2], [93, 1], [99, 2.6], [106, 0.8], [112, -2.4],
  [119, -4], [127, -2.2], [134, 1.2], [142, 2.8], [151, 0.6], [farEdge.east, -1.5]], 32);

const manhattanRing = closeRing(stitchPaths(
  manhattanStGermain,
  reversePath(manhattanBeverly),
  reversePath(coast9ToManhattanPoint),
));
const beverlyRing = closeRing(stitchPaths(
  coast9To28.slice(centralCoastIndex),
  eastLower,
  reversePath(beverlyHarlem),
  reversePath(marketBeverly),
  reversePath(centralBeverly),
));
const centralRing = closeRing(stitchPaths(coast9To28.slice(0, centralCoastIndex + 1), centralBeverly,
  reversePath(marketCentral), reversePath(stGermainCentral), reversePath(manhattanBeverly)));
const stGermainRing = closeRing(stitchPaths(
  manhattanStGermain,
  stGermainCentral,
  stGermainMarket,
  reversePath(stGermainUptown),
  reversePath(coast9To17),
));
const theMarketRing = closeRing(stitchPaths(
  marketCentral,
  marketBeverly,
  marketHarlem,
  reversePath(marketUptown),
  reversePath(stGermainMarket),
));
const harlemRing = closeRing(stitchPaths(
  beverlyHarlem,
  eastMiddle,
  reversePath(harlemRichmond),
  reversePath(harlemBrooklyn),
  reversePath(marketHarlem),
));
const uptownRing = closeRing(stitchPaths(
  stGermainUptown,
  marketUptown,
  uptownBrooklyn,
  reversePath(uptownReserve),
  reversePath(uptownFleetPort),
  reversePath(coast17To25),
));
const brooklynRing = closeRing(stitchPaths(
  harlemBrooklyn,
  brooklynRichmond,
  reversePath(brooklynReserve),
  reversePath(uptownBrooklyn),
));
const richmondRing = closeRing(stitchPaths(
  harlemRichmond,
  eastUpper,
  reversePath(richmondReserve),
  reversePath(brooklynRichmond),
));
const fleetPortRing = closeRing(stitchPaths(
  uptownFleetPort,
  fleetPortReserve,
  reversePath(fleetPortNorth),
  coastNorth25,
));
const reserveRing = closeRing(stitchPaths(
  uptownReserve,
  brooklynReserve,
  richmondReserve,
  reversePath(reserveEastBoundary),
  coast28ToEast,
  easternBorder,
  reversePath(reserveNorth),
  reversePath(fleetPortReserve),
));

export const districts: readonly DistrictDefinition[] = [
  { id: "manhattan", name: "曼哈顿区", kind: "urban", ring: manhattanRing },
  { id: "central", name: "中央区", kind: "urban", ring: centralRing },
  { id: "beverly", name: "比弗利区", kind: "urban", ring: beverlyRing },
  { id: "st-germain", name: "圣日尔曼区", kind: "urban", ring: stGermainRing },
  { id: "the-market", name: "The Market", kind: "urban", ring: theMarketRing },
  { id: "harlem", name: "哈林区", kind: "urban", ring: harlemRing },
  { id: "uptown", name: "上城区", kind: "urban", ring: uptownRing },
  { id: "brooklyn", name: "布鲁克林区", kind: "urban", ring: brooklynRing },
  { id: "richmond", name: "Richmond", kind: "urban", ring: richmondRing },
  { id: "fleet-port", name: "舰队港", kind: "military", ring: fleetPortRing },
  { id: "reserve", name: "保留地", kind: "reserve", ring: reserveRing },
];

const monacoRing = closeRing(stitchPaths(
  northernBorder,
  reversePath(easternBorder),
  reversePath(coastline),
));
const ottomanRing = closeRing(stitchPaths(
  northernBorder,
  neighbourBorder,
  [neighbourBorder.at(-1)!, [farEdge.east, farEdge.north], ottomanWestCoast.at(-1)!],
  reversePath(ottomanWestCoast),
));
const eastRegionRing = closeRing(stitchPaths(
  eastRegionSouthCoast,
  [eastRegionSouthCoast.at(-1)!, neighbourBorder.at(-1)!],
  reversePath(neighbourBorder),
  reversePath(easternBorder),
));

export const land: readonly LandDefinition[] = [
  { kind: "monaco", ring: monacoRing },
  { kind: "ottoman", id: "ottoman", name: "奥斯曼", ring: ottomanRing },
  { kind: "east-region", id: "east-region", name: "东邻自治区", ring: eastRegionRing },
];

const batteryParkRing = closeRing([
  [-1.35, -1.52], [-0.12, -1.52], [-0.08, -0.65], [-1.3, -0.65],
  [-1.35, -1.52],
]);

export const parks: readonly ParkDefinition[] = [
  {
    id: "central-park", name: "中央公园", kind: "park",
    ring: [[4.336, 5.482], [5.896, 5.482], [5.896, 7.69], [4.336, 7.69], [4.336, 5.482]],
  },
  { id: "battery-park", name: "炮台公园", kind: "park", ring: batteryParkRing },
];

const coastYAtX = (x: number): number => {
  let southernmost: number | undefined;
  for (let index = 1; index < southernCoast.length; index += 1) {
    const a = southernCoast[index - 1]!;
    const b = southernCoast[index]!;
    if (x < Math.min(a[0], b[0]) || x > Math.max(a[0], b[0]) || Math.abs(a[0] - b[0]) < 1e-10) continue;
    const t = (x - a[0]) / (b[0] - a[0]);
    const candidate = a[1] + (b[1] - a[1]) * t;
    if (southernmost === undefined || candidate < southernmost) southernmost = candidate;
  }
  if (southernmost !== undefined) return southernmost;
  throw new Error("Coastline does not cross the requested x-coordinate.");
};

const promenadeCoordinates: Ring = Array.from({ length: 30 }, (_, index) => {
  const x = 1.5 + index * (7.3 / 29);
  return [x, coastYAtX(x) + 0.025] as const;
});

export const points: readonly PointDefinition[] = [
  { id: "strait-exchange", name: "海峡交易所", category: "地标", district: "曼哈顿区", position: [0, 0] },
  { id: "continental-tower", name: "大陆集团大厦", category: "地标", district: "曼哈顿区", position: [4.3, 1.45] },
  { id: "exchange-square", name: "交易广场", category: "地标", district: "曼哈顿区", position: [7.1, 1.55] },
  { id: "wall-street", name: "华尔街", category: "街道", district: "曼哈顿区", position: [0.35, -0.45] },
  { id: "queens-road", name: "皇后大道", category: "街道", district: "曼哈顿区", position: [2, 3.45] },
  { id: "fifth-avenue", name: "第五大道", category: "街道", district: "曼哈顿区", position: [5.908, 4.2] },
  { id: "broadway", name: "百老汇大道", category: "街道", district: "曼哈顿区", position: [4.5, 3.35] },
  { id: "times-square", name: "时代广场", category: "广场", district: "曼哈顿区", position: [5.908, 5.013] },
  { id: "midtown", name: "中城", category: "地段", district: "曼哈顿区", position: [7.65, 5.9] },
  { id: "central-park", name: "中央公园", category: "公园", district: "曼哈顿区", position: [5.05, 6.25] },
  { id: "battery-park", name: "炮台公园", category: "公园", district: "曼哈顿区", position: [-1.25, -1.05] },
  { id: "promenade", name: "海滨长廊", category: "地点", district: "曼哈顿区", position: [2.1, coastYAtX(2.1) + 0.025] },
  { id: "star-ferry", name: "天星码头", category: "码头", district: "曼哈顿区", position: [8.1, coastYAtX(8.1) + 0.005] },
  { id: "old-governors-house", name: "旧总督府", category: "古迹", district: "比弗利区", position: [16.7, 4.5] },
  { id: "airport", name: "机场", category: "交通", district: "哈林区", position: [25.5, 12.5] },
  { id: "church", name: "教堂", category: "古迹", district: "曼哈顿区", position: [2.35, 0.45] },
  { id: "republic-monument", name: "共和纪念碑", category: "古迹", district: "上城区", position: [7.1, 19.9] },
  { id: "city-hall", name: "市政府", category: "地标", district: "上城区", position: [7.1, 20.4] },
  { id: "hospital", name: "大医院", category: "地标", district: "上城区", position: [10.1, 21.8] },
  { id: "library", name: "图书馆", category: "地标", district: "上城区", position: [12.6, 20.2] },
  { id: "grand-market", name: "中心集市广场", category: "地标", district: "The Market", position: [13.2, 12.8] },
  { id: "richmond-gardens", name: "Richmond 花园广场", category: "地标", district: "Richmond", position: [25.2, 21.4] },
  { id: "north-checkpoint", name: "北部口岸", category: "口岸", district: "北部边境", position: [13, 34] },
];

export const stations: readonly StationDefinition[] = [
  { id: "station-battery-park", name: "炮台公园", district: "曼哈顿区", position: [-0.8, -1.25] },
  { id: "station-strait-exchange", name: "海峡交易所", district: "曼哈顿区", position: [0.473172, 0.149533] },
  { id: "station-times-square", name: "时代广场", district: "曼哈顿区", position: [5.908, 5.013] },
  { id: "station-central-park", name: "中央公园", district: "曼哈顿区", position: [5.908, 7.129] },
  { id: "station-st-germain", name: "圣日尔曼", district: "圣日尔曼区", position: [8, 13] },
  { id: "station-city-hall", name: "市政府", district: "上城区", position: [7.45, 20.75] },
  { id: "station-hospital", name: "大医院", district: "上城区", position: [10.55, 22.1] },
  { id: "station-continental-tower", name: "大陆集团大厦", district: "曼哈顿区", position: [4.627522, 1.762421] },
  { id: "station-exchange-square", name: "交易广场", district: "曼哈顿区", position: [7.425816, 1.860139] },
  { id: "station-beverly", name: "比弗利", district: "比弗利区", position: [18.5, 2.75] },
  { id: "station-beverly-east", name: "比弗利东", district: "比弗利区", position: [26.5, 2.75] },
  { id: "station-harlem", name: "哈林", district: "哈林区", position: [22, 13] },
  { id: "station-brooklyn", name: "布鲁克林", district: "布鲁克林区", position: [22, 21] },
  { id: "station-reserve-south", name: "保留地南", district: "保留地", position: [22, 25.3] },
];

export const transitLines: readonly TransitLineDefinition[] = [
  {
    id: "U1", color: "#D32F2F",
    stations: ["station-battery-park", "station-strait-exchange", "station-times-square", "station-central-park", "station-st-germain", "station-city-hall", "station-hospital"],
    routes: {
      "station-battery-park>station-strait-exchange": [[-0.8, -1.25], [-0.05, -1.25], [-0.05, -0.65], [0.473172, 0.149533]],
      "station-strait-exchange>station-times-square": [
        [0.473172, 0.149533], [1.5, 0.75], [2.8, 1.6], [3.7, 2.5], [4.5, 3.35], [5.908, 5.013],
      ],
      "station-times-square>station-central-park": [[5.908, 5.013], [5.908, 7.129]],
      "station-st-germain>station-city-hall": [[8, 13], [7.7, 17], [7.45, 20.75]],
      "station-city-hall>station-hospital": [[7.45, 20.75], [8, 21], [9.4, 22], [10.55, 22.1]],
    },
  },
  {
    id: "U2", color: "#1976D2",
    stations: ["station-strait-exchange", "station-continental-tower", "station-exchange-square", "station-beverly", "station-beverly-east"],
    routes: {
      "station-strait-exchange>station-continental-tower": [
        [0.473172, 0.149533], [1.5, 0.75], [2.8, 1.6], [4.627522, 1.762421],
      ],
      "station-continental-tower>station-exchange-square": [
        [4.627522, 1.762421], [5.4, 1.79], [6.4, 1.82], [7.425816, 1.860139],
      ],
      "station-exchange-square>station-beverly": [[7.425816, 1.860139], [11, 3.1], [15.3, 2.9], [18.5, 2.75]],
      "station-beverly>station-beverly-east": [[18.5, 2.75], [22, 2.75], [26.5, 2.75]],
    },
  },
  {
    id: "U3", color: "#388E3C",
    stations: ["station-times-square", "station-harlem", "station-brooklyn", "station-reserve-south"],
    routes: {
      "station-times-square>station-harlem": [[5.908, 5.013], [9, 6.8], [12.5, 9.1], [16, 11], [19, 12.3], [22, 13]],
    },
  },
];

export const urbanGrid = {
  grid: { west: 0.2, east: 9.2, south: 3.55, blockWidth: 0.236, blockDepth: 0.074, stepX: 0.26, stepY: 0.092 },
  financial: { bounds: [-2.05, -1.72, 2.0, 2.2] as const, blockWidth: 0.11, blockDepth: 0.085, stepX: 0.132, stepY: 0.105, angleDegrees: 24, roadWidth: 0.019 },
  reclamation: { bounds: [2.75, -1.35, 9.2, 3.43] as const, blockWidth: 0.17, blockDepth: 0.14, stepX: 0.2, stepY: 0.17, angleDegrees: 2, roadWidth: 0.03 },
} as const;

const financialStreetAngle = urbanGrid.financial.angleDegrees * Math.PI / 180;
const financialStreetOrigin: XY = [0.15, 0.75];
const financialStreetV = urbanGrid.financial.bounds[1] + 4 * urbanGrid.financial.stepY
  + urbanGrid.financial.blockDepth + (urbanGrid.financial.stepY - urbanGrid.financial.blockDepth) / 2;
const financialStreetPoint = (u: number): XY => [
  financialStreetOrigin[0] + u * Math.cos(financialStreetAngle) - financialStreetV * Math.sin(financialStreetAngle),
  financialStreetOrigin[1] + u * Math.sin(financialStreetAngle) + financialStreetV * Math.cos(financialStreetAngle),
];
const financialStreetStartU = (-financialStreetOrigin[0] + financialStreetV * Math.sin(financialStreetAngle))
  / Math.cos(financialStreetAngle);
const wallStreetCoordinates: Ring = [
  financialStreetPoint(financialStreetStartU),
  financialStreetPoint(urbanGrid.financial.bounds[2]),
];

export const roads: readonly RoadDefinition[] = [
  { id: "battery-park-access", name: "", roadClass: "local", width: 0.016, coordinates: [[-0.8, -1.25], [-0.8, -1.75]] },
  { id: "A1", name: "A1", roadClass: "motorway", width: 0.05, coordinates: [[3.2, 3.4555], [4, 8], [4, 13], [8, 19], [8, 21], [11, 25], [13, 28], [13, 36]] },
  { id: "A2", name: "A2", roadClass: "motorway", width: 0.05, coordinates: [[7.7, 3.465], [9, 2.35], [18.5, 2.2], [26.5, 2.2], [28, 2.2], [31, 3], [36, 3.7], [41, 4]] },
  { id: "A3", name: "A3", roadClass: "motorway", width: 0.05, coordinates: [[8, 21], [16, 21], [22, 18], [27.8, 16], [29.5, 13], [30, 9], [31, 3], [36, 4], [41, 4]] },
  { id: "fifth-avenue", name: "第五大道", roadClass: "arterial", width: 0.024, coordinates: [[5.908, 3.45], [5.908, 9.2]] },
  { id: "broadway", name: "百老汇大道", roadClass: "arterial", width: 0.034, coordinates: [[2.8, 1.6], [3.7, 2.5], [4.5, 3.35], [5.908, 5.013], [7.2, 6.35], [8.5, 7.7], [9.15, 8.35]] },
  { id: "queens-road", name: "皇后大道", roadClass: "arterial", width: 0.034, coordinates: [[-0.25, 3.45], [1.5, 3.43], [3.5, 3.46], [5.5, 3.5], [7.7, 3.465], [9.25, 3.45]] },
  { id: "wall-street", name: "华尔街", roadClass: "arterial", width: 0.019, coordinates: wallStreetCoordinates },
  { id: "promenade", name: "海滨长廊", roadClass: "arterial", width: 0.008, coordinates: promenadeCoordinates },
  { id: "reclaim-h-eastwest", name: "", roadClass: "local", width: 0.022, coordinates: [[2.8, 1.6], [4.627522, 1.762421], [5.4, 1.79], [6.4, 1.82], [7.425816, 1.860139]] },
  { id: "battery-access", name: "", roadClass: "street", width: 0.018, coordinates: [[-0.8, -1.25], [-0.05, -1.25]] },
  { id: "battery-junction", name: "", roadClass: "street", width: 0.018, coordinates: [[-0.8, -1.31], [-0.8, -1.19]] },
  { id: "battery-link", name: "", roadClass: "street", width: 0.018, coordinates: [[-0.05, -1.25], [-0.05, -0.65]] },
];

export const regionalDistrictBounds = {
  "beverly": [15, 0, 28, 9],
  "st-germain": [0, 9, 10.5, 17],
  "the-market": [10.5, 9, 16, 17],
  "harlem": [16, 9, 28, 17],
  "uptown": [0, 17, 16, 25],
  "brooklyn": [16, 17, 23, 25],
  "richmond": [23, 17, 28, 25],
} as const;

export const generatedBoundaries: readonly BoundaryDefinition[] = [
  { id: "coastline", kind: "coastline", coordinates: coastline },
  { id: "north-border", kind: "north-border", coordinates: northernBorder },
  { id: "reserve-city-uptown", kind: "reserve-city", coordinates: uptownReserve },
  { id: "reserve-city-brooklyn", kind: "reserve-city", coordinates: brooklynReserve },
  { id: "reserve-city-richmond", kind: "reserve-city", coordinates: richmondReserve },
  { id: "reserve-city-east", kind: "reserve-city", coordinates: reserveEastBoundary },
];

export const districtLabelPositions: Readonly<Record<string, readonly XY[]>> = {
  reserve: [[22, 29.5], [32, 14]],
  uptown: [[4, 23]],
  "the-market": [[13.2, 13.4]],
  richmond: [[25.4, 21.6]],
};

export interface RiverDefinition {
  id: string;
  /** Width in metres at the source and at the mouth; it grows evenly along the course. */
  widthStart: number;
  widthEnd: number;
  coordinates: Ring;
}

const waterway = (controls: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(chaikinOpen(controls, 3), 0.08), 0.11, 0.75, seed, 0.3);
const nearestShore = (target: XY): XY => coastline.reduce((best, point) =>
  Math.hypot(point[0] - target[0], point[1] - target[1]) < Math.hypot(best[0] - target[0], best[1] - target[1]) ? point : best);

/**
 * Two unnamed watercourses. The larger rises in the hills beyond the northern border, crosses the reserve and
 * reaches the sea at the head of the Fleet Port's harbour bay, which is why there is a harbour there. The smaller
 * drains the wooded east of the reserve to the south coast. Neither runs through the city itself.
 */
export const rivers: readonly RiverDefinition[] = [
  { id: "river-north", widthStart: 18, widthEnd: 85, coordinates: waterway([[27.5, 41.5], [26.6, 39.2], [25.2, 37.3], [24.9, 35.2], [23.9, 33.4],
    [22.4, 31.8], [20.8, 30.5], [18.9, 29.6], [17, 29.3], [15.4, 29], [13.9, 28.5], [12.4, 28.9], [10.8, 28.4], [9.2, 28.7], [7.6, 28.1],
    [6.1, 28.4], nearestShore([4.3, 28.3])], 51) },
  { id: "river-east", widthStart: 8, widthEnd: 28, coordinates: waterway([[35, 12.4], [33.6, 11], [32.9, 9.2], [32.2, 7], [32.4, 4.8], [33, 2.9],
    [33.3, 1.5], nearestShore([33.2, 0.5])], 52) },
];

export const reserveTownCenters: readonly { id: string; position: XY }[] = [
  { id: "reserve-town-01", position: [15.2, 27.6] },
  { id: "reserve-town-02", position: [21, 28.6] },
  { id: "reserve-town-03", position: [24.6, 26.9] },
  { id: "reserve-town-04", position: [29.6, 29.2] },
  { id: "reserve-town-05", position: [30.4, 23.6] },
  { id: "reserve-town-06", position: [29.4, 17.8] },
  { id: "reserve-town-07", position: [31.6, 11.3] },
  { id: "reserve-town-08", position: [31.9, 1.6] },
];

export const beverlyHills = [
  { center: [16.5, 5.9] as XY, peak: 290, sigmaX: 2.3, sigmaY: 2.15 },
  { center: [19.1, 6.5] as XY, peak: 300, sigmaX: 2.4, sigmaY: 2.15 },
  { center: [21.7, 5.8] as XY, peak: 285, sigmaX: 2.3, sigmaY: 2.15 },
  { center: [24.3, 6.4] as XY, peak: 270, sigmaX: 2.25, sigmaY: 2.15 },
  { center: [26.7, 5.7] as XY, peak: 245, sigmaX: 2.1, sigmaY: 2.05 },
] as const;


const allLandPoints = land.flatMap(({ ring }) => ring);
export const metropolitanBounds = {
  west: Math.min(...allLandPoints.map(([x]) => x)),
  south: Math.min(...allLandPoints.map(([, y]) => y)),
  east: Math.max(...allLandPoints.map(([x]) => x)),
  north: Math.max(...allLandPoints.map(([, y]) => y)),
} as const;

export const internalBoundaries = [
  { id: "manhattan-st-germain", coordinates: manhattanStGermain },
  { id: "manhattan-central", coordinates: manhattanBeverly },
  { id: "st-germain-central", coordinates: stGermainCentral },
  { id: "market-central", coordinates: marketCentral },
  { id: "central-beverly", coordinates: centralBeverly },
  { id: "market-beverly", coordinates: marketBeverly },
  { id: "st-germain-market", coordinates: stGermainMarket },
  { id: "beverly-harlem", coordinates: beverlyHarlem },
  { id: "market-harlem", coordinates: marketHarlem },
  { id: "st-germain-uptown", coordinates: stGermainUptown },
  { id: "market-uptown", coordinates: marketUptown },
  { id: "harlem-brooklyn", coordinates: harlemBrooklyn },
  { id: "harlem-richmond", coordinates: harlemRichmond },
  { id: "brooklyn-richmond", coordinates: brooklynRichmond },
  { id: "uptown-brooklyn", coordinates: uptownBrooklyn },
  { id: "uptown-fleet-port", coordinates: uptownFleetPort },
  { id: "uptown-reserve", coordinates: uptownReserve },
  { id: "brooklyn-reserve", coordinates: brooklynReserve },
  { id: "richmond-reserve", coordinates: richmondReserve },
  { id: "fleet-port-reserve", coordinates: fleetPortReserve },
  { id: "reserve-city-uptown", coordinates: uptownReserve },
  { id: "reserve-city-brooklyn", coordinates: brooklynReserve },
  { id: "reserve-city-richmond", coordinates: richmondReserve },
  { id: "reserve-city-east", coordinates: reserveEastBoundary },
] as const;

export function stationDistrict(id: string): string | undefined {
  return stations.find((station) => station.id === id)?.district;
}

export function coastlineYAtX(x: number): number {
  return coastYAtX(x);
}
