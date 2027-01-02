import type { XY } from "./geometry";

/**
 * Germany's large cities, in km. They are only dots on the map, each where the author put it: Berlin, the capital, inland in the middle; Munich east of it;
 * Frankfurt on the east coast, Dortmund on the south coast and the Ruhr between it and Berlin; Hamburg on the west coast; Essen in the north, towards the
 * Ottoman lands and Marseille; Warsaw in the east, towards Genoa; and Gdansk in the middle of Warsaw, Essen, Berlin and Munich. None stands at a border:
 * every one keeps some 160 kilometres of the world, sixteen of this map, away from the nearest.
 */
export const germanCities = {
  berlin: { name: "柏林", position: [188, -47] }, munich: { name: "慕尼黑", position: [238.5, -35] }, frankfurt: { name: "法兰克福", position: [279.6, -78.4] },
  dortmund: { name: "多特蒙德", position: [235.2, -141] }, ruhr: { name: "鲁尔", position: [214.5, -98.5] }, hamburg: { name: "汉堡", position: [159, -67.1] },
  essen: { name: "埃森", position: [93, 34] }, warsaw: { name: "华沙", position: [192, 36] }, gdansk: { name: "格但斯克", position: [171, 3.2] },
} as const satisfies Record<string, { name: string; position: XY }>;
type City = keyof typeof germanCities;

/** A smooth line through all of the given points, as a fast railway runs: it enters and leaves every station without a bend. */
function through(points: readonly XY[]): XY[] {
  const line: XY[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, before = points[i - 2] ?? [2 * a[0] - b[0], 2 * a[1] - b[1]], after = points[i + 1] ?? [2 * b[0] - a[0], 2 * b[1] - a[1]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.ceil(length / 1.5);
    const heading = (from: readonly number[], to: readonly number[]): XY => { const far = Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!); return [(to[0]! - from[0]!) / far * length, (to[1]! - from[1]!) / far * length]; };
    const leaving = heading(before, b), arriving = heading(a, after);
    for (let k = 1; k <= steps; k++) {
      const t = k / steps, u = t * t, v = u * t, at = (d: 0 | 1): number => (2 * v - 3 * u + 1) * a[d] + (v - 2 * u + t) * leaving[d] + (3 * u - 2 * v) * b[d] + (v - u) * arriving[d];
      line.push([at(0), at(1)]);
    }
  }
  return line;
}
const between = (...cities: City[]): XY[] => through(cities.map((city) => germanCities[city].position));
/** The New Century High-Speed Railway: three lines that meet in Gdansk and Berlin and join all nine cities. They are one network, with one page. */
export const highSpeedRail = { id: "new-century-rail", name: "新世纪高铁", lines: [between("essen", "gdansk", "berlin", "ruhr", "dortmund"), between("hamburg", "berlin", "munich", "frankfurt"), between("warsaw", "gdansk")] } as const;
