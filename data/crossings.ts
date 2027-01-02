import { chaikinOpen, type XY } from "./geometry";

/** A smooth curve along the given points: a road outside town, or a sea route as a ship steers it. Its ends stay where they are. */
const course = (points: readonly XY[]): XY[] => chaikinOpen(points, 3);

/**
 * The ways across Monaco's borders and on from Marseille, in km. Inside Monaco the roads, railways and stations are drawn in full;
 * beyond it only the lines themselves, the border posts and the terminals, since the cities abroad are shown only in outline.
 *
 * Both Monaco and Marseille belong to Germany, so the border between them is one of customs only: Monaco is a free port with its own
 * low taxes. The borders with the Ottoman Empire and with Svea are state borders, with passport control.
 */
export interface Crossing {
  id: string; name: string;
  /** `trunk` is an ordinary main road across open country; `bridge` carries both road and railway. */
  roadClass: "motorway" | "trunk" | "bridge" | "ferry";
  width: number; coordinates: readonly XY[];
  /** Whether it has a page of its own. */
  page?: true;
}
/** Where the coast motorway leaves the city's A2 and A3, and the junction north of Marseille where the road to Germany branches off. */
export const EAST_BORDER: XY = [41, 4], MARSEILLE_JUNCTION: XY = [107.4, -10.9];
/** The two ends of the Kaiser Bridge over the great river, which carries the motorway on top and the railway below. */
export const KAISER_BRIDGE: readonly [XY, XY] = [[110.2, -9.4], [112, -5.8]];

export const crossings: readonly Crossing[] = [
  { id: "marseille-motorway", name: "滨海高速", roadClass: "motorway", width: 0.05, page: true, coordinates: course([EAST_BORDER, [46, 3.2], [52, 0.5], [58, -1.2], [64, -1.5], [70, -1.8], [76, -3], [82, -4.6], [88, -6.5], [93, -8.5], [98, -9.8], [103, -10.6], MARSEILLE_JUNCTION, KAISER_BRIDGE[0]]) },
  { id: "marseille-spur", name: "", roadClass: "motorway", width: 0.04, coordinates: course([MARSEILLE_JUNCTION, [108.7, -12.4], [109.2, -14.9]]) },
  { id: "kaiser-bridge", name: "皇帝大桥", roadClass: "bridge", width: 0.06, page: true, coordinates: [KAISER_BRIDGE[0], [111.1, -7.6], KAISER_BRIDGE[1]] },
  { id: "reich-motorway", name: "帝国高速", roadClass: "motorway", width: 0.05, page: true, coordinates: course([KAISER_BRIDGE[1], [114, -3.6], [118.5, -0.6], [126, 2.4], [138, 3.4], [152, 2], [168, -1], [185, -3]]) },
  { id: "desert-road", name: "沙漠公路", roadClass: "trunk", width: 0.03, page: true, coordinates: course([[13, 36], [12.6, 38], [10.8, 41], [9.3, 44.5], [8.7, 48], [8.9, 51.5], [8, 54.2], [6.8, 56.2]]) },
  { id: "svea-road", name: "斯维阿公路", roadClass: "trunk", width: 0.03, page: true, coordinates: course([[-27.9, 12.3], [-29.6, 11.2], [-31.2, 7], [-32, 1], [-33, -6], [-35, -14], [-38, -22], [-43, -30], [-50, -36], [-58, -40]]) },
  { id: "alexandria-line", name: "亚历山大航线", roadClass: "ferry", width: 0.02, page: true, coordinates: course([[8.1, -0.6], [6.2, -2.6], [2.5, -3.9], [-1.5, -4.2], [-4.6, -1.5], [-5, 10], [-5, 25], [-4.6, 38], [-4.2, 48], [0.5, 53.8], [3.4, 56.2]]) },
  { id: "magyar-line", name: "马扎儿航线", roadClass: "ferry", width: 0.02, page: true, coordinates: course([[103.6, -18.2], [100.5, -20], [97.5, -27], [98.5, -60], [104, -95], [128, -134], [157.5, -161], [200, -168], [242, -166], [262, -180], [275, -181], [292, -161], [299, -140], [309, -110], [312, -60], [310, 0], [306, 45], [299, 64], [291, 70.5], [286.6, 75.4]]) },
];
