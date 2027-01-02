import assert from 'node:assert/strict';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { inRing, segmentDistance, toKm, type XY } from '../src/world-model';
import { maximumTurn } from './phase4-validation';

/** The railways: every line leads to Monaco station, and runs on dry land unless it is in its tunnel or on its bridge. */
export function validateRailways(data: ReadonlyMap<string, FeatureCollection>): void {
  const of = (name: string) => data.get(name)!.features, path = (id: string): XY[] => { const road = of('roads').find((item) => item.properties?.id === id); assert.ok(road, `${id} is required`); return (road.geometry as LineString).coordinates.map((p) => toKm(p)); };
  // The border river meets the sea in an inlet, which the coast line crosses on a bridge.
  const lands = of('land').map((item) => (item.geometry as Polygon).coordinates[0]!.map((p) => toKm(p))), ashore = (p: XY): boolean => lands.some((ring) => inRing(...p, ring)) || Math.hypot(p[0] - 36.1, p[1] - 2.17) < 0.4;
  const station = (of('surface').find((item) => item.properties?.kind === 'rail-station')!.geometry as Polygon).coordinates[0]!.map((p) => toKm(p)), market = (of('districts').find((item) => item.properties?.id === 'the-market')!.geometry as Polygon).coordinates[0]!.map((p) => toKm(p));
  assert.ok(station.every((p) => inRing(...p, market)), 'Monaco station must lie in The Market');
  const at = (p: XY, ring: XY[]): boolean => inRing(...p, ring) || ring.slice(1).some((end, i) => segmentDistance(...p, ring[i]!, end) < 0.002), meets = (p: XY, line: XY[]): boolean => line.slice(1).some((end, i) => segmentDistance(...p, line[i]!, end) < 0.02);
  const coast = path('rail-coast'), fleet = path('rail-fleet-port'), west = path('rail-hollywood-west'), tunnel = path('rail-strait-tunnel'), east = path('rail-hollywood-east'), port = path('port-rail');
  for (const line of [coast, fleet, west, tunnel, east]) assert.ok(maximumTurn(line) <= 25, 'railways must not turn sharply');
  for (const line of [coast, fleet, west, east]) assert.ok(line.every(ashore), 'railways must stay on land');
  assert.ok(at(coast[0]!, station) && at(fleet[0]!, station) && at(east.at(-1)!, station), 'all lines must reach Monaco station');
  const marseille = (of('pois').find((item) => item.properties?.id === 'marseille-station')!.geometry as Point).coordinates;
  assert.ok(Math.hypot(coast.at(-1)![0] - toKm(marseille)[0], coast.at(-1)![1] - toKm(marseille)[1]) < 0.01, 'the coast line must end at Marseille station');
  // Along the sea: from the Beverly shore to Marseille the line is never far from the coast.
  const shores = lands.filter((ring) => ring.some((p) => Math.hypot(p[0] - 60, p[1] + 5) < 12)), sea = (p: XY): number => Math.min(...shores.flatMap((ring) => ring.slice(1).filter((end) => Math.hypot(end[0] - p[0], end[1] - p[1]) < 8).map((end) => Math.hypot(end[0] - p[0], end[1] - p[1]))));
  const shoreline = coast.filter((p) => p[0] > 37 && p[0] < 104);
  assert.ok(shoreline.filter((p) => sea(p) < 4).length > shoreline.length * 0.9, 'the line to Marseille follows the coast');
  const fleetPort = (of('districts').find((item) => item.properties?.id === 'fleet-port')!.geometry as Polygon).coordinates[0]!.map((p) => toKm(p));
  assert.ok(inRing(...fleet.at(-1)!, fleetPort), 'the northern branch must end in the Fleet Port');
  assert.ok(meets(west[0]!, port) && meets(west.at(-1)!, tunnel) && meets(east[0]!, tunnel), 'the docks on Baltimore Island must be joined to Monaco station under the strait');
}
