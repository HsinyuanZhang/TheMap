import { manhattanUse } from './city-fabric';
import type { Feature, LineString, Position } from 'geojson';
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Dataset, MapDatasets } from './dataset-loader';
import { MAP_ZOOM } from './map-lod';
import { inRing, toKm, toLngLat } from './world-model';

const expr = (value: unknown[]): ExpressionSpecification => value as ExpressionSpecification;
const collection = (features: Dataset['features']): Dataset => ({ type: 'FeatureCollection', features });
export const OVERVIEW_PLACES = ['strait-exchange', 'continental-tower', 'city-hall', 'airport', 'old-governors-house', 'north-checkpoint', 'east-checkpoint'] as const;
export const LOCAL_IDEOGRAPH_FONT = '"Noto Sans CJK SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif';
export const METRO_COLORS = { U1: '#D32F2F', U2: '#1976D2', U3: '#388E3C', U4: '#7B1FA2', U5: '#F57C00', U6: '#0097A7', U7: '#D6408F', U8: '#8A6A3A', U9: '#4A5A70', U10: '#8FA800' } as const;
export const PLACE_COLORS = { landmark: '#4f8fe8', historic: '#b0875a', transport: '#3aa0d8', border: '#8a78d0', continental: '#f0962e', park: '#3fb568' } as const;
export const metroOpacity = expr(['step', ['zoom'], 1, 13.5, 0.75]);
const metroWidth = expr(['interpolate', ['linear'], ['zoom'], 7.2, 2, 12, 2.8]);
const metroOffset = (half: number): unknown[] => ['*', ['get', 'offset'], half];
const lineColor = expr(['match', ['get', 'id'], ...Object.entries(METRO_COLORS).flat(), ['get', 'color']]);
const placeFilter = (extra: unknown[]): ExpressionSpecification => expr(['all', ['==', ['get', 'annotationType'], 'place'], extra]);
/** The colour of the New Century High-Speed Railway. */
export const FAST_RAIL = '#b4264f';
/** The cities of Germany are dots with a name, and the capital's has a ring round it. */
const germanCity = ['all', ['==', ['get', 'annotationType'], 'place'], ['==', ['get', 'district'], '德意志'], ['==', ['get', 'category'], '城市']];
const capital = ['==', ['get', 'id'], 'berlin'];
const outerPlaces = ['in', ['get', 'id'], ['literal', ['monaco-station', 'marseille-station', 'nile', 'marseille-old-port']]];
const important = ['in', ['get', 'id'], ['literal', OVERVIEW_PLACES]];
/** Below this zoom the whole territory is about as wide as a phone, and a district's name is set small and close. */
export const FAR_LABEL_ZOOM = 9.5;
/**
 * Where the district names stand, in km: from far out and from closer up. The middle of a district is where its metro
 * lines meet, so each name has its place beside them, clear of the lines, the motorways and the place plates.
 */
const districtAnchors: Record<string, { far: readonly [number, number]; near: readonly [number, number] }> = {
  manhattan: { far: [3.4, 6.7], near: [5.8, 0.7] },
  central: { far: [11, 1.2], near: [9, 4.7] },
  beverly: { far: [21.3, 4.2], near: [22.3, 3.8] },
  'st-germain': { far: [-1.8, 15.5], near: [5, 16.25] },
  'the-market': { far: [15.2, 16.3], near: [10.6, 16.15] },
  harlem: { far: [25.9, 12.1], near: [18.5, 10.1] },
  uptown: { far: [5.3, 18.6], near: [6.3, 23.2] },
  brooklyn: { far: [16.2, 22.9], near: [16.2, 22.4] },
  richmond: { far: [29.3, 24.2], near: [29.5, 24.3] },
  'fleet-port': { far: [7, 29.1], near: [6.2, 29.1] },
};
const neighborAnchors: Record<string, readonly [number, number]> = { ottoman: [18, 36], marseille: [47, 8.5] };

interface NamedPoint { name: string; at: readonly [number, number]; kind: 'country' | 'home' | 'part' | 'city' | 'sea' | 'continent' | 'tall' | 'river'; near?: boolean; /** Its page, where the land under the name belongs to another. */ id?: string; }
/** The names of the world map, in km. Those marked `near` also show from close up; the others have a label of their own there. */
export const WORLD_NAMES: readonly NamedPoint[] = [
  { name: '摩纳哥', at: [17, 15], kind: 'home' }, { name: '好莱坞区', at: [-22, 11.5], kind: 'part', near: true },
  { name: '奥斯曼', at: [84, 130], kind: 'country' }, { name: '尼日利亚', at: [127, 196], kind: 'country', near: true }, { name: '刚果', at: [202, 204], kind: 'country', near: true }, { name: '埃塞俄比亚', at: [226, 134], kind: 'country', near: true },
  { name: '阿尔及利亚', at: [166, 90], kind: 'country', near: true }, { name: '德意志', at: [229, -15], kind: 'country', near: true }, { name: '热那亚', at: [236, 58], kind: 'country', near: true }, { name: '塞尔维亚', at: [258, 8], kind: 'country', near: true },
  { name: '比利时', at: [158, -136], kind: 'country', near: true }, { name: '马扎儿', at: [296, 130], kind: 'country', near: true }, { name: '马赛', at: [110, -19], kind: 'city', near: true }, { name: '亚历山大港', at: [-17, 57], kind: 'city', id: 'alexandria' }, { name: '尼罗河', at: [74, 94], kind: 'river', id: 'nile' },
  { name: '斯维阿', at: [-82, -12], kind: 'country', near: true }, { name: '卡尔玛', at: [-90, -126], kind: 'country', near: true }, { name: '卡累利亚', at: [-157, -104], kind: 'country', near: true }, { name: '荷兰', at: [-69, -68], kind: 'country', near: true }, { name: '哥本哈根', at: [-102, -188], kind: 'country', near: true },
  { name: '欧罗巴', at: [264, -114], kind: 'continent' }, { name: '斯堪的纳维亚', at: [-121, -52], kind: 'tall' }, { name: '太平洋', at: [48, -128], kind: 'sea' },
];
const SEA_NAMES: readonly NamedPoint[] = [{ name: '太平洋', at: [19, -4.5], kind: 'sea' }, { name: '海峡', at: [-5.4, 9], kind: 'sea' }];
/**
 * Where the map lies on its planet. Everything outside Monaco is drawn at a tenth of its size, so a degree of latitude takes up a tenth of 111 km;
 * Monaco stands at 38° south. The coordinates the map itself works with are only a flat grid and have nothing to do with this.
 */
export const WORLD_SCALE = 10;
export const southernLatitude = (y: number): number => 38 - (y - 14) * WORLD_SCALE / 111;
function parallels(): Dataset {
  return collection([20, 30, 40, 50, 60].map((latitude) => {
    const y = 14 + (38 - latitude) * 111 / WORLD_SCALE;
    return { type: 'Feature', geometry: { type: 'LineString', coordinates: Array.from({ length: 31 }, (_, i) => toLngLat([-620 + i * 45, y])) }, properties: { name: `南纬 ${latitude} 度` } };
  }));
}
function namedPoints(names: readonly NamedPoint[]): Dataset {
  return collection(names.map(({ name, at, kind, near, id }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: toLngLat(at) }, properties: { name, kind, near: near ? 1 : 0, ...(id ? { id } : {}) } })));
}

export function tagManhattanGeometry(data: Dataset, districts: Dataset): Dataset {
  const geometry = districts.features.find(f => f.properties.id === 'manhattan')?.geometry;
  const boundary = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
  const polygons = boundary.map(polygon => polygon.map(ring => ring.map(toKm)));
  return collection(data.features.map(f => {
    const shape = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    const inside = shape.length > 0 && shape.every(polygon => polygon.every(ring => ring.every(position => {
      const [x, y] = toKm(position);
      return polygons.some(rings => inRing(x, y, rings[0]) && !rings.slice(1).some(hole => inRing(x, y, hole)));
    })));
    const zone = String(f.properties.zone ?? f.properties.kind);
    const use: Record<string, string> = inside && ['grid', 'financial', 'reclamation'].includes(zone) && f.properties.block_id ? { use: manhattanUse(String(f.properties.block_id), zone) } : {};
    return { ...f, properties: { ...f.properties, ...use, flatManhattan: inside ? 1 : 0 } };
  }));
}

export function placeKind(properties: Record<string, unknown>): keyof typeof PLACE_COLORS {
  if (properties.id === 'continental-tower') return 'continental';
  return properties.category === '古迹' ? 'historic' : properties.category === '口岸' ? 'border'
    : properties.category === '交通' ? 'transport' : properties.category === '公园' ? 'park' : 'landmark';
}

export function createHighwayShields(roads: Dataset): Dataset {
  const points: Dataset['features'] = [];
  for (const f of roads.features) {
    if (f.geometry.type !== 'LineString' || f.properties.class !== 'motorway' || !/^A[123]$/.test(String(f.properties.id))) continue;
    let distance = 0, next = 4;
    for (let i = 1; i < f.geometry.coordinates.length; i++) {
      const a = toKm(f.geometry.coordinates[i - 1]), b = toKm(f.geometry.coordinates[i]), length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (length && next <= distance + length) {
        const t = (next - distance) / length;
        points.push({ type: 'Feature', geometry: { type: 'Point', coordinates: toLngLat([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) }, properties: { id: f.properties.id, distance: next } });
        next += 8;
      }
      distance += length;
    }
  }
  return collection(points);
}

export function createMetroDisplay(lines: Dataset): Dataset {
  const paths = lines.features.filter((f): f is Feature<LineString, Dataset['features'][number]['properties']> => f.geometry.type === 'LineString');
  const pathSegments = (id: string) => paths.filter(f => f.properties.id === id).flatMap(f => f.geometry.coordinates.slice(1).map((p, i) => [toKm(f.geometry.coordinates[i]), toKm(p)] as const));
  const segments = { U1: pathSegments('U1'), U2: pathSegments('U2') };
  const output: Dataset['features'] = [];
  for (const f of paths) {
    const other = f.properties.id === 'U1' ? segments.U2 : f.properties.id === 'U2' ? segments.U1 : [];
    let run: Position[] = [], previous = false;
    const push = (): void => { if (run.length > 1) output.push({ ...f, geometry: { type: 'LineString', coordinates: run }, properties: { ...f.properties, offset: previous ? f.properties.id === 'U1' ? -1 : 1 : 0 } }); };
    for (let i = 1; i < f.geometry.coordinates.length; i++) {
      const a = f.geometry.coordinates[i - 1], b = f.geometry.coordinates[i], origin = toKm(a), end = toKm(b);
      const dx = end[0] - origin[0], dy = end[1] - origin[1], squared = dx * dx + dy * dy;
      if (!squared) continue;
      const length = Math.sqrt(squared), intervals: Array<[number, number]> = [];
      for (const [c, d] of other) {
        if (Math.abs(dx * (c[1] - origin[1]) - dy * (c[0] - origin[0])) / length > 0.0009
          || Math.abs(dx * (d[1] - origin[1]) - dy * (d[0] - origin[0])) / length > 0.0009) continue;
        const first = ((c[0] - origin[0]) * dx + (c[1] - origin[1]) * dy) / squared;
        const last = ((d[0] - origin[0]) * dx + (d[1] - origin[1]) * dy) / squared;
        const from = Math.max(0, Math.min(first, last)), to = Math.min(1, Math.max(first, last));
        if ((to - from) * length > 0.0002) intervals.push([from, to]);
      }
      const stops = [...new Set([0, 1, ...intervals.flat()])].sort((x, y) => x - y);
      const at = (t: number): Position => t === 0 ? a : t === 1 ? b : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (let j = 1; j < stops.length; j++) {
        const from = stops[j - 1], to = stops[j];
        if ((to - from) * length < 1e-8) continue;
        const middle = (from + to) / 2, common = intervals.some(([x, y]) => middle >= x && middle <= y);
        if (common !== previous || !run.length) { push(); run = [at(from)]; previous = common; }
        run.push(at(to));
      }
    }
    push();
  }
  return collection(output);
}

export function createMetroEnds(lines: Dataset): Dataset {
  return collection(lines.features.flatMap(f => f.geometry.type === 'LineString' && f.geometry.coordinates.length > 1
    ? [f.geometry.coordinates[0], f.geometry.coordinates.at(-1)!].map((coordinates, end) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates }, properties: { ...f.properties, end } })) : []));
}

export function overlaySources(data: MapDatasets): StyleSpecification['sources'] {
  return {
    'road-shields': { type: 'geojson', data: createHighwayShields(data.roads) },
    'metro-display': { type: 'geojson', data: createMetroDisplay(data.metro_lines) },
    'metro-ends': { type: 'geojson', data: createMetroEnds(data.metro_lines) },
    'sea-labels': { type: 'geojson', data: namedPoints(SEA_NAMES) },
    'world-labels': { type: 'geojson', data: namedPoints(WORLD_NAMES) },
    parallels: { type: 'geojson', data: parallels() },
  };
}

/** Roads are drawn at about half their surveyed width, so that they thread through the city instead of filling it. */
function roadWidth(base: number, casing: boolean): ExpressionSpecification {
  const meters = ['case', ['==', ['get', 'class'], 'motorway'], 20, ['*', ['get', 'width'], 500]];
  const physical = ['*', meters, 17.5];
  const near = ['*', meters, 0.2734375];
  return expr(['interpolate', ['exponential', 2], ['zoom'], 7.2, base, 10.7, base, 13, base * 3,
    14, casing ? ['max', ['*', near, 1.35], ['+', near, 1.1]] : near,
    20, casing ? ['max', ['*', physical, 1.35], ['+', physical, 1.1]] : physical]);
}

export function roadLayers(): LayerSpecification[] {
  const classes = [
    { id: 'local-roads', kind: ['local', 'hillroad'], zoom: 10.2, casing: 1.3, width: 0.65, color: '#ffffff' },
    { id: 'rural-roads', kind: ['rural'], zoom: 10.2, casing: 1.15, width: 0.55, color: '#ffffff' },
    { id: 'arterials', kind: ['arterial'], zoom: 9.5, casing: 1.6, width: 0.85, color: '#ffffff' },
    // Main roads across open country abroad, drawn from far out because they lead across the borders.
    { id: 'trunk-roads', kind: ['trunk'], zoom: 6.4, casing: 1.5, width: 0.95, color: '#fde6a8' },
    { id: 'highways', kind: ['motorway'], zoom: MAP_ZOOM.region, casing: 2.8, width: 1.7, color: '#fbd971' },
  ];
  const layers: LayerSpecification[] = [];
  for (const casing of [true, false]) for (const road of classes) {
    const id = casing ? road.id === 'highways' ? 'highway-casing' : road.id === 'arterials' ? 'arterial-casing' : road.id + '-casing' : road.id;
    layers.push({ id, type: 'line', source: 'roads', minzoom: road.zoom,
      filter: ['in', ['get', 'class'], ['literal', road.kind]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': casing ? (road.id === 'highways' ? '#e6a93c' : road.id === 'trunk-roads' ? '#d9ac58' : road.id === 'rural-roads' ? '#c9cdb4' : '#d4cfc4') : road.color, 'line-width': roadWidth(casing ? road.casing : road.width, casing),
        // From far out only the motorways carry the eye; the arterials come up to full strength as the city fills the view.
        'line-opacity': road.id === 'arterials' ? expr(['interpolate', ['linear'], ['zoom'], 9.5, casing ? 0.55 : 0.8, 11.5, 1]) : 1 } });
  }
  // The tunnel under the strait: a dashed casing says that it runs out of sight.
  layers.unshift(
    { id: 'bridges', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'bridge'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#a9b2c6', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 8.2, 3.4, 12, 8, 16, 24]) } },
    { id: 'bridge-decks', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'bridge'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#eef0f5', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 8.2, 2.2, 12, 6.2, 16, 20]) } },
    { id: 'tunnel-casing', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'tunnel'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#7f8fb0', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 8.2, 2.8, 12, 6, 16, 16]), 'line-dasharray': [1.6, 0.9] } },
    { id: 'tunnels', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'tunnel'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#f4ecd0', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 8.2, 1.5, 12, 3.8, 16, 11.5]), 'line-opacity': 0.92 } },
  );
  // From far out, where the city's roads and railways are not yet drawn, the ways across the borders still are; and the ferries at every scale.
  const route = (classes: string[]): ExpressionSpecification => expr(['all', ['==', ['get', 'route'], 1], ['in', ['get', 'class'], ['literal', classes]]]);
  layers.push(
    { id: 'world-routes', type: 'line', source: 'roads', maxzoom: MAP_ZOOM.region, filter: route(['motorway', 'bridge']), layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#e39b2d', 'line-width': expr(['interpolate', ['linear'], ['zoom'], 4, 0.9, 8.2, 2.2]) } },
    { id: 'fast-rails-casing', type: 'line', source: 'roads', filter: ['==', ['get', 'class'], 'highspeed'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-opacity': 0.85, 'line-width': expr(['interpolate', ['linear'], ['zoom'], 4, 2, 8, 4.4, 12, 7]) } },
    { id: 'fast-rails', type: 'line', source: 'roads', filter: ['==', ['get', 'class'], 'highspeed'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': FAST_RAIL, 'line-width': expr(['interpolate', ['linear'], ['zoom'], 4, 0.9, 8, 2, 12, 3.4]) } },
    { id: 'world-rails', type: 'line', source: 'roads', maxzoom: 6.9, filter: route(['rail']), layout: { 'line-join': 'round' }, paint: { 'line-color': '#5f6474', 'line-width': expr(['interpolate', ['linear'], ['zoom'], 4, 0.8, 6.9, 1.2]) } },
    { id: 'ferries', type: 'line', source: 'roads', filter: ['==', ['get', 'class'], 'ferry'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#2f7fc4', 'line-opacity': 0.8, 'line-dasharray': [3, 2.4], 'line-width': expr(['interpolate', ['linear'], ['zoom'], 4, 0.9, 10, 1.8, 14, 2.4]) } },
  );
  // A railway: a dark line with light gaps, as on a town plan.
  layers.push(
    { id: 'rail-tunnels', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'rail-tunnel'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#6b7080', 'line-opacity': 0.6, 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 8.2, 1.2, 12, 2.4, 16, 7]), 'line-dasharray': [2.2, 2.2] } },
    { id: 'railways', type: 'line', source: 'roads', minzoom: 6.9, filter: ['==', ['get', 'class'], 'rail'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#6b7080', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 6.9, 0.8, 8.2, 1.4, 12, 2.8, 16, 8]) } },
    { id: 'railway-gaps', type: 'line', source: 'roads', minzoom: 9.4, filter: ['==', ['get', 'class'], 'rail'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': expr(['interpolate', ['exponential', 1.6], ['zoom'], 9.4, 0.7, 12, 1.5, 16, 4.6]), 'line-dasharray': [4, 4] } },
  );
  layers.push({ id: 'highway-centerline', type: 'line', source: 'roads', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'class'], 'motorway'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff3c4', 'line-width': ['interpolate', ['linear'], ['zoom'], 7.2, 0.25, 13, 0.5, 20, 1] } });
  return layers;
}

export function metroLayers(): LayerSpecification[] {
  const offset = expr(['interpolate', ['linear'], ['zoom'], 7.2, metroOffset(1), 12, metroOffset(1.4)]);
  const stationColor = expr(['match', ['get', 'lines'], ...Object.entries(METRO_COLORS).flat(), '#6e6e73']);
  return [
    { id: 'metro-casing', type: 'line', source: 'metro-display', minzoom: MAP_ZOOM.region, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7.2, 3.8, 12, 4.8], 'line-offset': offset, 'line-opacity': metroOpacity } },
    { id: 'metro-lines', type: 'line', source: 'metro-display', minzoom: MAP_ZOOM.region, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': lineColor, 'line-width': metroWidth, 'line-offset': offset, 'line-opacity': metroOpacity } },
    ...[false, true].map(transfer => ({ id: transfer ? 'transfer-stations' : 'normal-stations', type: 'circle' as const, source: 'metro_stations', minzoom: MAP_ZOOM.region,
      filter: expr(['==', ['get', 'transfer'], transfer ? 1 : 0]), paint: { 'circle-radius': expr(['interpolate', ['linear'], ['zoom'], 7.2, transfer ? 2.8 : 1.7, 14, transfer ? 4.4 : 2.7]), 'circle-color': '#ffffff', 'circle-stroke-color': transfer ? '#2c2c2e' : stationColor, 'circle-stroke-width': transfer ? 1.4 : 1.1, 'circle-opacity': metroOpacity, 'circle-stroke-opacity': metroOpacity } })),
  ];
}

function badge(id: string, source: string, image: string | ExpressionSpecification, text: string | ExpressionSpecification): LayerSpecification {
  return { id, type: 'symbol', source, minzoom: MAP_ZOOM.region, layout: { 'icon-image': image, 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 5, 2, 5], 'text-field': text, 'text-font': ['DejaVu Sans'], 'text-size': 10.5, 'symbol-spacing': 160, 'text-allow-overlap': false, 'icon-allow-overlap': false, 'text-padding': 5, 'icon-padding': 5 }, paint: { 'text-color': '#ffffff' } };
}

function plate(id: string, filter: ExpressionSpecification, minzoom: number, overview = false): LayerSpecification {
  const prefix = overview ? 'overview-plate-' : 'place-plate-';
  return { id, type: 'symbol', source: 'annotations', minzoom, filter,
    layout: { 'icon-image': ['concat', prefix, ['get', 'plateKind']], 'icon-text-fit': 'both', 'icon-text-fit-padding': [4, 12, 5, 12], 'icon-anchor': 'bottom',
      'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': overview ? 11.5 : 11, 'text-anchor': 'bottom', 'text-offset': [0, -1.15],
      'symbol-sort-key': ['get', 'priority'], 'text-allow-overlap': false, 'icon-allow-overlap': false, 'text-padding': 4, 'icon-padding': 4 },
    paint: { 'text-color': '#1c1c1e' } };
}

/** From the middle zooms on, a district's name carries a line saying what kind of place it is. */
const districtText = expr(['step', ['zoom'], ['get', 'name'], 10.2,
  ['case', ['has', 'note'], ['format', ['get', 'name'], {}, '\n', {}, ['get', 'note'], { 'font-scale': 0.52 }], ['get', 'name']]]);

function worldLabels(id: string, filter: ExpressionSpecification, range: { minzoom?: number; maxzoom: number }): LayerSpecification {
  const byKind = (home: unknown, part: unknown, city: unknown, sea: unknown, country: unknown): ExpressionSpecification => expr(['match', ['get', 'kind'], 'home', home, 'part', part, 'city', city, 'sea', sea, country]);
  return { id, type: 'symbol', source: 'world-labels', ...range, filter,
    layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-letter-spacing': byKind(0.04, 0.02, 0.02, 0.5, 0.12),
      'text-size': ['interpolate', ['linear'], ['zoom'], 5, byKind(11, 9, 9, 12, 10), 6.4, byKind(15, 11, 12, 19, 14), 8.2, byKind(22, 16, 17, 26, 21), 12, byKind(26, 24, 22, 28, 28)],
      'text-rotate': byKind(0, 0, 0, -12, 0), 'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.5, 'text-allow-overlap': false, 'text-padding': 1,
      'symbol-sort-key': byKind(0, 1, 2, 4, 3) },
    paint: { 'text-color': byKind('#8a2f1c', range.minzoom ? '#5f5a6a' : '#8a2f1c', '#3f3a47', '#3f7db4', '#4d4659'), 'text-halo-color': byKind('#ffffff', '#ffffff', '#ffffff', '#8cc3ef', '#ffffff'), 'text-halo-width': ['interpolate', ['linear'], ['zoom'], 5, 1.1, 8, 1.7], 'text-halo-blur': 0.5 } };
}
/** The continents' names lie spread out under everything else, as on a wall map; the western one runs down its tall, narrow continent. */
function continentLabels(kind: 'continent' | 'tall'): LayerSpecification {
  return { id: `${kind}-labels`, type: 'symbol', source: 'world-labels', maxzoom: MAP_ZOOM.region, filter: ['==', ['get', 'kind'], kind],
    layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-writing-mode': kind === 'tall' ? ['vertical'] : ['horizontal'], 'text-letter-spacing': kind === 'tall' ? 0.4 : 0.9,
      'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 6.4, 24, 8.2, 46], 'text-padding': 0, 'text-allow-overlap': true, 'text-ignore-placement': true },
    paint: { 'text-color': '#5b6f52', 'text-opacity': 0.62, 'text-halo-color': '#eef5e2', 'text-halo-width': 1.2, 'text-halo-blur': 1 } };
}

export function labelLayers(): LayerSpecification[] {
  const district = (id: string, filter: ExpressionSpecification, vertical = false, neighbor = false, minzoom: number = MAP_ZOOM.region): LayerSpecification => ({
    id, type: 'symbol', source: 'labels', minzoom, maxzoom: 13.2, filter,
    layout: { 'text-field': vertical || neighbor ? ['get', 'name'] : districtText, 'text-writing-mode': vertical ? ['vertical'] : ['horizontal'], 'text-font': ['DejaVu Sans'], 'text-letter-spacing': vertical ? 0 : neighbor ? 0.22 : ['interpolate', ['linear'], ['zoom'], FAR_LABEL_ZOOM, 0.1, 11.5, 0.22], 'text-line-height': 1.28,
      'text-size': ['interpolate', ['linear'], ['zoom'], 9.2, neighbor ? 12 : 13, 12.9, neighbor ? 24 : 32], 'text-variable-anchor': vertical ? ['center'] : ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.6, 'text-allow-overlap': false, 'text-padding': 2, 'symbol-sort-key': ['get', 'priority'] },
    paint: { 'text-color': neighbor ? '#8e8e93' : '#5a5560', 'text-halo-color': '#ffffff', 'text-halo-width': neighbor ? 1.8 : 2.4, 'text-halo-blur': 0.5, 'text-opacity': neighbor ? 0.8 : 1 },
  });
  // From far out the names come before the road shields and line badges, which repeat and can give way.
  const farDistricts: LayerSpecification = {
    id: 'district-labels-far', type: 'symbol', source: 'labels', minzoom: MAP_ZOOM.region, maxzoom: FAR_LABEL_ZOOM, filter: expr(['==', ['get', 'view'], 'far']),
    layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-letter-spacing': 0.04, 'text-size': ['interpolate', ['linear'], ['zoom'], 8.4, 11, FAR_LABEL_ZOOM, 13],
      'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.4, 'text-allow-overlap': false, 'text-padding': 1 },
    paint: { 'text-color': '#4a4550', 'text-halo-color': '#ffffff', 'text-halo-width': 2.4, 'text-halo-blur': 0.4 },
  };
  const east = ['all', ['==', ['get', 'id'], 'reserve'], ['>', ['get', 'labelX'], 28]];
  const station = (transfer: boolean): LayerSpecification => ({ id: transfer ? 'transfer-station-labels' : 'station-labels', type: 'symbol', source: 'annotations', minzoom: transfer ? 10 : 11.5,
    filter: ['all', ['==', ['get', 'annotationType'], 'station'], ['==', ['get', 'transfer'], transfer ? 1 : 0]],
    layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': 11, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 1.1, 'text-allow-overlap': false, 'symbol-sort-key': ['get', 'priority'] },
    paint: { 'text-color': '#2c2c2e', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6, 'text-opacity': metroOpacity } });
  const metroBadges = badge('metro-badges', 'metro-ends', expr(['concat', 'metro-badge-', ['get', 'id']]), expr(['get', 'id']));
  if (metroBadges.type === 'symbol') { metroBadges.layout = { ...metroBadges.layout, 'text-offset': ['match', ['get', 'id'], 'U1', ['literal', [-1.7, 1.8]], 'U2', ['literal', [1.7, 1.8]], ['literal', [0, 1.8]]] }; metroBadges.paint = { ...metroBadges.paint, 'text-opacity': metroOpacity, 'icon-opacity': metroOpacity }; }
  return [
    worldLabels('outer-labels', expr(['==', ['get', 'near'], 1]), { minzoom: MAP_ZOOM.region, maxzoom: 13.2 }),
    { id: 'parallels', type: 'line', source: 'parallels', maxzoom: MAP_ZOOM.region, paint: { 'line-color': '#4f86b8', 'line-width': 0.8, 'line-dasharray': [5, 5], 'line-opacity': 0.34 } },
    { id: 'parallel-labels', type: 'symbol', source: 'parallels', maxzoom: MAP_ZOOM.region, layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': 10, 'text-letter-spacing': 0.08, 'text-offset': [0, -0.8] }, paint: { 'text-color': '#4f86b8', 'text-opacity': 0.8, 'text-halo-color': '#c9e2f6', 'text-halo-width': 1 } },
    { id: 'river-names', type: 'symbol', source: 'world-labels', minzoom: 5, maxzoom: 9.4, filter: ['==', ['get', 'kind'], 'river'], layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 9, 6.4, 13, 9, 20], 'text-letter-spacing': 0.3, 'text-rotate': -21 }, paint: { 'text-color': '#2f6ea8', 'text-halo-color': '#f6ecd2', 'text-halo-width': 1.3 } },
    continentLabels('continent'), continentLabels('tall'),
    { id: 'city-dots', type: 'circle', source: 'annotations', filter: expr(germanCity), paint: { 'circle-color': '#ffffff', 'circle-stroke-color': '#3d3a44', 'circle-radius': expr(['interpolate', ['linear'], ['zoom'], 4, ['case', capital, 3, 1.8], 8, ['case', capital, 5.4, 3.6]]), 'circle-stroke-width': expr(['interpolate', ['linear'], ['zoom'], 4, 1.1, 8, 1.8]) } },
    { id: 'capital-dot', type: 'circle', source: 'annotations', filter: expr(['all', germanCity, capital]), paint: { 'circle-color': '#3d3a44', 'circle-radius': expr(['interpolate', ['linear'], ['zoom'], 4, 1.2, 8, 2.4]) } },
    { id: 'city-names', type: 'symbol', source: 'annotations', minzoom: 4.4, filter: expr(germanCity), layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': expr(['interpolate', ['linear'], ['zoom'], 4.4, ['case', capital, 11, 10], 8, ['case', capital, 16, 14]]), 'text-letter-spacing': 0.04, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.55, 'text-justify': 'auto', 'text-padding': 1, 'symbol-sort-key': expr(['case', capital, 0, 1]) }, paint: { 'text-color': '#2f2c36', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 } },
    worldLabels('world-labels', expr(['!', ['in', ['get', 'kind'], ['literal', ['continent', 'tall', 'river']]]]), { maxzoom: MAP_ZOOM.region }),
    district('reserve-east-label', expr(east), true), district('neighbor-labels', expr(['all', ['==', ['get', 'kind'], 'neighbor'], ['!=', ['get', 'id'], 'marseille']]), false, true),
    // Marseille's name stands at its harbour, and beside Monaco's border only once the harbour is out of sight.
    district('marseille-border-label', expr(['all', ['==', ['get', 'kind'], 'neighbor'], ['==', ['get', 'id'], 'marseille']]), false, true, 10.2),
    { id: 'sea-labels', type: 'symbol', source: 'sea-labels', minzoom: MAP_ZOOM.region, maxzoom: 13.2, layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': 18, 'text-letter-spacing': 0.36, 'text-rotate': -10 }, paint: { 'text-color': '#4f8fc4', 'text-opacity': 0.85, 'text-halo-color': '#c4e2f8', 'text-halo-width': 1.2 } },
    { id: 'road-labels', type: 'symbol', source: 'roads', minzoom: 12.2, filter: ['all', ['==', ['get', 'class'], 'arterial'], ['!=', ['get', 'name'], '']], layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': 10 }, paint: { 'text-color': '#6e6e73', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 } },
    badge('highway-shields', 'road-shields', 'highway-shield', expr(['get', 'id'])),
    // Later layers are placed first: a district's name goes before the shields along the motorways, which repeat.
    district('district-labels', expr(['all', ['==', ['get', 'view'], 'near'], ['!', east]]), false, false, FAR_LABEL_ZOOM),
    { id: 'tunnel-labels', type: 'symbol', source: 'roads', minzoom: 9.8, filter: ['==', ['get', 'class'], 'tunnel'], layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9.8, 11, 13, 14], 'text-offset': [0, -1.1], 'text-letter-spacing': 0.1 }, paint: { 'text-color': '#4c5f86', 'text-halo-color': '#c4e2f8', 'text-halo-width': 1.5 } },
    { id: 'route-labels', type: 'symbol', source: 'roads', minzoom: 5.4, filter: ['all', ['==', ['get', 'page'], 1], ['in', ['get', 'class'], ['literal', ['ferry', 'trunk', 'motorway', 'bridge', 'highspeed']]]], layout: { 'symbol-placement': 'line', 'symbol-spacing': 360, 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5.4, 10, 10, 12], 'text-letter-spacing': 0.12, 'text-offset': [0, 0.9], 'text-max-angle': 22 }, paint: { 'text-color': ['match', ['get', 'class'], 'ferry', '#2a6fae', 'highspeed', FAST_RAIL, '#8a5a12'], 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } },
    { id: 'rail-labels', type: 'symbol', source: 'roads', minzoom: 8.6, filter: ['all', ['==', ['get', 'class'], 'rail'], ['!=', ['get', 'name'], '']], layout: { 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': 11, 'text-letter-spacing': 0.1, 'text-offset': [0, 0.9] }, paint: { 'text-color': '#575c6c', 'text-halo-color': '#f4f7f2', 'text-halo-width': 1.5 } },
    plate('hollywood-labels', placeFilter(['==', ['get', 'district'], '好莱坞区']), 10),
    plate('park-labels', placeFilter(['all', ['==', ['get', 'category'], '公园'], ['!', important]]), 11),
    { id: 'town-labels', type: 'symbol', source: 'annotations', minzoom: 9.6, filter: placeFilter(['==', ['get', 'category'], '城镇']),
      layout: { 'text-field': ['get', 'name'], 'text-font': ['DejaVu Sans'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9.6, 11, 13, 15], 'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-letter-spacing': 0.06, 'text-padding': 3 },
      paint: { 'text-color': '#4a4a4c', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } },
    plate('other-place-labels', placeFilter(['all', ['!', outerPlaces], ['!=', ['get', 'id'], 'alexandria'], ['!=', ['get', 'district'], '德意志'], ['!=', ['get', 'district'], '好莱坞区'], ['!=', ['get', 'category'], '地标'], ['!=', ['get', 'category'], '公园'], ['!=', ['get', 'category'], '街道'], ['!=', ['get', 'category'], '城镇'], ['!', important]]), 12.5),
    station(false), station(true), metroBadges,
    plate('landmark-labels', placeFilter(['all', ['==', ['get', 'category'], '地标'], ['!', important]]), 11),
    farDistricts,
    plate('rail-station-labels', placeFilter(outerPlaces), 9.4),
    plate('world-place-labels', placeFilter(['==', ['get', 'id'], 'alexandria']), MAP_ZOOM.region),
    plate('overview-place-labels', placeFilter(important), MAP_ZOOM.region, true),
  ];
}

/** Puts each name where it reads best. A district appears twice, once for each `view`; everything else appears once. */
export function displayLabels(labels: Dataset): Dataset {
  return collection(labels.features.flatMap(f => {
    const id = String(f.properties.id), kind = f.properties.kind;
    const at = (anchor: readonly [number, number] | undefined, view?: 'far' | 'near'): Dataset['features'][number] => {
      const geometry = anchor ? { type: 'Point' as const, coordinates: toLngLat(anchor) } : f.geometry;
      return { ...f, geometry, properties: { ...f.properties, ...(view ? { view } : {}), labelX: geometry.type === 'Point' ? toKm(geometry.coordinates)[0] : 0 } };
    };
    if (kind === 'neighbor') return [at(neighborAnchors[id])];
    // The reserve's second name, down its east side, has a layer of its own at every zoom.
    if (f.geometry.type === 'Point' && id === 'reserve' && toKm(f.geometry.coordinates)[0] > 28) return [at(undefined)];
    return [at(districtAnchors[id]?.far, 'far'), at(districtAnchors[id]?.near, 'near')];
  }));
}
