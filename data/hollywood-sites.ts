import type { XY } from "./geometry";

/**
 * Hollywood, Monaco's district across the strait: mountains in the west, and on the flat eastern end shops and offices,
 * a large theme park, film studios and the tunnel to Saint-Germain. Only what the painter needs in the browser is here,
 * in km; the roads and outlines are in `hollywood.ts`.
 */
export interface Site { center: XY; width: number; depth: number; angle: number; }
/** The park is an oval turned to lie along the south shore; its size is that of the oval, and the ground between it and the sea is its waterfront. */
export const themePark: Site = { center: [-16.25, 8.62], width: 3.3, depth: 2.4, angle: 0.42 };
/** Film lots: streets of sound stages, with open-air sets and water tanks between them. */
export const studioLots: readonly Site[] = [
  { center: [-16.9, 15.2], width: 2.5, depth: 1.5, angle: -0.3 },
  { center: [-20, 12.1], width: 1.9, depth: 1.5, angle: 0.12 },
  { center: [-20.6, 8.1], width: 1.7, depth: 1.2, angle: 0.3 },
];
/** Where shops and offices gather: the middle of each quarter, how dense it is and how far it reaches. */
export const commerce: readonly { at: XY; peak: number; spread: number }[] = [
  { at: [-12.5, 12.1], peak: 0.9, spread: 1.05 }, { at: [-14.4, 13.2], peak: 0.72, spread: 0.8 }, { at: [-18.3, 11.6], peak: 0.58, spread: 0.6 },
];
/**
 * Baltimore Island, Hollywood's harbour: a wooded island south of the coast with an uneven shore of its own. Only round the two docks
 * on its southern side has the shore been built up into quays. `width` and `depth` are about the size of the whole island.
 */
export const portSite: Site = { center: [-14.4, 3.1], width: 6.4, depth: 2.9, angle: 0.08 };
/** The built-up shore from west to east, in the site's own directions: along the western terminal, round the first dock, along the pier, round the second dock and along the oil terminal. */
export const portQuay: readonly XY[] = [[-1.05, -1.05], [-0.25, -1], [-0.2, 0.05], [0.25, 0.1], [0.35, -0.75], [1.05, -0.7], [1.08, -0.05], [1.5, 0], [1.6, -0.6], [2.2, -0.56]];
/** Position in a site's own directions, in km from its middle. */
export function onSite({ center, angle }: Site, x: number, y: number): XY {
  const c = Math.cos(angle), s = Math.sin(angle), dx = x - center[0], dy = y - center[1];
  return [dx * c + dy * s, -dx * s + dy * c];
}
export function fromSite({ center, angle }: Site, a: number, b: number): XY {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [center[0] + a * c - b * s, center[1] + a * s + b * c];
}
