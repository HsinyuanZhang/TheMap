import type { Geometry, Position } from 'geojson';
import type { Dataset } from './dataset-loader';

/**
 * The form in which map data travels to the browser. GeoJSON repeats every key and writes every coordinate in
 * full; here coordinates are whole millionths of a degree, each stored as the step from the one before, and
 * properties are kept by column. Decoding gives back exactly the same features, down to the last digit.
 */
export interface PackedDataset {
  packed: 1;
  /** One letter per feature: p(oint), l(ine), a(rea). */
  types: string;
  /** For each area its number of rings, then for each ring or line its number of stored positions. */
  counts: number[];
  x: number[];
  y: number[];
  /** Property columns. A feature without the property has null there. */
  columns: Record<string, Array<string | number | boolean | null>>;
}

const UNIT = 1e6;
const letters: Partial<Record<Geometry['type'], string>> = { Point: 'p', LineString: 'l', Polygon: 'a' };

export function isPackedDataset(value: unknown): value is PackedDataset {
  return !!value && typeof value === 'object' && (value as { packed?: unknown }).packed === 1;
}

export function packDataset(data: Dataset): PackedDataset {
  const result: PackedDataset = { packed: 1, types: '', counts: [], x: [], y: [], columns: {} };
  let lastX = 0, lastY = 0;
  const add = (position: Position): void => {
    const x = Math.round(position[0]! * UNIT), y = Math.round(position[1]! * UNIT);
    if (position.length !== 2 || x / UNIT !== position[0] || y / UNIT !== position[1]) throw new Error(`Position ${position.join(',')} cannot be packed without loss.`);
    result.x.push(x - lastX); result.y.push(y - lastY);
    lastX = x; lastY = y;
  };
  const keys = new Set(data.features.flatMap((feature) => Object.keys(feature.properties)));
  for (const key of keys) result.columns[key] = data.features.map((feature) => feature.properties[key] ?? null);
  for (const { geometry } of data.features) {
    const letter = letters[geometry.type];
    if (!letter) throw new Error(`Geometry ${geometry.type} cannot be packed.`);
    result.types += letter;
    if (geometry.type === 'Point') add(geometry.coordinates);
    else if (geometry.type === 'LineString') { result.counts.push(geometry.coordinates.length); geometry.coordinates.forEach(add); }
    else if (geometry.type === 'Polygon') {
      result.counts.push(geometry.coordinates.length);
      for (const ring of geometry.coordinates) {
        const first = ring[0]!, last = ring.at(-1)!;
        if (ring.length < 2 || first[0] !== last[0] || first[1] !== last[1]) throw new Error('A ring must be closed to be packed.');
        // The closing position repeats the first one, so it is left out.
        result.counts.push(ring.length - 1);
        ring.slice(0, -1).forEach(add);
      }
    }
  }
  return result;
}

export function unpackDataset(data: PackedDataset): Dataset {
  let count = 0, at = 0, x = 0, y = 0;
  const next = (): Position => { x += data.x[at]!; y += data.y[at]!; at++; return [x / UNIT, y / UNIT]; };
  const run = (length: number): Position[] => { const line: Position[] = []; for (let i = 0; i < length; i++) line.push(next()); return line; };
  const columns = Object.entries(data.columns);
  const features: Dataset['features'] = [];
  for (let index = 0; index < data.types.length; index++) {
    const type = data.types[index];
    let geometry: Geometry;
    if (type === 'p') geometry = { type: 'Point', coordinates: next() };
    else if (type === 'l') geometry = { type: 'LineString', coordinates: run(data.counts[count++]!) };
    else {
      const coordinates: Position[][] = [];
      for (let rings = data.counts[count++]!; rings > 0; rings--) {
        const ring = run(data.counts[count++]!);
        ring.push([ring[0]![0]!, ring[0]![1]!]);
        coordinates.push(ring);
      }
      geometry = { type: 'Polygon', coordinates };
    }
    const properties: Record<string, string | number | boolean> = {};
    for (const [key, values] of columns) { const value = values[index]; if (value !== null && value !== undefined) properties[key] = value; }
    features.push({ type: 'Feature', geometry, properties });
  }
  return { type: 'FeatureCollection', features };
}
