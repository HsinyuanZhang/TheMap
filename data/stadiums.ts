import type { XY } from "./geometry";
import type { Site } from "./hollywood-sites";

/**
 * The home grounds of the city's four football clubs. Small enough for the browser: the painter draws them from above and
 * `data/generate.ts` raises their stands for the tilted view, both from the outlines here. Lengths are km.
 */
export type StadiumShape = "crown" | "square" | "crescents" | "octagon";
export interface Stadium extends Site {
  id: string; name: string; club: string; district: string; shape: StadiumShape;
  /** Half the length and half the breadth of the building; `width` and `depth` are those of its whole grounds. */
  rx: number; ry: number;
  /** Where the roof ends and where the front row is, as shares of the way from the middle to the outer wall. */
  roof: number; front: number;
  /** Height of the roof in metres. */
  height: number;
}
export const stadiums: readonly Stadium[] = [
  // A crown of twelve white and coral sails on a round plaza with rays and palms.
  { id: "west-monaco-stadium", name: "西摩纳哥大球场", club: "好莱坞队", district: "好莱坞区", shape: "crown", center: [-15.5, 13.62], width: 0.74, depth: 0.74, angle: 0.2, rx: 0.17, ry: 0.145, roof: 0.64, front: 0.49, height: 46 },
  // Four close stands under one flat roof, with a lit magenta edge and a mast at each corner.
  { id: "stadium", name: "德意志电信球场", club: "圣日尔曼队", district: "圣日尔曼区", shape: "square", center: [5.6, 12.7], width: 0.47, depth: 0.41, angle: 0.006, rx: 0.138, ry: 0.11, roof: 0.62, front: 0.46, height: 38 },
  // The largest: two great crescents facing each other across the pitch, open at both ends to the park around them.
  { id: "united-park-stadium", name: "摩纳哥联合公园球场", club: "摩纳哥队", district: "哈林区", shape: "crescents", center: [15.97, 14.38], width: 1.24, depth: 0.9, angle: 0.95, rx: 0.19, ry: 0.165, roof: 0.6, front: 0.44, height: 58 },
  // An octagon with a running track round the pitch, and the club's training grounds beside it.
  { id: "united-health-stadium", name: "联合健康球场", club: "摩纳哥迪纳摩队", district: "布鲁克林区", shape: "octagon", center: [18.2, 22.93], width: 1.06, depth: 0.5, angle: -0.2, rx: 0.165, ry: 0.14, roof: 0.74, front: 0.6, height: 34 },
];
/** Where a stadium's name stands: on its northern side, so that the plate does not cover the pitch. */
export const stadiumPlate = ({ center, ry }: Stadium): XY => [center[0], center[1] + ry + 0.03];
/** How far out a point lies, seen from the middle of the stadium: 0 in the middle, 1 at the outer wall. */
export function stadiumReach({ shape, rx, ry }: Stadium, a: number, b: number): number {
  const u = a / rx, v = b / ry;
  if (shape === "square") return (u ** 6 + v ** 6) ** (1 / 6);
  if (shape === "octagon") return Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) / 1.44);
  const round = Math.sqrt(u * u + v * v);
  return shape === "crown" ? round / (1 + 0.045 * Math.cos(12 * Math.atan2(v, u))) : round;
}
/** The point a given share of the way out, in the direction `turn` (radians). */
export function stadiumPoint(stadium: Stadium, turn: number, share: number): XY {
  const a = Math.cos(turn) * stadium.rx, b = Math.sin(turn) * stadium.ry, k = share / stadiumReach(stadium, a, b);
  return [a * k, b * k];
}
/** The two crescents leave this much of either end open, measured from the long axis as a share of the breadth. */
export const crescentGap = 0.3;
