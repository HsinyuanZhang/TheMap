import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Dataset, MapDatasets } from './dataset-loader';
import { BLOCK_USES } from './city-fabric';
import { MAP_ZOOM } from './map-lod';
import { FAST_RAIL, overlaySources, displayLabels, tagManhattanGeometry, roadLayers, metroLayers, labelLayers, OVERVIEW_PLACES, placeKind } from './map-overlays';
import { MAP_LIGHT, shadowOffset } from './map-light';
import { groundPack, groundTiles } from './ground-store';
import { GROUND, SURFACE_COLORS, PAINT } from './ground-colors';
import { FIRST_COORDINATES } from './painting-data';

type Properties = Record<string, string | number | boolean>;
type Annotation = Feature<Geometry, Properties>;
type StyleExpression = ExpressionSpecification;
const expression = (value: unknown[]): StyleExpression => value as unknown as StyleExpression;
const hex = (color: readonly number[]): string => '#' + color.map(v => v.toString(16).padStart(2, '0')).join('');
const surfaceColor = (name: keyof typeof SURFACE_COLORS): string => hex(SURFACE_COLORS[name]);
/** The colours of the countries on the world map, chosen so that no two neighbours look alike. */
export const COUNTRY_COLORS = {
  monaco: '#d9482e', hollywood: '#d9482e', ottoman: '#d97a1e', nigeria: '#6f9e3a', congo: '#c8527c', ethiopia: '#8763bf', algeria: '#2e9a62', germany: '#4583cf',
  marseille: '#2f9c86', genoa: '#d3a01c', serbia: '#cf5f50', belgium: '#9058b4', svea: '#4f7fb5', kalmar: '#b3564a', karelia: '#3f8f8a', holland: '#e08a2c', copenhagen: '#8a5bb0',
} as const;
export const MAP_PALETTE = {
  water: surfaceColor('sea'), ocean: hex(GROUND.deep), river: '#8fc3ee', terrain: '#d9e3c6',
  terrainBands: {
    0: '#eef0e2', 40: '#e7ecd9', 80: '#dfe7cf', 120: '#d7e1c5',
    160: '#cfdbbb', 200: '#c8d5b3', 240: '#c1cfab', 280: '#bac9a3',
  },
  woods: surfaceColor('wood'), parks: surfaceColor('park'),
  farmTones: ['#e3f0cd', '#dcecc6', '#e6f1d1', '#d8e9c2', '#e5eecc', '#dfefc9', '#dbeac5'],
  roads: '#ffffff', roadCasing: '#d4cfc4', highways: '#fbd971', highwayCasing: '#e6a93c',
  boundary: '#9f98ac', districtBoundary: '#8f889e', countryBorder: '#6f6480', home: '#f0906a', homeOutline: '#c05a3c', military: surfaceColor('military'),
  metroLines: { U1: '#D32F2F', U2: '#1976D2', U3: '#388E3C', U4: '#7B1FA2', U5: '#F57C00', U6: '#0097A7', U7: '#D6408F', U8: '#8A6A3A', U9: '#4A5A70', U10: '#8FA800' },
  blockTypes: {
    highrise: surfaceColor('highrise'), midrise: surfaceColor('midrise'), lowrise: surfaceColor('lowrise'), lowdensity: surfaceColor('lowdensity'),
    town: surfaceColor('town'), plaza: '#f1eee6', outline: '#f8f6f1', fallback: '#e9e6de',
  },
  buildingHeights: {
    low: '#efe5d3', medium: '#e8dbc4', high: '#dfceb2', veryHigh: '#d4c0a0', outline: '#d8cbb5',
  },
  // Apartment towers keep the same steps from low to high as the offices, in a cool grey-violet.
  apartmentHeights: { low: '#e3e2ee', medium: '#d8d6e7', high: '#cbc9de', veryHigh: '#bebbd5' },
  uses: Object.fromEntries(Object.entries(BLOCK_USES).map(([use, style]) => [use, hex(style.ground)])) as Record<keyof typeof BLOCK_USES, string>,
  landmark: '#a9bfdc', monument: '#dcb894', continental: '#f2a94a', selected: '#ff9f0a',
  ink: '#3a3a3c', inkSoft: '#6e6e73', halo: '#ffffff', accent: '#0a84ff',
} as const;
const farmSwatch = `linear-gradient(90deg, ${MAP_PALETTE.farmTones.join(', ')})`;
const terrainSwatch = `linear-gradient(90deg, ${Object.values(MAP_PALETTE.terrainBands).join(', ')})`;
const buildingSwatch = `linear-gradient(90deg, ${Object.values(MAP_PALETTE.buildingHeights).slice(0, 4).join(', ')})`;
export const MAP_LEGEND_ITEMS = [
  { label: '商业与办公', swatch: MAP_PALETTE.uses.office },
  { label: '高层公寓', swatch: MAP_PALETTE.uses.apartment },
  { label: '集市商街', swatch: MAP_PALETTE.uses.market },
  { label: '老城联排住宅', swatch: MAP_PALETTE.uses.terrace },
  { label: '密集民居', swatch: MAP_PALETTE.uses.row },
  { label: '工业区', swatch: MAP_PALETTE.uses.works },
  { label: '待开发空地', swatch: MAP_PALETTE.uses.vacant },
  { label: '山坡别墅', swatch: MAP_PALETTE.uses.villa },
  { label: '小城镇', swatch: MAP_PALETTE.blockTypes.town },
  { label: '广场', swatch: MAP_PALETTE.blockTypes.plaza },
  { label: '丘陵地形', swatch: terrainSwatch },
  { label: '树林', swatch: MAP_PALETTE.woods },
  { label: '农田', swatch: farmSwatch },
  { label: '军事区', swatch: MAP_PALETTE.military },
  { label: '公园', swatch: MAP_PALETTE.parks },
  { label: '楼房（高度分色）', swatch: buildingSwatch },
  { label: '大陆集团大厦', swatch: MAP_PALETTE.continental },
  { label: '其他地标', swatch: MAP_PALETTE.landmark },
  { label: '历史古迹', swatch: MAP_PALETTE.monument },
  { label: '水域', swatch: MAP_PALETTE.water },
  { label: '河流', swatch: MAP_PALETTE.river },
  { label: '机场', swatch: surfaceColor('airport') },
  { label: '公路', swatch: MAP_PALETTE.roads },
  { label: '高速公路', swatch: MAP_PALETTE.highways },
  { label: '地铁 U1', swatch: MAP_PALETTE.metroLines.U1 },
  { label: '地铁 U2', swatch: MAP_PALETTE.metroLines.U2 },
  { label: '地铁 U3', swatch: MAP_PALETTE.metroLines.U3 },
  { label: '地铁 U4', swatch: MAP_PALETTE.metroLines.U4 },
  { label: '地铁 U5', swatch: MAP_PALETTE.metroLines.U5 },
  { label: '地铁 U6', swatch: MAP_PALETTE.metroLines.U6 },
  { label: '地铁 U7', swatch: MAP_PALETTE.metroLines.U7 },
  { label: '地铁 U8', swatch: MAP_PALETTE.metroLines.U8 },
  { label: '城郊铁路 U9', swatch: MAP_PALETTE.metroLines.U9 },
  { label: '地铁 U10', swatch: MAP_PALETTE.metroLines.U10 },
  { label: '铁路', swatch: '#6b7080', symbol: 'dashed-line' },
  { label: '新世纪高铁', swatch: FAST_RAIL, symbol: 'line' },
  { label: '城区边界', swatch: MAP_PALETTE.districtBoundary, symbol: 'dashed-line' },
  { label: '保留地虚线边界', swatch: MAP_PALETTE.boundary, symbol: 'dashed-line' },
] as const;
const fadeIn = (minZoom: number, opacity = 1): StyleExpression => expression([
  'interpolate', ['linear'], ['zoom'], minZoom, 0, minZoom + MAP_ZOOM.fadeSpan, opacity,
]);
const collection = (features: Annotation[]): FeatureCollection<Geometry, Properties> => ({
  type: 'FeatureCollection',
  features,
});

export function createPointAnnotations(datasets: MapDatasets): FeatureCollection<Geometry, Properties> {
  const landmarkNames = new Set(datasets.pois.features
    .filter((feature) => feature.properties?.category === '地标')
    .map((feature) => String(feature.properties?.name ?? '')));
  const placeFeatures = datasets.pois.features.map((feature) => ({
    ...feature,
    properties: { ...feature.properties, annotationType: 'place', plateKind: placeKind(feature.properties), priority: (OVERVIEW_PLACES as readonly string[]).includes(String(feature.properties.id)) ? OVERVIEW_PLACES.indexOf(feature.properties.id as typeof OVERVIEW_PLACES[number]) : feature.properties?.category === '地标' ? 1 : 4 },
  })) as Annotation[];
  const stationFeatures = datasets.metro_stations.features.map((feature) => ({
    ...feature,
    properties: {
      ...feature.properties,
      annotationType: 'station',
      priority: feature.properties?.transfer === 1 ? 2 : 3,
      duplicateLandmarkLabel: landmarkNames.has(String(feature.properties?.name ?? '')) ? 1 : 0,
    },
  })) as Annotation[];
  return collection([...placeFeatures, ...stationFeatures]);
}

export function buildingColorExpression(selectedId: string | undefined): StyleExpression {
  const base = [
    'case',
    ['==', ['get', 'id'], 'continental-tower'], MAP_PALETTE.continental,
    ['==', ['get', 'kind'], 'monument'], MAP_PALETTE.monument,
    ['==', ['get', 'kind'], 'landmark'], MAP_PALETTE.landmark,
    ['==', ['get', 'use'], 'apartment'], ['step', ['get', 'top'],
      MAP_PALETTE.apartmentHeights.low,
      45, MAP_PALETTE.apartmentHeights.medium,
      90, MAP_PALETTE.apartmentHeights.high,
      150, MAP_PALETTE.apartmentHeights.veryHigh,
    ],
    ['step', ['get', 'top'],
      MAP_PALETTE.buildingHeights.low,
      45, MAP_PALETTE.buildingHeights.medium,
      90, MAP_PALETTE.buildingHeights.high,
      150, MAP_PALETTE.buildingHeights.veryHigh,
    ],
  ];
  return expression(selectedId
    ? ['case', ['==', ['get', 'id'], selectedId], MAP_PALETTE.selected, base]
    : base);
}

export function blockTypeColorExpression(): StyleExpression {
  return expression(['case', ['==', ['get', 'use'], 'apartment'], MAP_PALETTE.uses.apartment, ['==', ['get', 'use'], 'office'], MAP_PALETTE.uses.office, ['match', ['get', 'type'],
    'highrise', MAP_PALETTE.blockTypes.highrise,
    'midrise', MAP_PALETTE.blockTypes.midrise,
    'lowrise', MAP_PALETTE.blockTypes.lowrise,
    'lowdensity', MAP_PALETTE.blockTypes.lowdensity,
    'town', MAP_PALETTE.blockTypes.town,
    'plaza', MAP_PALETTE.blockTypes.plaza,
    MAP_PALETTE.blockTypes.fallback,
  ]]);
}

/** The relief grid travels with the terrain but only the painters read it: the map itself need not hold it. */
export const drawnTerrain = (data: Dataset): Dataset => ({ ...data, features: data.features.filter((item) => item.properties.kind !== 'world-relief') });
const home = expression(['in', ['get', 'kind'], ['literal', ['monaco', 'hollywood']]]) as FilterSpecification;
/** The borders between other countries. Monaco's own two are outlined on the world map and drawn by `north-border` in the city. */
const ownBorder = expression(['any', ['==', ['get', 'kind'], 'north-border'], ['==', ['get', 'id'], 'country-east']]) as FilterSpecification;
const abroad = expression(['all', ['==', ['get', 'kind'], 'country-border'], ['!', ['in', ['get', 'id'], ['literal', ['country-north', 'country-east']]]]]) as FilterSpecification;
/** Width of a river by the water it carries, between two widths in pixels. */
const riverWidth = (narrow: number, wide: number): StyleExpression => expression(['interpolate', ['linear'], ['*', ['get', 'flow'], ['case', ['has', 'nile'], 2, 1]], 190, narrow, 1500, (narrow + wide) / 2, 9000, wide]);
function borderRibbon(side: 'left' | 'right'): LayerSpecification {
  const way = side === 'left' ? -1 : 1;
  return {
    id: `country-ribbon-${side}`, type: 'line', source: 'boundaries', maxzoom: 8.9,
    filter: ['==', ['get', 'kind'], 'country-border'],
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': expression(['match', ['get', side], ...Object.entries(COUNTRY_COLORS).flat(), MAP_PALETTE.countryBorder]),
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 7, 10, 9, 18], 'line-offset': ['interpolate', ['linear'], ['zoom'], 5, 2.4 * way, 7, 4.8 * way, 9, 8.8 * way],
      'line-blur': ['interpolate', ['linear'], ['zoom'], 5, 2, 7, 4, 9, 8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 7.6, 0.44, 8.9, 0],
    },
  } as LayerSpecification;
}

function sourceData(baseUrl: string, datasets: MapDatasets, paintTiles: string[], paintTileSize: number): StyleSpecification['sources'] {
  return {
    'paint-first': { type: 'image', url: baseUrl + (groundPack?.first ?? 'ground-first.webp'), coordinates: FIRST_COORDINATES },
    'painted-terrain': { type: 'raster', tiles: paintTiles, tileSize: paintTileSize, minzoom: PAINT.minzoom, maxzoom: PAINT.maxzoom },
    land: { type: 'geojson', data: datasets.land },
    districts: { type: 'geojson', data: datasets.districts },
    parks: { type: 'geojson', data: datasets.parks },
    roads: { type: 'geojson', data: datasets.roads },
    metro_lines: { type: 'geojson', data: datasets.metro_lines },
    metro_stations: { type: 'geojson', data: datasets.metro_stations },
    buildings: { type: 'geojson', data: tagManhattanGeometry(datasets.buildings, datasets.districts) },
    pois: { type: 'geojson', data: datasets.pois },
    blocks: { type: 'geojson', data: tagManhattanGeometry(datasets.blocks, datasets.districts) },
    boundaries: { type: 'geojson', data: datasets.boundaries },
    labels: { type: 'geojson', data: displayLabels(datasets.labels) },
    trees: { type: 'geojson', data: datasets.trees },
    surface: { type: 'geojson', data: datasets.surface },
    terrain: { type: 'geojson', data: drawnTerrain(datasets.terrain) },
    annotations: { type: 'geojson', data: createPointAnnotations(datasets) },
    'selection-highlight': { type: 'geojson', data: collection([]) },
    ...overlaySources(datasets),
  } as StyleSpecification['sources'];
}

export function createMapStyle(baseUrl: string, datasets: MapDatasets, selectedId?: string, paintTiles = groundTiles(), paintTileSize: number = PAINT.tileSize): StyleSpecification {
  const blockTypeColor = blockTypeColorExpression();
  const inManhattan = expression(['==', ['get', 'flatManhattan'], 1]);
  const layers: LayerSpecification[] = [
    { id: 'ocean', type: 'background', paint: { 'background-color': MAP_PALETTE.ocean } },
    { id: 'paint-first', type: 'raster', source: 'paint-first', paint: { 'raster-fade-duration': 0 } },
    { id: 'painted-terrain', type: 'raster', source: 'painted-terrain', paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
    {
      id: 'land-fill', type: 'fill', source: 'land',
      paint: {
        'fill-opacity': 0,
      },
    },
    {
      id: 'district-fill', type: 'fill', source: 'districts', minzoom: MAP_ZOOM.region,
      paint: {
        'fill-opacity': 0,
      },
    },
    {
      id: 'district-lens-fill', type: 'fill', source: 'districts', minzoom: MAP_ZOOM.region,
      paint: {
        'fill-color': ['match', ['get', 'id'],
          'manhattan', '#d49a57', 'central', '#789bb8', 'beverly', '#7ea670',
          'st-germain', '#b88392', 'the-market', '#c98e5b', 'harlem', '#c4a662',
          'uptown', '#8f88b8', 'brooklyn', '#c77f6b', 'richmond', '#6fa088',
          'fleet-port', '#6b9496', 'reserve', '#6a8f63',
          '#9b937a'],
        'fill-opacity': 0,
      },
    },
    { id: 'hollywood-lens-fill', type: 'fill', source: 'land', minzoom: MAP_ZOOM.region, filter: ['==', ['get', 'kind'], 'hollywood'], paint: { 'fill-color': '#c9788f', 'fill-opacity': 0 } },
    { id: 'world-lakes', type: 'fill', source: 'terrain', filter: ['==', ['get', 'kind'], 'world-lake'], paint: { 'fill-color': MAP_PALETTE.water, 'fill-outline-color': MAP_PALETTE.river } },
    {
      id: 'world-rivers', type: 'line', source: 'terrain', filter: ['all', ['==', ['get', 'kind'], 'world-river'], ['!', ['has', 'great']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      // A river is as wide as the water it carries: thin brooks are left to appear as the map comes closer.
      paint: {
        'line-color': MAP_PALETTE.river, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, riverWidth(0.32, 1), 8, riverWidth(0.8, 2.2), 11, riverWidth(2, 7)],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, ['case', ['>', ['get', 'flow'], 900], 0.95, 0.45], 7, 0.95],
      },
    },
    // Every country has its own colour, laid along the inside of its borders as in an atlas and fading towards the middle.
    borderRibbon('left'), borderRibbon('right'),
    // The great river between Marseille and Germany lies over the colours of its two banks.
    {
      id: 'great-river', type: 'line', source: 'terrain', filter: ['has', 'great'], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': MAP_PALETTE.river, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, 2.2, 8, 5, 11, 24] },
    },
    // On the world map both halves of Monaco, one on either side of the strait, carry the same tint.
    {
      id: 'home-tint', type: 'fill', source: 'land', maxzoom: 9.2, filter: home,
      paint: { 'fill-color': MAP_PALETTE.home, 'fill-antialias': false, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 7.6, 0.24, 9.2, 0] },
    },
    {
      id: 'home-outline', type: 'line', source: 'land', maxzoom: 9.2, filter: home,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': MAP_PALETTE.homeOutline, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.9, 8, 1.4], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 7.6, 0.85, 9.2, 0] },
    },
    {
      id: 'country-borders-casing', type: 'line', source: 'boundaries', filter: abroad,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.8, 9, 3.4], 'line-opacity': 0.55, 'line-blur': 0.6 },
    },
    {
      id: 'country-borders', type: 'line', source: 'boundaries', filter: abroad,
      layout: { 'line-join': 'round' },
      paint: { 'line-color': MAP_PALETTE.countryBorder, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 9, 1.5], 'line-opacity': 0.9, 'line-dasharray': [7, 2, 1.4, 2] },
    },
    // Watercourses are drawn to scale: a width in metres becomes pixels, with a floor so they survive zooming out.
    {
      id: 'rivers', type: 'line', source: 'terrain',
      filter: ['==', ['get', 'kind'], 'river'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': MAP_PALETTE.river,
        'line-width': ['interpolate', ['exponential', 2], ['zoom'],
          8, ['max', 0.9, ['*', ['get', 'width'], 0.0055]],
          12, ['max', 1.3, ['*', ['get', 'width'], 0.0683]],
          16, ['*', ['get', 'width'], 1.093]],
      },
    },
    {
      id: 'district-boundaries', type: 'line', source: 'districts', minzoom: MAP_ZOOM.region,
      paint: { 'line-color': MAP_PALETTE.districtBoundary, 'line-width': 0.9, 'line-opacity': 0.34, 'line-dasharray': [4, 4] },
    },
    {
      id: 'reserve-city-boundaries', type: 'line', source: 'boundaries', minzoom: MAP_ZOOM.region,
      filter: ['==', ['get', 'kind'], 'reserve-city'],
      paint: { 'line-color': MAP_PALETTE.boundary, 'line-width': 1.1, 'line-opacity': 0.5, 'line-dasharray': [4, 3] },
    },
    {
      id: 'selected-region-fill', type: 'fill', source: 'selection-highlight',
      filter: ['==', ['get', 'highlightKind'], 'region'],
      paint: { 'fill-color': MAP_PALETTE.accent, 'fill-opacity': 0.1 },
    },
    {
      id: 'selected-region-glow', type: 'line', source: 'selection-highlight',
      filter: ['==', ['get', 'highlightKind'], 'region'],
      paint: { 'line-color': MAP_PALETTE.accent, 'line-width': 6, 'line-opacity': 0.22, 'line-blur': 3 },
    },
    {
      id: 'selected-region-outline', type: 'line', source: 'selection-highlight',
      filter: ['==', ['get', 'highlightKind'], 'region'],
      paint: { 'line-color': MAP_PALETTE.accent, 'line-width': 2.2, 'line-opacity': 0.95 },
    },
    {
      id: 'selected-line-glow', type: 'line', source: 'selection-highlight',
      filter: ['==', ['get', 'highlightKind'], 'line'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': MAP_PALETTE.accent, 'line-width': 11, 'line-opacity': 0.3, 'line-blur': 4 },
    },
    {
      id: 'selected-point-ring', type: 'circle', source: 'selection-highlight',
      filter: ['==', ['get', 'highlightKind'], 'point'],
      paint: { 'circle-radius': 13, 'circle-color': 'rgba(10, 132, 255, 0.16)', 'circle-stroke-color': MAP_PALETTE.accent, 'circle-stroke-width': 2.2 },
    },

    {
      id: 'terrain-contours', type: 'line', source: 'terrain', minzoom: MAP_ZOOM.contours,
      filter: ['==', ['get', 'kind'], 'contour'],
      paint: { 'line-color': '#a8946c', 'line-width': 0.65, 'line-opacity': fadeIn(MAP_ZOOM.contours, 0.3) },
    },
    {
      id: 'terrain-contour-labels', type: 'symbol', source: 'terrain', minzoom: MAP_ZOOM.contours,
      filter: ['==', ['get', 'kind'], 'contour'],
      layout: {
        'symbol-placement': 'line', 'text-field': ['concat', ['to-string', ['get', 'level']], ' m'],
        'text-font': ['DejaVu Sans'], 'text-size': 9, 'text-allow-overlap': false,
      },
      paint: { 'text-color': '#8a7850', 'text-halo-color': MAP_PALETTE.halo, 'text-halo-width': 1, 'text-opacity': fadeIn(MAP_ZOOM.contours, 0.7) },
    },
    // A light edge keeps the border readable where it runs over dark mountainsides.
    {
      id: 'north-border-casing', type: 'line', source: 'boundaries', minzoom: MAP_ZOOM.region, filter: ownBorder, layout: { 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 3.6, 'line-opacity': 0.55 },
    },
    {
      id: 'north-border', type: 'line', source: 'boundaries', minzoom: MAP_ZOOM.region,
      filter: ownBorder,
      paint: { 'line-color': MAP_PALETTE.boundary, 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [4, 3] },
    },
    {
      id: 'parks-hit', type: 'fill', source: 'parks',
      paint: { 'fill-opacity': 0 },
    },
    {
      id: 'blocks-fill', type: 'fill', source: 'blocks', minzoom: PAINT.close,
      filter: ['all', ['in', ['get', 'kind'], ['literal', ['block', 'plaza']]], ['in', ['get', 'zone'], ['literal', ['grid', 'financial', 'reclamation', 'residual', 'manhattan', 'landmark']]], inManhattan],
      paint: {
        'fill-color': blockTypeColor,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], PAINT.close, 0, PAINT.close + PAINT.fade, 1],
        'fill-outline-color': MAP_PALETTE.blockTypes.outline,
      },
    },
    { id: 'ships', type: 'fill', source: 'surface', minzoom: 10.5, filter: ['==', ['get', 'kind'], 'ship'], paint: { 'fill-color': expression(['match', ['get', 'tone'], 0, '#46566e', 1, '#f4f5f8', 2, '#cd6a5a', 3, '#5484b8', 4, '#e2a454', '#68a280']), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10.5, 0, 11.2, 1] } },
    { id: 'stadiums-hit', type: 'fill', source: 'surface', minzoom: 10.5, filter: ['==', ['get', 'kind'], 'stadium'], paint: { 'fill-opacity': 0 } },
    { id: 'hollywood-sites-hit', type: 'fill', source: 'surface', filter: ['in', ['get', 'kind'], ['literal', ['themepark', 'studio', 'harbour', 'rail-station']]], paint: { 'fill-opacity': 0 } },
    { id: 'airport-hit', type: 'fill', source: 'surface', filter: ['==', ['get', 'kind'], 'airport'], paint: { 'fill-opacity': 0 } },
    ...roadLayers(),
    {
      id: 'building-shadows-low', type: 'fill', source: 'buildings', minzoom: MAP_ZOOM.flat,
      filter: ['all', inManhattan, ['==', ['get', 'base'], 0], ['>=', ['get', 'top'], 60], ['<', ['get', 'top'], 150]],
      paint: {
        'fill-color': '#6f6a60', 'fill-opacity': fadeIn(MAP_ZOOM.flat, 0.14),
        'fill-translate': ['interpolate', ['linear'], ['zoom'], MAP_ZOOM.flat, ['literal', [0, 0]], 16, ['literal', shadowOffset(3)], 20, ['literal', shadowOffset(5)]],
        'fill-translate-anchor': 'map',
      },
    },
    {
      id: 'building-shadows-high', type: 'fill', source: 'buildings', minzoom: MAP_ZOOM.flat,
      filter: ['all', inManhattan, ['==', ['get', 'base'], 0], ['>=', ['get', 'top'], 150]],
      paint: {
        'fill-color': '#6f6a60', 'fill-opacity': fadeIn(MAP_ZOOM.flat, 0.2),
        'fill-translate': ['interpolate', ['linear'], ['zoom'], MAP_ZOOM.flat, ['literal', [0, 0]], 16, ['literal', shadowOffset(7)], 20, ['literal', shadowOffset(9)]],
        'fill-translate-anchor': 'map',
      },
    },
    {
      id: 'buildings-flat', type: 'fill', source: 'buildings', minzoom: MAP_ZOOM.flat,
      filter: ['all', inManhattan, ['==', ['get', 'base'], 0]],
      paint: {
        'fill-color': buildingColorExpression(selectedId),
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], MAP_ZOOM.flat, 0, MAP_ZOOM.flatFull, 1],
        'fill-outline-color': MAP_PALETTE.buildingHeights.outline,
      },
    },
    {
      id: 'buildings-3d', type: 'fill-extrusion', source: 'buildings', minzoom: MAP_ZOOM.extrusion,
      layout: { visibility: 'none' },
      filter: ['==', ['get', 'key'], 1],
      paint: {
        'fill-extrusion-color': buildingColorExpression(selectedId),
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, ['get', 'height']],
        'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, ['get', 'base']],
        'fill-extrusion-opacity': 1,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    // The stadiums lie painted on the ground; when the map is tilted their stands rise from it, each in its club's colours.
    {
      id: 'stadiums-3d', type: 'fill-extrusion', source: 'surface', minzoom: MAP_ZOOM.extrusion, layout: { visibility: 'none' }, filter: ['==', ['get', 'kind'], 'stadium-stand'],
      paint: {
        'fill-extrusion-color': expression(['match', ['get', 'part'],
          'seats', ['match', ['get', 'stadium'], 'west-monaco-stadium', '#d6665a', 'stadium', '#ce5c96', 'united-park-stadium', '#c44e54', '#5884c4'],
          'roof', ['match', ['get', 'stadium'], 'west-monaco-stadium', '#fffaf3', 'stadium', '#eef0f6', 'united-park-stadium', '#fafafc', '#d6e6f8'],
          'glass', '#cfe2ee', 'front', '#d2a487', 'sail', '#f2a68c', 'trim', '#e2609f', 'mast', '#8a96b0',
          '#e6eaf2']),
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, ['get', 'height']],
        'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 12, 0, 13, ['get', 'base']],
        'fill-extrusion-vertical-gradient': false,
      },
    },
    {
      id: 'trees-3d', type: 'fill-extrusion', source: 'trees', minzoom: MAP_ZOOM.detailLabels,
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': '#a9d597',
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14, ['get', 'h']],
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': fadeIn(MAP_ZOOM.detailLabels),
        'fill-extrusion-vertical-gradient': true,
      },
    },
    ...metroLayers(),
    ...labelLayers(),
  ];

  return {
    version: 8,
    glyphs: baseUrl + 'fonts/{fontstack}/{range}.pbf',
    light: { anchor: 'map', position: [1.4, MAP_LIGHT.azimuth, MAP_LIGHT.altitude], intensity: 0.3, color: '#ffffff' },
    sky: {
      'sky-color': '#bcdcf6',
      'horizon-color': '#e6f2fb',
      'fog-color': '#eef5fa',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.55,
      'atmosphere-blend': 0,
    },
    sources: sourceData(baseUrl, datasets, paintTiles, paintTileSize),
    layers,
  };
}
