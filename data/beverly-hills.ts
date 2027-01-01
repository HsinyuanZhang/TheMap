import type { XY } from "./geometry";

/** The hills of Beverly, in km and metres. Kept apart from the other source data because the map itself needs them in the browser. */
export const beverlyHills = [
  { center: [16.5, 5.9] as XY, peak: 290, sigmaX: 2.3, sigmaY: 2.15 },
  { center: [19.1, 6.5] as XY, peak: 300, sigmaX: 2.4, sigmaY: 2.15 },
  { center: [21.7, 5.8] as XY, peak: 285, sigmaX: 2.3, sigmaY: 2.15 },
  { center: [24.3, 6.4] as XY, peak: 270, sigmaX: 2.25, sigmaY: 2.15 },
  { center: [26.7, 5.7] as XY, peak: 245, sigmaX: 2.1, sigmaY: 2.05 },
] as const;
