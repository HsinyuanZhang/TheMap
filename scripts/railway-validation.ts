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
  const coast = path('rail-coast'), republic = path('republic-railway'), alexandria = path('alexandria-railway'), fleet = path('rail-fleet-port'), west = path('rail-hollywood-west'), tunnel = path('rail-strait-tunnel'), east = path('rail-hollywood-east'), port = path('port-rail');
  for (const line of [coast, republic, alexandria, fleet, west, tunnel, east]) assert.ok(maximumTurn(line) <= 25, 'railways must not turn sharply');
  for (const line of [coast, alexandria, fleet, west, east]) assert.ok(line.every(ashore), 'railways must stay on land');
  assert.ok(at(coast[0]!, station) && at(fleet[0]!, station) && at(east.at(-1)!, station), 'all lines must reach Monaco station');
  const marseille = (of('pois').find((item) => item.properties?.id === 'marseille-station')!.geometry as Point).coordinates;
  assert.ok(Math.hypot(coast.at(-1)![0] - toKm(marseille)[0], coast.at(-1)![1] - toKm(marseille)[1]) < 0.01, 'the coast line must end at Marseille station');
  // The line to Germany starts beside it and leaves Marseille over the great river, on the Republic Bridge and nowhere else.
  const bridge = path('republic-bridge');
  assert.ok(Math.hypot(republic[0]![0] - toKm(marseille)[0], republic[0]![1] - toKm(marseille)[1]) < 0.2, 'the railway to Germany must start at Marseille station');
  assert.ok(republic.every((p) => ashore(p) || bridge.slice(1).some((end, i) => segmentDistance(...p, bridge[i]!, end) < 0.3)), 'the railway to Germany may leave the land only on the bridge');
  // Along the sea: from the Beverly shore to Marseille the line is never far from the coast.
  const shores = lands.filter((ring) => ring.some((p) => Math.hypot(p[0] - 60, p[1] + 5) < 12)), sea = (p: XY): number => Math.min(...shores.flatMap((ring) => ring.slice(1).filter((end) => Math.hypot(end[0] - p[0], end[1] - p[1]) < 8).map((end) => Math.hypot(end[0] - p[0], end[1] - p[1]))));
  const shoreline = coast.filter((p) => p[0] > 37 && p[0] < 104);
  assert.ok(shoreline.filter((p) => sea(p) < 4).length > shoreline.length * 0.9, 'the line to Marseille follows the coast');
  const fleetPort = (of('districts').find((item) => item.properties?.id === 'fleet-port')!.geometry as Polygon).coordinates[0]!.map((p) => toKm(p));
  assert.ok(inRing(...fleet.at(-1)!, fleetPort), 'the northern branch must end in the Fleet Port');
  assert.ok(meets(alexandria[0]!, fleet), 'the line to Alexandria must part from the northern branch');
  assert.ok(meets(west[0]!, port) && meets(west.at(-1)!, tunnel) && meets(east[0]!, tunnel), 'the docks on Baltimore Island must be joined to Monaco station under the strait');
}

/**
 * The ways across the borders: roads stay on land but for the bridge, ferries at sea but where they come alongside, and each one begins and ends where
 * its page says, at a border post, a terminal or another road.
 */
export function validateCrossings(data: ReadonlyMap<string, FeatureCollection>): void {
  const of = (name: string) => data.get(name)!.features, km = (p: number[]): XY => toKm(p);
  const line = (id: string): XY[] => { const item = of('roads').find((road) => road.properties?.id === id); assert.ok(item, `${id} is required`); return (item.geometry as LineString).coordinates.map(km); };
  const place = (id: string): XY => { const item = of('pois').find((poi) => poi.properties?.id === id); assert.ok(item, `${id} is required`); return km((item.geometry as Point).coordinates); };
  const border = (id: string): XY[] => (of('boundaries').find((item) => item.properties?.id === id)!.geometry as LineString).coordinates.map(km);
  const lands = of('land').map((item) => ({ id: String(item.properties?.id ?? 'monaco'), ring: (item.geometry as Polygon).coordinates[0]!.map(km) }));
  const country = (p: XY): string | undefined => lands.find(({ ring }) => inRing(...p, ring))?.id;
  const apart = (p: XY, path: readonly XY[]): number => Math.min(...path.slice(1).map((end, i) => segmentDistance(...p, path[i]!, end)));
  const far = (a: XY, b: XY): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const along = (path: readonly XY[]): XY[] => path.slice(1).flatMap((b, i) => { const a = path[i]!, n = Math.max(1, Math.ceil(far(a, b) / 0.25)); return Array.from({ length: n }, (_, k): XY => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); });
  const roads = of('roads').filter((item) => item.properties?.route === 1);
  assert.ok(roads.length >= 10, 'the ways across the borders are missing');
  for (const road of roads) {
    const id = String(road.properties!.id), points = along((road.geometry as LineString).coordinates.map(km));
    if (road.properties!.class === 'ferry') assert.ok(points.filter((p) => !country(p)).length > points.length * 0.9 && points.slice(8, -8).every((p) => !country(p)), `${id} must keep to the sea`);
    // The railways have rules of their own, above.
    else if (road.properties!.class !== 'bridge' && road.properties!.class !== 'rail') assert.ok(points.every((p) => country(p)), `${id} must stay on land`);
  }
  // The Republic Bridge takes the road from Marseille over the great river into Germany.
  const bridge = line('republic-bridge');
  assert.equal(country(bridge[0]!), 'marseille'); assert.equal(country(bridge.at(-1)!), 'germany');
  const motorway = line('marseille-motorway'), onward = line('republic-expressway');
  assert.ok(far(motorway.at(-1)!, bridge[0]!) < 0.01 && far(onward[0]!, bridge.at(-1)!) < 0.01, 'the motorways must meet the bridge');
  assert.ok(apart(line('marseille-spur')[0]!, motorway) < 0.02, 'the road into Marseille must leave the motorway');
  // The border posts stand where the roads cross the borders.
  const east = place('east-checkpoint'), north = place('north-checkpoint'), west = place('west-checkpoint');
  assert.ok(apart(east, border('country-east')) < 0.5 && apart(east, line('A2')) < 0.5 && far(motorway[0]!, line('A3').at(-1)!) < 0.01, 'the eastern border post must stand where the motorway crosses into Marseille');
  assert.ok(apart(north, border('country-north')) < 0.6 && far(line('desert-road')[0]!, line('A1').at(-1)!) < 0.01, 'the desert road must start where the A1 leaves Monaco');
  assert.ok(apart(west, border('country-hollywood')) < 0.6 && far(line('svea-road')[0]!, line('hollywood-mountain-road').at(-1)!) < 0.05, 'the road to Svea must start at the western border post');
  const rail = line('alexandria-railway');
  assert.ok(apart(north, rail) < 2.5 && far(rail.at(-1)!, place('alexandria')) < 1.5, 'the railway to Alexandria must cross the border near the northern border post and end in Alexandria');
  // Terminals: the ferries and the desert road end where their pages say.
  assert.ok(far(line('desert-road').at(-1)!, place('alexandria')) < 1.2, 'the desert road must end in Alexandria');
  assert.ok(far(line('alexandria-line')[0]!, place('star-ferry')) < 1 && far(line('alexandria-line').at(-1)!, place('alexandria')) < 3.5, 'the Alexandria ferry must run from the Star Ferry pier to Alexandria');
  const magyar = lands.find((land) => land.id === 'magyar-island')!.ring, ferry = line('magyar-line');
  assert.ok(far(ferry[0]!, place('marseille-old-port')) < 1 && apart(ferry.at(-1)!, magyar) < 3, 'the Magyar ferry must run from the old port of Marseille to Magyar');
  // Germany's cities stand where the author put them, and the high-speed railway joins them all. The motorway and the railway from Marseille end in the capital.
  const near = (id: string, limit: number, ...countries: string[]): boolean => countries.every((other) => lands.some((land) => land.id === other && apart(place(id), land.ring) < limit));
  const mainland = lands.find((land) => land.id === 'germany')!.ring, abroad = lands.filter((land) => land.id !== 'germany' && land.id !== 'magyar-island');
  const inland = (id: string): number => Math.min(...mainland.filter((p) => abroad.every(({ ring }) => ring.every((q) => far(p, q) > 1))).map((p) => far(p, place(id))));
  const fast = of('roads').filter((item) => item.properties?.class === 'highspeed').map((item) => (item.geometry as LineString).coordinates.map(km));
  for (const id of ['berlin', 'munich', 'frankfurt', 'dortmund', 'ruhr', 'hamburg', 'essen', 'warsaw', 'gdansk']) {
    assert.equal(country(place(id)), 'germany', `${id} must lie in Germany`);
    assert.ok(abroad.every(({ ring }) => apart(place(id), ring) > 16), `${id} must keep its distance from the borders`);
    assert.ok(fast.some((path) => apart(place(id), path) < 0.05), `the high-speed railway must reach ${id}`);
  }
  for (const path of fast) { assert.ok(along(path).every((p) => country(p) === 'germany'), 'the high-speed railway must stay in Germany'); assert.ok(maximumTurn(path) <= 12, 'the high-speed railway must not turn sharply'); }
  assert.ok(inland('berlin') > 20 && place('munich')[0] > place('berlin')[0] + 30, 'Berlin must lie inland, with Munich east of it');
  for (const id of ['frankfurt', 'dortmund', 'hamburg']) assert.ok(inland(id) < 5, `${id} must lie by the sea`);
  assert.ok(near('essen', 30, 'ottoman', 'marseille') && near('warsaw', 30, 'genoa'), 'Essen must lie in the north towards Marseille, and Warsaw in the east towards Genoa');
  assert.ok(far(onward.at(-1)!, place('berlin')) < 0.2 && far(line('republic-railway').at(-1)!, place('berlin')) < 0.2, 'the ways from Marseille must lead to Berlin');
}
