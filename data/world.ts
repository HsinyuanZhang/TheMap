import { chaikinOpen, closeRing, resamplePath, reversePath, roughenPath, stitchPaths, type XY } from "./geometry";

/**
 * The world around Monaco, traced from the author's hand-drawn sketch at 0.2 km to a pixel of the photograph. It is
 * an outline and nothing more: coasts, borders, a range of hills and two cities that are still to be drawn. Only the
 * part that touches the territory was bent, so that it takes up the coast and the borders already surveyed there.
 */
export interface WorldLand { kind: "foreign" | "ottoman" | "east-region" | "marseille" | "hollywood"; id?: string; name?: string; ring: readonly XY[]; }
export interface WorldBorder { id: string; coordinates: readonly XY[]; }

interface Territory { northWest: XY; northEast: XY; southEast: XY; northernBorder: readonly XY[]; easternBorder: readonly XY[]; }

const natural = (controls: readonly XY[], seed: number, amplitude: number, wavelength: number): XY[] =>
  roughenPath(roughenPath(resamplePath(chaikinOpen(controls, 3), 0.35), amplitude, wavelength, seed, 5), amplitude * 0.25, wavelength * 0.22, seed + 40, 2);
const shore = (controls: readonly XY[], seed: number): XY[] => natural(controls, seed, 0.9, 6.5);
const border = (controls: readonly XY[], seed: number): XY[] => natural(controls, seed, 0.5, 8);

export function buildWorld({ northWest, northEast, southEast, northernBorder, easternBorder }: Territory): { land: WorldLand[]; borders: WorldBorder[] } {
  // Where borders reach the sea, going round the eastern continent clockwise from Monaco, and where they meet inland.
  const coastOttomanNorth: XY = [36, 107], coastNorthEast: XY = [124, 98], coastEast: XY = [124, 50], coastEastMiddle: XY = [134, 25],
    coastEastSouth: XY = [140, -1], coastSouth: XY = [112, -68], coastSouthWest: XY = [71, -43], coastMarseilleEast: XY = [56, -9], coastMarseilleWest: XY = [46.5, -3];
  // The sketch has two countries beyond the Ottomans and three names for them, so the larger one is divided here.
  const coastNorth: XY = [82, 124.5], farMeeting: XY = [88, 81.5];
  const regionNorth: XY = [51, 36.8], ottomanSouthEast: XY = [92, 43], eastWest: XY = [102, 45.5], northMeeting: XY = [76.5, 61],
    eastMeeting: XY = [116, 22], marseilleNorthEast: XY = [60.5, 7];

  const shores = {
    ottoman: shore([northWest, [1, 37.5], [4, 43], [9, 49], [16, 57], [22, 69], [26, 82], [29, 95], [33, 103], coastOttomanNorth], 61),
    nigeria: shore([coastOttomanNorth, [41, 115], [49, 121.5], [62, 124.5], [74, 125.2], coastNorth], 62),
    congo: shore([coastNorth, [93, 123], [107, 120], [117, 113], [122, 104], coastNorthEast], 85),
    northEast: shore([coastNorthEast, [126, 91], [130, 83], [131.5, 74], [127, 63], [123, 55], coastEast], 63),
    eastUpper: shore([coastEast, [124.5, 42], [130, 31], coastEastMiddle], 64),
    eastLower: shore([coastEastMiddle, [138, 17], [140.5, 8], coastEastSouth], 65),
    german: shore([coastEastSouth, [140, -10], [142, -20], [146, -29], [149.5, -39], [149, -48], [144, -57], [136, -62], [137, -67], [132, -69.5], [127, -68],
      [125, -64.5], [122, -63.5], [117, -66], coastSouth], 66),
    southWest: shore([coastSouth, [101, -72], [91, -70.5], [81, -63], [74, -54], [70, -48], coastSouthWest], 67),
    germanWest: shore([coastSouthWest, [71.5, -36], [72, -29], [69, -20], [62, -13.5], coastMarseilleEast], 68),
    // Marseille lies round a small natural harbour.
    marseille: roughenPath(resamplePath(chaikinOpen([coastMarseilleEast, [54.4, -9.6], [53, -8.4], [52.4, -5.6], [51.4, -3.4], [50.2, -3.2], [49.6, -5], [48.6, -5.6], [47.4, -4.4], coastMarseilleWest], 3), 0.15), 0.14, 1.6, 69, 1),
    region: shore([coastMarseilleWest, [44.5, -2.6], [42, -2.2], [39, -0.8], southEast], 70),
  };
  const borders = {
    ottomanRegion: border([northEast, [40, 35.9], [45, 35.5], regionNorth], 71),
    ottomanGerman: border([regionNorth, [62, 39], [75, 40.5], ottomanSouthEast], 72),
    northEastGerman: border([ottomanSouthEast, [97, 44.6], eastWest], 73),
    northEastUpper: border([eastWest, [112, 47], coastEast], 74),
    ottomanNorth: border([coastOttomanNorth, [47, 101], [52, 93], [56, 83], [62, 73], [70, 66], northMeeting], 75),
    ottomanNorthEast: border([northMeeting, [84, 53], ottomanSouthEast], 76),
    congoEthiopia: border([coastNorthEast, [111, 93.5], [97, 87.5], farMeeting], 77),
    nigeriaEthiopia: border([farMeeting, [81, 72], northMeeting], 86),
    nigeriaCongo: border([coastNorth, [79, 114], [82.5, 103], [81.5, 93], farMeeting], 87),
    regionGerman: border([regionNorth, [57, 34], [62.5, 28], [64.5, 20], [63.5, 12], marseilleNorthEast], 78),
    marseilleGerman: border([marseilleNorthEast, [59, 1], [57.5, -4], coastMarseilleEast], 79),
    marseilleRegion: border([coastMarseilleWest, [46, 2], [47.5, 8], [52, 11.5], [57, 10], marseilleNorthEast], 80),
    eastUpperGerman: border([eastWest, [98, 37.5], [104, 29.5], eastMeeting], 81),
    eastUpperLower: border([eastMeeting, [125, 24], coastEastMiddle], 82),
    eastLowerGerman: border([eastMeeting, [116.5, 11], [125, 1.5], coastEastSouth], 83),
    southWestGerman: border([coastSouthWest, [80, -37], [91, -37], [92.5, -43], [103, -56], coastSouth], 84),
  };

  // The western continent. Its blunt eastern tip, across the strait, is Monaco's too.
  const hollywoodNorth: XY = [-28.5, 20], hollywoodSouth: XY = [-24, 3];
  const westShore = shore([hollywoodNorth, [-32, 26], [-40, 34], [-50, 37], [-60, 35], [-67.5, 29], [-71, 21], [-74, 16.5], [-81, 15], [-84.5, 9], [-85, 0], [-88, -13],
    [-92, -26], [-98, -40], [-100, -50], [-98, -58], [-92, -66], [-91, -76], [-91, -90], [-88, -102], [-84, -109], [-77, -106], [-68, -101], [-58, -96],
    [-53, -87], [-50, -77], [-49, -68], [-50, -60], [-46, -45], [-42, -32], [-36, -23], [-30, -15], [-27, -6], hollywoodSouth], 91);
  const hollywoodShore = roughenPath(resamplePath(chaikinOpen([hollywoodSouth, [-21, 6.2], [-16.5, 8], [-11.5, 9], [-9.8, 11.6], [-12.5, 15.6], [-17, 17.6], [-22, 18.8], hollywoodNorth], 3), 0.15), 0.2, 1.8, 92, 1.2);
  const hollywoodBorder = border([hollywoodNorth, [-28.8, 15.5], [-27, 8.5], hollywoodSouth], 93);

  const ring = (...paths: (readonly XY[])[]): readonly XY[] => closeRing(stitchPaths(...paths)) as readonly XY[];
  const back = reversePath;
  const island = (controls: readonly XY[], seed: number): readonly XY[] => closeRing(shore([...controls, controls[0]!], seed).slice(0, -1)) as readonly XY[];
  return {
    land: [
      { kind: "ottoman", id: "ottoman", name: "奥斯曼", ring: ring(northernBorder, borders.ottomanRegion, borders.ottomanGerman, back(borders.ottomanNorthEast), back(borders.ottomanNorth), back(shores.ottoman)) },
      { kind: "east-region", id: "east-region", name: "东邻自治区", ring: ring(easternBorder, borders.ottomanRegion, borders.regionGerman, back(borders.marseilleRegion), shores.region) },
      { kind: "marseille", id: "marseille", name: "马赛", ring: ring(borders.marseilleRegion, borders.marseilleGerman, shores.marseille) },
      { kind: "hollywood", id: "hollywood", name: "好莱坞区", ring: ring(hollywoodBorder, hollywoodShore) },
      // Countries the sketch only outlines. The largest is Germany proper. The rest of the western continent has no name yet, and so no id.
      { kind: "foreign", id: "germany", name: "德意志", ring: ring(borders.ottomanGerman, borders.northEastGerman, borders.eastUpperGerman, borders.eastLowerGerman, shores.german, back(borders.southWestGerman), shores.germanWest, back(borders.marseilleGerman), back(borders.regionGerman)) },
      { kind: "foreign", id: "nigeria", name: "尼日利亚", ring: ring(shores.nigeria, borders.nigeriaCongo, borders.nigeriaEthiopia, back(borders.ottomanNorth)) },
      { kind: "foreign", id: "congo", name: "刚果", ring: ring(shores.congo, borders.congoEthiopia, back(borders.nigeriaCongo)) },
      { kind: "foreign", id: "ethiopia", name: "埃塞俄比亚", ring: ring(shores.northEast, back(borders.northEastUpper), back(borders.northEastGerman), back(borders.ottomanNorthEast), back(borders.nigeriaEthiopia), back(borders.congoEthiopia)) },
      { kind: "foreign", id: "serbia", name: "塞尔维亚", ring: ring(shores.eastUpper, back(borders.eastUpperLower), back(borders.eastUpperGerman), borders.northEastUpper) },
      { kind: "foreign", id: "genoa", name: "热那亚", ring: ring(shores.eastLower, back(borders.eastLowerGerman), borders.eastUpperLower) },
      { kind: "foreign", id: "belgium", name: "比利时", ring: ring(shores.southWest, borders.southWestGerman) },
      { kind: "foreign", ring: ring(westShore, back(hollywoodBorder)) },
      { kind: "foreign", id: "magyar-island", name: "马扎尔岛", ring: island([[136, 66], [135.5, 59], [139, 51], [146, 46], [153, 48], [157, 55], [155.5, 61.5], [149, 63.5], [144.5, 69], [140, 70]], 94) },
    ],
    borders: [...Object.entries(borders), ["hollywoodBorder", hollywoodBorder] as const].map(([id, coordinates]) => ({ id: `country-${id}`, coordinates })),
  };
}
