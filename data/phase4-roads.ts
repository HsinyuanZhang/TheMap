import { distanceToSegment, smoothSpline } from './geometry';
import { airportPosition } from './phase4-config';
import { roads, stations, transitLines, type RoadDefinition, type Ring, type XY } from './source';

/** The box the validator treats as Manhattan: there a metro route has to run along a road. */
export const inManhattanBox = (p: XY): boolean => p[0] <= 9.2 && p[1] <= 9.2;

function metroCurve(controls: readonly XY[], routeTangents: ReadonlyMap<string, XY>): XY[] {
  const result: XY[] = [controls[0]!];
  const bezier = (a: XY, b: XY, c: XY, d: XY): void => {
    for (let sample = 1; sample <= 24; sample++) {
      const t = sample / 24, u = 1 - t;
      result.push([u ** 3 * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t ** 3 * d[0],
        u ** 3 * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t ** 3 * d[1]]);
    }
  };
  for (let i = 1; i < controls.length - 1; i++) {
    const a = controls[i - 1]!, b = controls[i]!, c = controls[i + 1]!;
    const before = Math.hypot(b[0] - a[0], b[1] - a[1]), after = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const u: XY = [(b[0] - a[0]) / before, (b[1] - a[1]) / before];
    const v: XY = [(c[0] - b[0]) / after, (c[1] - b[1]) / after];
    const sum = Math.hypot(u[0] + v[0], u[1] + v[1]);
    const tangent: XY = routeTangents.get(b.join(',')) ?? [(u[0] + v[0]) / sum, (u[1] + v[1]) / sum];
    // Manhattan keeps its tight street corners; out in the districts a line sweeps round a bend.
    const radius = inManhattanBox(b) ? Math.min(0.12, before * 0.25, after * 0.25) : Math.min(0.45, before * 0.42, after * 0.42);
    const start: XY = [b[0] - u[0] * radius, b[1] - u[1] * radius];
    const end: XY = [b[0] + v[0] * radius, b[1] + v[1] * radius];
    result.push(start);
    bezier(start, [start[0] + u[0] * radius * 0.5, start[1] + u[1] * radius * 0.5],
      [b[0] - tangent[0] * radius * 0.4, b[1] - tangent[1] * radius * 0.4], b);
    bezier(b, [b[0] + tangent[0] * radius * 0.4, b[1] + tangent[1] * radius * 0.4],
      [end[0] - v[0] * radius * 0.5, end[1] - v[1] * radius * 0.5], end);
  }
  result.push(controls.at(-1)!);
  return result;
}

export function regionalArterials(): RoadDefinition[] {
  const arterials: ReadonlyArray<{ id: string; name: string; width?: number; path: Ring }> = [
    { id: 'radial-1', name: '圣日尔曼西大道', path: [[4, 8], [5.5, 11], [8, 19], [11, 25]] },
    { id: 'radial-2', name: '集市中路', path: [[8, 13], [12, 13.8], [17, 15.7], [22, 18]] },
    { id: 'radial-3', name: '北环干线', width: 0.028, path: [[8, 21], [11, 23], [15, 23], [22, 21], [27.8, 16]] },
    { id: 'radial-4', name: '西岸大道', path: [[4, 13], [3, 19], [4.5, 24], [11, 25]] },
    { id: 'radial-5', name: '中城东延线', width: 0.026, path: [[4, 8], [11, 10.5], [17, 12], [22, 13]] },
    { id: 'radial-6', name: '上城东大道', path: [[8, 21], [12.5, 19], [18, 18], [22, 18]] },
    { id: 'radial-7', name: '布鲁克林北环', path: [[11, 25], [16, 24], [21, 23], [22, 21]] },
    { id: 'radial-8', name: '中央斜街', path: [[8, 13], [9.5, 8], [11.2, 5.4], [12.9, 4.5], [18.5, 2.2]] },
    { id: 'radial-9', name: '哈林纵贯线', path: [[22, 21], [21, 17], [22, 13]] },
    { id: 'radial-10', name: '东岸南延线', path: [[22, 13], [21, 10.5], [21, 6], [26.5, 2.2]] },
    // Runs up the east side of Central Park from the A2 before it becomes the spine of The Market.
    { id: 'market-spine', name: '集市大道', width: 0.028, path: [[12.56, 2.29], [12.56, 3.9], [12.56, 5.6], [12.72, 8.1], [13.2, 9.7], [13.2, 12.8], [13.4, 16.8], [12.5, 19], [11, 23]] },
    { id: 'market-cross', name: '拱廊横街', width: 0.026, path: [[4, 13], [8, 13], [13.2, 12.8], [17.5, 13], [22, 13]] },
    { id: 'market-north', name: '集市北路', path: [[5.5, 11], [9, 15.2], [13.4, 16.8], [18, 18]] },
    { id: 'central-boulevard', name: '中央大道', width: 0.026, path: [[9, 2.35], [11.2, 5.4], [12.9, 6.5], [14.6, 7.9], [17, 12]] },
    { id: 'central-coast-link', name: '海峡中路', path: [[7.7, 3.465], [10.5, 3.5], [13.5, 3.3], [18.5, 2.2]] },
    { id: 'st-germain-west', name: '西海滨大道', path: [[4, 8], [2.2, 11], [1.8, 15], [3, 19]] },
    { id: 'uptown-mid', name: '市政大道', width: 0.026, path: [[3, 19], [6, 20.4], [8, 21], [10.5, 21.8], [15, 23]] },
    { id: 'uptown-north', name: '上城北路', path: [[4.5, 24], [7.8, 24.4], [11, 25]] },
    { id: 'fleet-port-drive', name: '舰队港大道', path: [[4.5, 24], [6.5, 26.8], [9.8, 28], [13, 28]] },
    { id: 'harlem-brooklyn-west', name: '布鲁克林西大道', width: 0.026, path: [[17, 12], [17.8, 15.5], [18, 18], [18.5, 21.2], [16, 24]] },
    { id: 'richmond-avenue', name: 'Richmond 大道', width: 0.028, path: [[22, 18], [24.2, 19.6], [25.2, 21.4], [24.8, 24.0], [21, 23]] },
    { id: 'richmond-east-ring', name: 'Richmond 东环路', path: [[27.8, 16], [27.0, 19.2], [26.8, 22.4], [24.8, 24.0]] },
    { id: 'richmond-harlem-link', name: '机场北联络道', path: [[22, 13], [23.8, 15.2], [25.5, 17.5], [27.0, 19.2]] },
    { id: 'harlem-south-ring', name: '哈林南环路', path: [[17, 12], [19.5, 10.2], [23.5, 9.8], [27.2, 9.6], [30, 9]] },
  ];
  const definitions = arterials.map(({ id, name, width = 0.024, path }): RoadDefinition => ({
    id, name, roadClass: 'arterial', width, coordinates: smoothSpline(path),
  }));
  const locals: ReadonlyArray<{ id: string; path: Ring }> = [
    { id: 'airport-access', path: [[22, 13], [23, 12.8], airportPosition(-1.3, -0.3), airportPosition(-0.75, -0.3)] },
    { id: 'market-ring-south', path: [[9.5, 8], [11.8, 9.8], [13.2, 10.6], [15.5, 10.8], [17, 12]] },
    { id: 'richmond-garden-link', path: [[22, 21], [23.8, 21.3], [25.2, 21.4], [26.8, 22.4]] },
    { id: 'brooklyn-mid-street', path: [[18.5, 21.2], [20.2, 21.1], [22, 21]] },
    { id: 'st-germain-cross', path: [[2.2, 11], [5.5, 11], [8, 13]] },
    // The drive along the west side of Central Park, closing round its northern end.
    { id: 'central-park-west', path: [[11.44, 0.65], [11.44, 3.3], [11.44, 6], [11.44, 8.5], [12, 9.02], [12.6, 8.55]] },
    // South of the A2 the avenue on the east side is an ordinary street down to the shore.
    { id: 'central-park-east', path: [[12.56, 0.65], [12.56, 1.5], [12.56, 2.29]] },
  ];
  for (const { id, path } of locals) {
    definitions.push({ id, name: '', roadClass: 'local', width: 0.02, coordinates: smoothSpline(path) });
  }
  return definitions;
}

export function metroPaths(): Map<string, XY[]> {
  const stationById = new Map(stations.map((station) => [station.id, station.position]));
  return new Map(transitLines.map((line) => {
    const pieces: XY[] = [];
    const routeTangents = new Map<string, XY>();
    for (const route of Object.values(line.routes ?? {})) {
      const a = route[0]!, b = route.at(-1)!;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!length || route.some(p => distanceToSegment(p, a, b) > 1e-8)) continue;
      const tangent: XY = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (const p of [a, b]) routeTangents.set(p.join(','), tangent);
    }
    for (let index = 1; index < line.stations.length; index += 1) {
      const from = line.stations[index - 1]!, to = line.stations[index]!;
      const controls = line.routes?.[`${from}>${to}`] ?? [stationById.get(from)!, stationById.get(to)!];
      pieces.push(...controls.slice(index === 1 ? 0 : 1));
    }
    return [line.id, metroCurve(pieces, routeTangents)];
  }));
}

export function smoothMainRoads(): RoadDefinition[] {
  return roads.map((road) => ({ ...road, coordinates: smoothSpline(road.coordinates) }));
}
