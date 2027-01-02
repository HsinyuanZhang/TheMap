import assert from 'node:assert/strict';
import type { Feature, FeatureCollection, LineString, Point, Polygon, Position } from 'geojson';
import { inRing, segmentDistance, toKm, type XY } from '../src/world-model';
import { maximumTurn } from './phase4-validation';

/** Hollywood's own rules: everything in it stays on its land, its roads hang together, and the tunnel joins it to Saint-Germain under the sea. */
export function validateHollywood(data: ReadonlyMap<string, FeatureCollection>): void {
  const of = (name: string): Feature[] => data.get(name)!.features;
  const ring = (feature: Feature): XY[] => (feature.geometry as Polygon).coordinates[0]!.map((p: Position) => toKm(p));
  const [hollywood, island] = of('land').filter((item) => item.properties?.kind === 'hollywood').map(ring) as [XY[], XY[]], monaco = ring(of('land').find((item) => item.properties?.kind === 'monaco')!);
  const germain = ring(of('districts').find((item) => item.properties?.id === 'st-germain')!);
  const home = ([x, y]: XY): boolean => inRing(x, y, hollywood), onIsland = ([x, y]: XY): boolean => inRing(x, y, island);

  const roads = of('roads').filter((item) => item.properties?.region === 'hollywood').map((item) => ({ id: String(item.properties!.id), type: String(item.properties!.class), path: (item.geometry as LineString).coordinates.map((p) => toKm(p)) }));
  const key = (p: XY): string => `${p[0].toFixed(3)}:${p[1].toFixed(3)}`, near = (p: XY, path: readonly XY[]): boolean => path.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.13);
  for (const road of roads) {
    assert.ok(maximumTurn(road.path) <= 25, `${road.id}: turns too sharply`);
    if (!['tunnel', 'bridge'].includes(road.type) && road.id !== 'strait-tunnel-east') assert.ok(road.path.every((p) => home(p) || onIsland(p) || roads.some((other) => other.type === 'bridge' && near(p, other.path))), `${road.id}: leaves Hollywood`);
  }
  const tunnel = roads.find((road) => road.type === 'tunnel')!;
  assert.ok(tunnel && home(tunnel.path[0]!) && inRing(...tunnel.path.at(-1)!, germain), 'the tunnel runs from Hollywood to Saint-Germain');
  const under = tunnel.path.filter((p) => !home(p) && !inRing(...p, monaco)).length / tunnel.path.length;
  assert.ok(under > 0.7, `most of the tunnel lies under the strait: ${(under * 100).toFixed(0)}%`);
  for (const [id, end] of [['strait-tunnel-west', tunnel.path[0]!], ['strait-tunnel-east', tunnel.path.at(-1)!]] as const) assert.ok(roads.find((road) => road.id === id)!.path.some((p) => key(p) === key(end)), `${id} must meet the mouth of the tunnel`);
  const landing = roads.find((road) => road.id === 'strait-tunnel-east')!.path.at(-1)!;
  assert.ok(of('roads').some((item) => item.properties?.region !== 'hollywood' && (item.geometry as LineString).coordinates.some((p) => key(toKm(p)) === key(landing))), 'the tunnel road must join the streets of Saint-Germain');
  // From the tunnel every other road can be reached.
  const reached = new Set(['strait-tunnel']);
  for (let grown = true; grown;) { grown = false; for (const road of roads) if (!reached.has(road.id) && roads.some((other) => reached.has(other.id) && (near(road.path[0]!, other.path) || near(road.path.at(-1)!, other.path) || near(other.path[0]!, road.path) || near(other.path.at(-1)!, road.path)))) { reached.add(road.id); grown = true; } }
  assert.deepEqual(roads.filter((road) => !reached.has(road.id)).map((road) => road.id), [], 'roads cut off from the tunnel');

  // The harbour lies on an island of its own, which a road and a railway reach over bridges.
  const gap = Math.min(...island.map((p) => Math.min(...hollywood.slice(1).map((end, i) => segmentDistance(...p, hollywood[i]!, end)))));
  assert.ok(gap > 1, `the harbour island must stand clear of the coast: ${gap.toFixed(2)} km`);
  for (const id of ['port-road', 'port-rail']) { const { path } = roads.find((road) => road.id === id)!; assert.ok(home(path[0]!) && onIsland(path.at(-1)!), `${id} must run from Hollywood to the harbour`); }
  for (const id of ['port-road-bridge', 'port-rail-bridge']) { const { path } = roads.find((road) => road.id === id)!; assert.ok(home(path[0]!) && onIsland(path.at(-1)!), `${id} must reach land on both sides`); }
  const harbour = of('surface').filter((item) => item.properties?.kind === 'harbour');
  assert.equal(harbour.length, 1);
  assert.ok(of('pois').some((item) => item.properties?.id === 'baltimore-island' && onIsland(toKm((item.geometry as Point).coordinates))), 'the harbour must be marked on its island');
  const ships = of('surface').filter((item) => item.properties?.kind === 'ship');
  assert.ok(ships.length > 20 && ships.every((ship) => ring(ship).every((p) => !onIsland(p) && !home(p))), 'ships lie in the water');

  // The metro crosses as well: one line has stations on both sides.
  const stations = of('metro_stations'), crossing = of('metro_lines').filter((line) => {
    const ids = String(line.properties?.stations).split(','), districts = new Set(stations.filter((station) => ids.includes(String(station.properties?.id))).map((station) => station.properties?.district));
    return districts.has('好莱坞区') && districts.has('圣日尔曼区');
  });
  assert.equal(crossing.length, 1, 'one metro line must join both sides of the strait');
  for (const station of stations.filter((item) => item.properties?.district === '好莱坞区')) assert.ok(home(toKm((station.geometry as Point).coordinates)), `${String(station.properties?.id)} must lie in Hollywood`);

  const places = of('pois').filter((item) => item.properties?.region === 'hollywood');
  for (const id of ['disneyland', 'film-studios', 'hollywood-commerce', 'strait-tunnel']) assert.ok(places.some((place) => place.properties?.id === id && home(toKm((place.geometry as Point).coordinates))), `${id} must lie in Hollywood`);
  const sites = of('surface').filter((item) => ['themepark', 'studio'].includes(String(item.properties?.kind)));
  assert.ok(sites.filter((site) => site.properties?.kind === 'themepark').length === 1 && sites.filter((site) => site.properties?.kind === 'studio').length >= 2);
  const onShore = (p: XY): boolean => hollywood.slice(1).some((end, i) => segmentDistance(...p, hollywood[i]!, end) < 0.002);
  for (const site of sites) assert.ok(ring(site).every((p) => home(p) || onShore(p)), `${String(site.properties?.id)}: reaches beyond Hollywood`);
  const park = ring(sites.find((site) => site.properties?.kind === 'themepark')!).filter(onShore);
  assert.ok(park.length > 5 && Math.max(...park.map((p) => p[1])) < 10, 'the theme park lies right on the south shore');
}
