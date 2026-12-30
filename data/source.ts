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
  /** What kind of place it is, in a few words, shown under its name on the map. */
  note?: string;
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

// Where the city districts meet one another and the land around them.
const cityNorthCoastY = 24.2;
const fleetPortCorner: GeometryXY = [11.5, 24.3];
const uptownNorthEast: GeometryXY = [12.1, 24.4];
const richmondNorthEast: GeometryXY = [32.4, 25.6];
const manhattanNorthEast: GeometryXY = [6.6, 8.5];
const manhattanCoastX = 8.4;

const [coastFleetPort, coastCityToEast] = splitPathAtY(coastline, cityNorthCoastY);
const [coastCityTo17, coast17ToEast] = splitPathAtY(coastCityToEast, 17);
const [coast17To9, coast9ToEast] = splitPathAtY(coast17ToEast, 9);
const west9 = coast17To9[coast17To9.length - 1]!;
const west17 = coastCityTo17[coastCityTo17.length - 1]!;
const westFleetPort = coastFleetPort[coastFleetPort.length - 1]!;
const coast9To17 = reversePath(coast17To9);
const coast17ToCity = reversePath(coastCityTo17);
const southernCoast = coast9ToEast;
const [coastManhattan, coastManhattanPointToEast] = splitPathAtX(southernCoast, manhattanCoastX);
const coastSplitPoint = coastline.reduce((nearest, point) =>
  Math.abs(point[0] - 28) < Math.abs(nearest[0] - 28) ? point : nearest,
);
const coastSplitIndex = coastManhattanPointToEast.indexOf(coastSplitPoint);
if (coastSplitIndex < 0) throw new Error("The x≈28 coastal vertex must remain on the southern coast path.");
const coastManhattanTo28 = coastManhattanPointToEast.slice(0, coastSplitIndex + 1);
const coast28ToEast = coastManhattanPointToEast.slice(coastSplitIndex);
const manhattanSouthEast = coastManhattan[coastManhattan.length - 1]!;

const manhattanStGermain = curvedBoundary(west9 as GeometryXY, manhattanNorthEast, 0.22, 0.4, 6);
const stGermainCentral = curvedBoundary(manhattanNorthEast, [9, 9], 0.12, 1.7, 3);
const [marketCentral, marketBeverly] = splitPathAtX(windingBoundary([9, 9], [16, 9], 0.65, 2.1), 15);
const centralNorthEast = marketCentral.at(-1)!;
const centralCoastPoint = coastManhattanTo28.reduce((nearest, point) => Math.abs(point[0] - 15) < Math.abs(nearest[0] - 15) ? point : nearest);
const centralCoastIndex = coastManhattanTo28.indexOf(centralCoastPoint);
const centralBeverly = windingBoundary(centralCoastPoint, centralNorthEast, 0.7, 0.7);
const marketHarlem = windingBoundary([16, 9], [16, 17], 0.65, 0.7);
const stGermainUptownFull = windingBoundary(west17 as GeometryXY, [16, 17], 0.75, 1.1);
const [stGermainUptown, marketNorth] = splitPathAtX(stGermainUptownFull, 8.4);
const [marketUptown, marketBrooklyn] = splitPathAtX(marketNorth, 12.3);
const stGermainMarket = windingBoundary(stGermainCentral.at(-1)! as GeometryXY, stGermainUptown.at(-1)! as GeometryXY, 0.55, -1.3);
const uptownBrooklyn = windingBoundary(marketUptown.at(-1)! as GeometryXY, uptownNorthEast, 0.5, 1.9);
const uptownFleetPort = windingBoundary(westFleetPort as GeometryXY, fleetPortCorner, 0.65, 2.5, curvedBoundary(westFleetPort as GeometryXY, fleetPortCorner, 0.2, 2.5));
const uptownReserve = windingBoundary(fleetPortCorner, uptownNorthEast, 0.12, 0.4);
// The line where the city meets the reserve is the edge everyone sees from the air, so it is drawn like a
// surveyed boundary too: no straight runs, no regular waves.
const reserveLine = (controls: readonly XY[], seed: number): XY[] => roughenPath(resamplePath(chaikinOpen(controls, 3), 0.1), 0.12, 1.1, seed, 0.8);
const brooklynReserveFull = reserveLine([uptownNorthEast, [14, 24.8], [16, 25], [18, 25.6], [20, 24.6], [22, 24.9], [24, 25.5], [25.8, 25.8],
  [26.8, 27.2], [28.6, 28.3], [30.8, 27.8], richmondNorthEast], 41);
const [brooklynReserve, richmondReserve] = splitPathAtX(brooklynReserveFull, 21.1);
const fleetPortReserve = windingBoundary(fleetPortCorner, [13, 34], 0.65, 0.5, curvedBoundary(fleetPortCorner, [13, 34], 0.16, 0.5, 6));
const manhattanBeverly = curvedBoundary(manhattanSouthEast as GeometryXY, manhattanNorthEast, 0.16, 1.5, 6);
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
  [28.5, 19.3], [31, 20], [32.6, 22.4], richmondNorthEast], 42);
const [eastCoastTo17, eastUpper] = splitPathAtY(reserveEastRaw, 17);
const [eastLower, eastMiddle] = splitPathAtY(eastCoastTo17, 9);
const reserveEastBoundary = stitchPaths(eastLower, eastMiddle, eastUpper);
const beverlyHarlem = windingBoundary([16, 9], eastLower.at(-1)! as GeometryXY, 0.4, 0.9);
const harlemBrooklynFull = windingBoundary([16, 17], eastMiddle.at(-1)! as GeometryXY, 0.75, 0.9);
const [harlemBrooklyn, harlemRichmond] = splitPathAtX(harlemBrooklynFull, 21.4);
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
  reversePath(coastManhattan),
));
const beverlyRing = closeRing(stitchPaths(
  coastManhattanTo28.slice(centralCoastIndex),
  eastLower,
  reversePath(beverlyHarlem),
  reversePath(marketBeverly),
  reversePath(centralBeverly),
));
const centralRing = closeRing(stitchPaths(coastManhattanTo28.slice(0, centralCoastIndex + 1), centralBeverly,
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
  reversePath(marketBrooklyn),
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
  reversePath(coast17ToCity),
));
const brooklynRing = closeRing(stitchPaths(
  marketBrooklyn,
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
  coastFleetPort,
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
  { id: "manhattan", name: "曼哈顿区", kind: "urban", note: "商业 · 办公", ring: manhattanRing },
  { id: "central", name: "中央区", kind: "urban", note: "商业 · 办公", ring: centralRing },
  { id: "beverly", name: "比弗利区", kind: "urban", note: "世界顶级住宅区 · 近三十年兴起", ring: beverlyRing },
  { id: "st-germain", name: "圣日尔曼区", kind: "urban", note: "昔日富人区 · 今日中产区", ring: stGermainRing },
  { id: "the-market", name: "The Market", kind: "urban", note: "商业 · 部分住宅", ring: theMarketRing },
  { id: "harlem", name: "哈林区", kind: "urban", note: "穷人区 · 部分工业", ring: harlemRing },
  { id: "uptown", name: "上城区", kind: "urban", note: "昔日富人区 · 今日中产区", ring: uptownRing },
  { id: "brooklyn", name: "布鲁克林区", kind: "urban", note: "穷人区 · 部分工业", ring: brooklynRing },
  { id: "richmond", name: "Richmond", kind: "urban", note: "低密度 · 尚未开发完全", ring: richmondRing },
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

/** Central Park: a long north–south strip through the Central district, from its northern blocks down to the shore. */
export const centralPark = { west: 11.5, east: 12.5, top: 8.8, corner: 0.4 } as const;
const centralParkRing: Ring = (() => {
  const { west, east, top, corner } = centralPark;
  const shoreline = 0.03;
  const arc = (cx: number, cy: number, from: number, to: number): XY[] => Array.from({ length: 9 }, (_, index) => {
    const angle = from + (to - from) * index / 8;
    return [cx + Math.cos(angle) * corner, cy + Math.sin(angle) * corner] as const;
  });
  const shore = southernCoast
    .filter(([x]) => x > west + 0.02 && x < east - 0.02)
    .sort((a, b) => a[0] - b[0])
    .map(([x, y]): XY => [x, y + shoreline]);
  return closeRing([
    [east, coastYAtX(east) + shoreline],
    ...arc(east - corner, top - corner, 0, Math.PI / 2),
    ...arc(west + corner, top - corner, Math.PI / 2, Math.PI),
    [west, coastYAtX(west) + shoreline],
    ...shore,
    [east, coastYAtX(east) + shoreline],
  ]);
})();

export const parks: readonly ParkDefinition[] = [
  {
    id: "midtown-park", name: "中城公园", kind: "park",
    ring: [[4.336, 5.482], [5.896, 5.482], [5.896, 7.69], [4.336, 7.69], [4.336, 5.482]],
  },
  { id: "battery-park", name: "炮台公园", kind: "park", ring: batteryParkRing },
  { id: "central-park", name: "中央公园", kind: "park", ring: centralParkRing },
];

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
  { id: "midtown", name: "中城", category: "地段", district: "曼哈顿区", position: [6.7, 5.9] },
  { id: "midtown-park", name: "中城公园", category: "公园", district: "曼哈顿区", position: [5.05, 6.25] },
  { id: "central-park", name: "中央公园", category: "公园", district: "中央区", position: [12, 4.05] },
  { id: "battery-park", name: "炮台公园", category: "公园", district: "曼哈顿区", position: [-1.25, -1.05] },
  { id: "promenade", name: "海滨长廊", category: "地点", district: "曼哈顿区", position: [2.1, coastYAtX(2.1) + 0.025] },
  { id: "star-ferry", name: "天星码头", category: "码头", district: "曼哈顿区", position: [8.1, coastYAtX(8.1) + 0.005] },
  { id: "old-governors-house", name: "旧总督府", category: "古迹", district: "比弗利区", position: [16.7, 4.5] },
  { id: "airport", name: "机场", category: "交通", district: "哈林区", position: [25.5, 12.5] },
  { id: "church", name: "教堂", category: "古迹", district: "曼哈顿区", position: [2.35, 0.45] },
  { id: "republic-monument", name: "共和纪念碑", category: "古迹", district: "上城区", position: [7.1, 19.9] },
  { id: "city-hall", name: "市政府", category: "地标", district: "上城区", position: [7.1, 20.4] },
  { id: "hospital", name: "大医院", category: "地标", district: "上城区", position: [10.1, 21.8] },
  { id: "library", name: "图书馆", category: "地标", district: "上城区", position: [11.2, 20.4] },
  { id: "grand-market", name: "中心集市广场", category: "地标", district: "The Market", position: [13.2, 12.8] },
  { id: "richmond-gardens", name: "Richmond 花园广场", category: "地标", district: "Richmond", position: [25.2, 21.4] },
  { id: "stadium", name: "大球场", category: "地标", district: "圣日尔曼区", position: [5.6, 12.7] },
  { id: "rhinebeck", name: "莱茵贝克", category: "城镇", district: "保留地", position: [15.2, 27.6] },
  { id: "hanover", name: "汉诺威", category: "城镇", district: "保留地", position: [24.6, 26.9] },
  { id: "bethlehem", name: "伯利恒", category: "城镇", district: "保留地", position: [29.4, 17.8] },
  { id: "new-brunswick", name: "新不伦瑞克", category: "城镇", district: "保留地", position: [31.6, 11.3] },
  { id: "north-checkpoint", name: "北部口岸", category: "口岸", district: "北部边境", position: [13, 34] },
];

export const stations: readonly StationDefinition[] = [
  // Manhattan
  { id: "station-battery-park", name: "炮台公园", district: "曼哈顿区", position: [-0.8, -1.25] },
  { id: "station-strait-exchange", name: "海峡交易所", district: "曼哈顿区", position: [0.473172, 0.149533] },
  { id: "station-times-square", name: "时代广场", district: "曼哈顿区", position: [5.908, 5.013] },
  { id: "station-midtown-park", name: "中城公园", district: "曼哈顿区", position: [5.908, 7.129] },
  { id: "station-continental-tower", name: "大陆集团大厦", district: "曼哈顿区", position: [4.627522, 1.762421] },
  { id: "station-exchange-square", name: "交易广场", district: "曼哈顿区", position: [7.425816, 1.860139] },
  // Saint-Germain
  { id: "station-st-germain-south", name: "圣日尔曼南", district: "圣日尔曼区", position: [6.896692, 9.9] },
  { id: "station-st-germain-southeast", name: "圣日尔曼东南", district: "圣日尔曼区", position: [7.501147, 11.6] },
  { id: "station-st-germain", name: "圣日尔曼", district: "圣日尔曼区", position: [8, 13] },
  { id: "station-market-north-road-west", name: "集市北路西", district: "圣日尔曼区", position: [7.9175, 14.1] },
  { id: "station-st-germain-north", name: "圣日尔曼北", district: "圣日尔曼区", position: [7.7975, 15.7] },
  { id: "station-west-shore-avenue", name: "西海滨大道", district: "圣日尔曼区", position: [2, 13.1] },
  { id: "station-west-bank-avenue", name: "西岸大道", district: "圣日尔曼区", position: [3.9, 13] },
  { id: "station-st-germain-west-avenue", name: "圣日尔曼西大道", district: "圣日尔曼区", position: [6.1, 13] },
  { id: "station-st-germain-east", name: "圣日尔曼东", district: "圣日尔曼区", position: [8.75, 12.96] },
  { id: "station-market-north-road", name: "集市北路", district: "The Market", position: [9.75, 15.5] },
  { id: "station-st-germain-northwest", name: "圣日尔曼西北", district: "圣日尔曼区", position: [5.9, 15.6] },
  { id: "station-west-bank-avenue-north", name: "西岸大道北", district: "圣日尔曼区", position: [3.75, 15.1] },
  { id: "station-st-germain-west", name: "圣日尔曼西", district: "圣日尔曼区", position: [3.3, 11.2] },
  { id: "station-st-germain-southwest", name: "圣日尔曼西南", district: "圣日尔曼区", position: [3.45, 9.7] },
  // Central
  { id: "station-central-west", name: "中央区西", district: "中央区", position: [9.7, 2.649039] },
  { id: "station-strait-road", name: "海峡中路", district: "中央区", position: [10.9, 3.065311] },
  { id: "station-central-park", name: "中央公园", district: "中央区", position: [12.56, 3.34] },
  { id: "station-strait-road-east", name: "海峡中路东", district: "中央区", position: [13.3, 3.35] },
  { id: "station-central-east", name: "中央区东", district: "中央区", position: [14, 5.1] },
  { id: "station-central-boulevard-north", name: "中央大道北", district: "中央区", position: [14.35, 7.65] },
  { id: "station-central-south", name: "中央区南", district: "中央区", position: [10.75, 1.2] },
  { id: "station-central-boulevard", name: "中央大道", district: "中央区", position: [10.7, 4.75] },
  { id: "station-central-diagonal", name: "中央斜街", district: "中央区", position: [10.55, 6.35] },
  { id: "station-central-northwest", name: "中央区西北", district: "中央区", position: [10.2, 7.588571] },
  { id: "station-central-park-north", name: "中央公园北", district: "中央区", position: [12, 9.15] },
  { id: "station-central-park-south", name: "中央公园南", district: "中央区", position: [12.56, 0.85] },
  { id: "station-central-diagonal-east", name: "中央斜街东", district: "中央区", position: [12.56, 4.7] },
  { id: "station-central-boulevard-east", name: "中央大道东", district: "中央区", position: [12.6, 6.3] },
  { id: "station-central-north", name: "中央区北", district: "中央区", position: [12.78, 8.15] },
  // The Market
  { id: "station-market-southwest", name: "集市西南", district: "The Market", position: [10.62, 9.15] },
  { id: "station-midtown-extension", name: "中城东延线", district: "The Market", position: [10.75, 10.45] },
  { id: "station-market-west", name: "集市西", district: "The Market", position: [11.05, 11.7] },
  { id: "station-arcade-street", name: "拱廊横街", district: "The Market", position: [11.25, 12.87] },
  { id: "station-market-northwest", name: "集市西北", district: "The Market", position: [11.1, 14.5] },
  { id: "station-market-avenue-south", name: "集市大道南", district: "The Market", position: [13.2, 9.7] },
  { id: "station-market-south", name: "集市南", district: "The Market", position: [13.2, 11.25] },
  { id: "station-grand-market", name: "中心集市广场", district: "The Market", position: [13.2, 12.8] },
  { id: "station-market-middle-road", name: "集市中路", district: "The Market", position: [13.25, 14.2] },
  { id: "station-market-north", name: "集市北", district: "The Market", position: [13.35, 15.75] },
  { id: "station-market-southeast", name: "集市东南", district: "The Market", position: [14.85, 10.36] },
  { id: "station-market-east", name: "集市东", district: "The Market", position: [14.9, 12.85] },
  { id: "station-market-middle-road-east", name: "集市中路东", district: "The Market", position: [14.8, 14.7] },
  { id: "station-market-northeast", name: "集市东北", district: "The Market", position: [14.6, 16.3] },
  // Harlem
  { id: "station-harlem-south", name: "哈林南", district: "哈林区", position: [18.4, 11.67] },
  { id: "station-brooklyn-west-avenue", name: "布鲁克林西大道", district: "哈林区", position: [17.3, 13] },
  { id: "station-harlem-west", name: "哈林西", district: "哈林区", position: [19.7, 13] },
  { id: "station-harlem", name: "哈林", district: "哈林区", position: [22, 13] },
  { id: "station-airport", name: "机场", district: "哈林区", position: [23.442382, 11.907757] },
  { id: "station-harlem-north", name: "哈林北", district: "哈林区", position: [21.3, 15.6] },
  // Uptown, Brooklyn and the Reserve
  { id: "station-uptown-south", name: "上城南", district: "上城区", position: [7.613333, 18.3] },
  { id: "station-city-hall", name: "市政府", district: "上城区", position: [7.45, 20.75] },
  { id: "station-hospital", name: "大医院", district: "上城区", position: [10.55, 22.1] },
  { id: "station-uptown-east", name: "上城东", district: "上城区", position: [11.7, 17.95] },
  { id: "station-library", name: "图书馆", district: "上城区", position: [11.05, 20.05] },
  { id: "station-brooklyn-south", name: "布鲁克林南", district: "布鲁克林区", position: [20.1, 18.3] },
  { id: "station-brooklyn", name: "布鲁克林", district: "布鲁克林区", position: [19.6, 21.13] },
  { id: "station-reserve-south", name: "保留地南", district: "保留地", position: [19.7, 25.4] },
];

/**
 * Six lines. Saint-Germain, the Central district and The Market carry a dense grid of them; Beverly has none.
 * Inside Manhattan every route keeps to a road; outside it lines only meet at stations.
 */
export const transitLines: readonly TransitLineDefinition[] = [
  {
    id: "U1", color: "#D32F2F",
    stations: ["station-battery-park", "station-strait-exchange", "station-times-square", "station-midtown-park",
      "station-st-germain-south", "station-st-germain-southeast", "station-st-germain", "station-market-north-road-west",
      "station-st-germain-north", "station-uptown-south", "station-city-hall", "station-hospital"],
    routes: {
      "station-battery-park>station-strait-exchange": [[-0.8, -1.25], [-0.05, -1.25], [-0.05, -0.65], [0.473172, 0.149533]],
      "station-strait-exchange>station-times-square": [
        [0.473172, 0.149533], [1.5, 0.75], [2.8, 1.6], [3.7, 2.5], [4.5, 3.35], [5.908, 5.013],
      ],
      "station-times-square>station-midtown-park": [[5.908, 5.013], [5.908, 7.129]],
      "station-st-germain-north>station-uptown-south": [[7.7975, 15.7], [7.7, 17], [7.613333, 18.3]],
      "station-city-hall>station-hospital": [[7.45, 20.75], [8, 21], [9.4, 22], [10.55, 22.1]],
    },
  },
  {
    id: "U2", color: "#1976D2",
    stations: ["station-strait-exchange", "station-continental-tower", "station-exchange-square", "station-central-west",
      "station-strait-road", "station-central-park", "station-strait-road-east", "station-central-east",
      "station-central-boulevard-north", "station-market-southeast", "station-market-east", "station-market-middle-road-east",
      "station-market-northeast"],
    routes: {
      "station-strait-exchange>station-continental-tower": [
        [0.473172, 0.149533], [1.5, 0.75], [2.8, 1.6], [4.627522, 1.762421],
      ],
      "station-continental-tower>station-exchange-square": [
        [4.627522, 1.762421], [5.4, 1.79], [6.4, 1.82], [7.425816, 1.860139],
      ],
      "station-strait-road-east>station-central-east": [[13.3, 3.35], [14.05, 3.8], [14, 5.1]],
    },
  },
  {
    id: "U3", color: "#388E3C",
    stations: ["station-times-square", "station-central-northwest", "station-central-park-north", "station-market-avenue-south",
      "station-market-southeast", "station-harlem-south", "station-harlem", "station-harlem-north", "station-brooklyn-south",
      "station-brooklyn", "station-reserve-south"],
    routes: {
      "station-times-square>station-central-northwest": [[5.908, 5.013], [9, 6.8], [10.2, 7.588571]],
      "station-central-northwest>station-central-park-north": [[10.2, 7.588571], [11.1, 8.35], [12, 9.15]],
    },
  },
  {
    id: "U4", color: "#7B1FA2",
    stations: ["station-central-park-south", "station-central-park", "station-central-diagonal-east", "station-central-boulevard-east",
      "station-central-north", "station-market-avenue-south", "station-market-south", "station-grand-market",
      "station-market-middle-road", "station-market-north", "station-uptown-east", "station-library", "station-hospital"],
  },
  {
    id: "U5", color: "#F57C00",
    stations: ["station-west-shore-avenue", "station-west-bank-avenue", "station-st-germain-west-avenue", "station-st-germain",
      "station-st-germain-east", "station-arcade-street", "station-grand-market", "station-market-east",
      "station-brooklyn-west-avenue", "station-harlem-west", "station-harlem", "station-airport"],
    routes: {
      "station-harlem>station-airport": [[22, 13], [22.9, 12.6], [23.442382, 11.907757]],
    },
  },
  {
    id: "U6", color: "#0097A7",
    stations: ["station-central-south", "station-strait-road", "station-central-boulevard", "station-central-diagonal",
      "station-central-northwest", "station-market-southwest", "station-midtown-extension", "station-market-west",
      "station-arcade-street", "station-market-northwest", "station-market-north-road", "station-st-germain-north",
      "station-st-germain-northwest", "station-west-bank-avenue-north", "station-west-bank-avenue", "station-st-germain-west",
      "station-st-germain-southwest"],
    routes: {
      "station-market-northwest>station-market-north-road": [[11.1, 14.5], [10.75, 15.2], [9.75, 15.5]],
      "station-st-germain-northwest>station-west-bank-avenue-north": [[5.9, 15.6], [4.4, 15.5], [3.75, 15.1]],
      "station-west-bank-avenue-north>station-west-bank-avenue": [[3.75, 15.1], [3.62, 14.2], [3.9, 13]],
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
  "st-germain": [0, 9, 8.7, 17],
  "the-market": [8.7, 9, 16, 17],
  "harlem": [16, 9, 28, 17],
  "uptown": [0, 17, 12.3, 24.3],
  "brooklyn": [12.3, 17, 21.3, 25],
  "richmond": [21.3, 17, 31.5, 28],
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
  "st-germain": [[5.2, 10.7]],
  "the-market": [[13.2, 13.4]],
  richmond: [[26.6, 22.6]],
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

/** Four small towns, far apart: the reserve is farmland and woods with little else in it. */
export const reserveTownCenters: readonly { id: string; position: XY }[] = [
  { id: "reserve-town-01", position: [15.2, 27.6] },
  { id: "reserve-town-02", position: [24.6, 26.9] },
  { id: "reserve-town-03", position: [29.4, 17.8] },
  { id: "reserve-town-04", position: [31.6, 11.3] },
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
  { id: "market-brooklyn", coordinates: marketBrooklyn },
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
