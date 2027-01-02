import type { Site } from "./hollywood-sites";

/** Monaco station, the terminus of the line from Marseille, in the east of The Market: a glazed hall over eight tracks that run from south to north, with the station square in front of it towards the metro. */
export const monacoStation: Site & { hall: number } = { center: [15.2, 12.46], width: 0.56, depth: 0.27, angle: Math.PI / 2, hall: 0.17 };
