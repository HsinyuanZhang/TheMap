import {
  Map as MapLibreMap,
  addProtocol,
  setMaxParallelImageRequests,
  setWorkerUrl,
  type GeoJSONSource,
  type RasterTileSource,
  type MapMouseEvent,
  type MapGeoJSONFeature,
} from 'maplibre-gl';
import type { Feature, Geometry, Position } from 'geojson';
import { MAP_ONLY, siteBase } from './edition';
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type {
  Dataset,
  DatasetName,
  MapDatasets,
} from './dataset-loader';
import {
  boundsFromPositions,
  clampCenterToBounds,
  geometryFocusZoom,
  getMapPadding,
  initialMapCamera,
  mapCameraLimits,
  mobileScaleOffset,
  overviewBounds,
  pointFocusZoom,
  removeTranslationFromRect,
  shouldFitOverviewForDataset,
  threeDimensionalView,
  type CenterBounds,
} from './map-camera';
import { buildingColorExpression, createMapStyle, drawnTerrain, createPointAnnotations } from './map-style';
import { applyMapRenderState, mapRenderState } from './map-render-state';
import { layerIds, type LayerGroup } from './map-layer-groups';
import { createRegionalBlockPattern } from './block-patterns';
import { deferRegionalPatternLayers, registerRegionalPatternsBeforeLayers } from './regional-pattern-layers';
import { WorldScaleControl } from './scale-control';
import { closerTiles, groundPack, groundTiles, groundTileSize, GroundStore, serveGround } from './ground-store';
import { MAP_ZOOM } from './map-lod';
import { Resolution, resolutions } from './resolution';
import { LOCAL_IDEOGRAPH_FONT, overlaySources, displayLabels, tagManhattanGeometry, metroOpacity } from './map-overlays';
import { createLabelImage, labelImageIds, labelImageOptions } from './map-label-images';
import {
  buildSelectionHighlight,
  buildingBandColorExpression,
  type MapLensId,
} from './map-lenses';
import type { CameraSnapshot } from './view-state';
import { CONTINENTS } from './continents';

export type { Dataset, MapDatasets } from './dataset-loader';

export type MapSelection =
  | { kind: 'place'; id: string }
  | { kind: 'station'; id: string };

export interface MapHoverInfo {
  selection: MapSelection;
  x: number;
  y: number;
}

type SelectionHandler = (selection: MapSelection) => void;
type HoverHandler = (hover: MapHoverInfo | undefined) => void;
type ErrorHandler = (message: string) => void;

const longitudeScale = 111.32 * Math.cos((40 * Math.PI) / 180);
const latitudeScale = 110.574;
setWorkerUrl(mapLibreWorkerUrl);
// The ground of a whole view is asked for at once, so that its pictures can be fetched together.
setMaxParallelImageRequests(64);
if (MAP_ONLY) addProtocol('glyphs', async (params) => {
  const response = await fetch(siteBase() + 'data/glyphs.json');
  const ranges = await response.json() as Record<string, string>;
  const range = ranges[params.url.split('/').pop()!];
  return { data: range ? Uint8Array.from(atob(range), c => c.charCodeAt(0)).buffer : new ArrayBuffer(0) };
});

/** How much of the reserve, in degrees, the home view shows east and north of the city. */
const RESERVE_MARGIN = [4.7 / longitudeScale, 0.7 / latitudeScale] as const;
const toGeographic = (x: number, y: number): [number, number] => [
  -150 + x / longitudeScale,
  40 + y / latitudeScale,
];
// The middle of the view may lie anywhere between the two continents' outer coasts.
const centerSouthwest = toGeographic(-195, -240);
const centerNortheast = toGeographic(330, 258);
const centerBounds: CenterBounds = {
  west: centerSouthwest[0],
  south: centerSouthwest[1],
  east: centerNortheast[0],
  north: centerNortheast[1],
};

function positions(geometry: Geometry | null): Position[] {
  if (!geometry) return [];
  if (geometry.type === 'GeometryCollection') return geometry.geometries.flatMap(positions);
  const result: Position[] = [];
  const visit = (coordinate: unknown): void => {
    if (!Array.isArray(coordinate)) return;
    if (coordinate.length >= 2 && typeof coordinate[0] === 'number' && typeof coordinate[1] === 'number') {
      result.push(coordinate as Position);
      return;
    }
    for (const value of coordinate) visit(value);
  };
  visit(geometry.coordinates);
  return result;
}

function featureId(feature: MapGeoJSONFeature): string {
  return feature.properties?.kind === 'airport' ? 'airport' : String(feature.properties?.id ?? '');
}

function centerOf(features: readonly Feature<Geometry, Record<string, unknown>>[]): [number, number] | undefined {
  const points = features.flatMap((feature) => positions(feature.geometry));
  if (points.length === 0) return undefined;
  const longitudes = points.map((position) => position[0]!);
  const latitudes = points.map((position) => position[1]!);
  return [
    (Math.min(...longitudes) + Math.max(...longitudes)) / 2,
    (Math.min(...latitudes) + Math.max(...latitudes)) / 2,
  ];
}

function findById(dataset: Dataset, id: string): Feature<Geometry, Record<string, unknown>>[] {
  return dataset.features.filter((feature) => String(feature.properties?.id ?? '') === id) as
    Feature<Geometry, Record<string, unknown>>[];
}

function setVisibility(map: MapLibreMap, layerIds: readonly string[], visible: boolean): void {
  for (const layerId of layerIds) {
    if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
  }
}

export class MapController {
  readonly map: MapLibreMap;
  readonly ready: Promise<void>;
  private readonly contentIds: ReadonlySet<string>;
  private readonly onSelection: SelectionHandler;
  private readonly onHover: HoverHandler | undefined;
  private readonly onError: ErrorHandler;
  private readonly datasets: MapDatasets;
  private readonly panel: HTMLElement;
  private readonly layerVisibility: Record<LayerGroup, boolean> = {
    metro: true,
    roads: true,
    buildings: true,
    places: true,
  };
  private applyingLayout = false;
  private constrainingCenter = false;
  private isOverview = true;
  private selectedId: string | undefined;
  private activeSelection: MapSelection | undefined;
  private showAllBuildings = false;
  private activeLens: MapLensId = 'standard';
  private activeHeightBand: string | undefined;
  private readonly ground?: GroundStore;
  private plainGround = false;

  constructor(
    container: HTMLElement,
    datasets: MapDatasets,
    contentIds: ReadonlySet<string>,
    onSelection: SelectionHandler,
    onError: ErrorHandler,
    panel: HTMLElement,
    onHover?: HoverHandler,
    /** Where to open; the whole city if it is left out. */
    camera?: CameraSnapshot,
  ) {
    this.datasets = datasets;
    this.contentIds = contentIds;
    this.onSelection = onSelection;
    this.onHover = onHover;
    this.onError = onError;
    this.panel = panel;
    this.ground = groundPack && new GroundStore(groundPack, siteBase());
    const stopGround = this.ground && serveGround(this.ground);
    this.askNearestPlace();
    const initialStyle = deferRegionalPatternLayers(createMapStyle(siteBase(), datasets, undefined, groundTiles(), groundTileSize(window.devicePixelRatio)));
    if (MAP_ONLY) initialStyle.style.glyphs = 'glyphs://{fontstack}/{range}';
    this.map = new MapLibreMap({
      container,
      style: initialStyle.style,
      center: [-149.8, 40.17],
      zoom: 10.2,
      pitch: initialMapCamera.pitch,
      bearing: initialMapCamera.bearing,
      minZoom: mapCameraLimits.minZoom,
      maxZoom: mapCameraLimits.maxZoom,
      maxPitch: mapCameraLimits.maxPitch,
      localIdeographFontFamily: LOCAL_IDEOGRAPH_FONT,
      dragRotate: true,
      touchPitch: true,
      attributionControl: false,
      // On a dense screen the pixels themselves are fine enough: smoothing them again would take four times the graphics memory for nothing.
      canvasContextAttributes: { antialias: window.devicePixelRatio < 2 },
      pixelRatio: resolutions(window.devicePixelRatio)[0]!,
      // A ground tile takes up to 9 MB on the graphics card. Fewer are kept out of view; they come back from the compressed ones at hand.
      maxTileCacheZoomLevels: 2,
    });
    // The opening view is set before the first tile is asked for, so that none is fetched for a view nobody sees.
    if (camera) this.restoreCamera(camera); else this.fitInitialBounds();
    this.map.on('styleimagemissing', ({ id }) => {
      if (this.map.hasImage(id)) return;
      const image = createLabelImage(id) ?? createRegionalBlockPattern(id);
      if (image) this.map.addImage(id, image, labelImageIds.includes(id) ? labelImageOptions(id) : { pixelRatio: 1 });
    });
    this.map.on('style.load', () => {
      registerRegionalPatternsBeforeLayers(this.map, initialStyle.layers);
      this.applyLayerVisibility();
      this.applyLensVisuals();
    });
    this.map.on('remove', () => stopGround?.());
    this.map.on('idle', () => this.fetchCloserGround());
    this.installCenterBounds();
    this.keepSmooth();
    this.map.on('movestart', () => {
      if (!this.applyingLayout) this.isOverview = false;
      this.onHover?.(undefined);
    });
    this.map.on('pitch', () => this.applyRenderingState());
    this.map.addControl(new WorldScaleControl(), 'bottom-left');
    this.ready = new Promise((resolve) => {
      // As soon as the layers are there the map can be used; the ground goes on filling in.
      this.map.once('style.load', () => {
        try {
          this.installHitTesting();
          this.applyLayerVisibility();
          this.setSelectedId(this.selectedId);
          this.applyLensVisuals();
          this.updateLayout();
        } catch (error) {
          this.onError(error instanceof Error ? error.message : '地图图层加载失败。');
        }
        resolve();
      });
    });
    this.map.on('error', (event) => {
      // One tile, glyph or picture that fails leaves a small gap; the map around it goes on working.
      console.warn('Map resource failed:', event.error instanceof Error ? event.error.message : event.error);
    });
  }

  /** What the home view shows: both sides of the strait where the window is wide enough, and the city alone where Hollywood would make it too small to read. */
  private homeBounds(): ReturnType<typeof overviewBounds> {
    // The uplands of the reserve run on far beyond the city: they are not worth making it smaller for.
    const plain = this.datasets.districts.features.filter((item) => item.properties.id !== 'reserve'), edge: Dataset = { ...this.datasets.districts, features: plain };
    const inner = overviewBounds(edge), city = inner && [inner[0], [inner[1][0] + RESERVE_MARGIN[0], inner[1][1] + RESERVE_MARGIN[1]]] satisfies typeof inner, across = this.datasets.land.features.filter((item) => item.properties.kind === 'hollywood');
    if (!city || !across.length) return city;
    const west = overviewBounds({ ...edge, features: across })!, both = [[Math.min(west[0][0], city[0][0]), Math.min(west[0][1], city[0][1])], [city[1][0], Math.max(west[1][1], city[1][1])]] satisfies typeof city;
    const zoom = (bounds: typeof city): number => this.map.cameraForBounds(bounds, { padding: this.getCameraPadding() })?.zoom ?? 0;
    return zoom(city) - zoom(both) < 0.4 ? both : city;
  }

  private fitInitialBounds(): boolean {
    const bounds = this.homeBounds();
    if (!bounds) {
      this.isOverview = true;
      return false;
    }
    const wasApplyingLayout = this.applyingLayout;
    this.applyingLayout = true;
    try {
      this.map.fitBounds(bounds, {
        padding: this.getCameraPadding(),
        absolutePadding: true,
        duration: 0,
      });
      this.isOverview = true;
      return true;
    } finally {
      this.applyingLayout = wasApplyingLayout;
    }
  }

  private getCameraPadding() {
    const panelRect = this.panel.getBoundingClientRect();
    const transform = getComputedStyle(this.panel).transform;
    const matrix = transform === 'none' ? undefined : new DOMMatrixReadOnly(transform);
    return getMapPadding(
      this.map.getContainer().getBoundingClientRect(),
      removeTranslationFromRect(panelRect, matrix?.m41 ?? 0, matrix?.m42 ?? 0),
      this.panel.classList.contains('is-open'),
      window.matchMedia('(max-width: 640px)').matches,
    );
  }

  private updateScaleControl(): void {
    const container = this.map.getContainer();
    const mobile = window.matchMedia('(max-width: 640px)').matches;
    if (!mobile || !this.panel.classList.contains('is-open')) {
      container.style.setProperty('--mobile-scale-offset', '0px');
      return;
    }
    const mapRect = container.getBoundingClientRect();
    const panelRect = this.panel.getBoundingClientRect();
    const transform = getComputedStyle(this.panel).transform;
    const matrix = transform === 'none' ? undefined : new DOMMatrixReadOnly(transform);
    const visiblePanel = removeTranslationFromRect(panelRect, matrix?.m41 ?? 0, matrix?.m42 ?? 0);
    container.style.setProperty(
      '--mobile-scale-offset',
      mobileScaleOffset(mapRect, visiblePanel, true, true) + 'px',
    );
  }

  private installCenterBounds(): void {
    this.map.on('move', () => {
      if (this.constrainingCenter) return;
      const current = this.map.getCenter();
      const center = clampCenterToBounds(current, centerBounds);
      if (Math.abs(center[0] - current.lng) < 1e-10 && Math.abs(center[1] - current.lat) < 1e-10) return;
      this.constrainingCenter = true;
      try {
        this.map.jumpTo({ center });
      } finally {
        this.constrainingCenter = false;
      }
    });
  }

  private installHitTesting(): void {
    const clickableLayers = [
      'city-names', 'city-dots', 'world-labels', 'outer-labels', 'river-names', 'ferries', 'world-routes', 'fast-rails', 'world-rails', 'railways', 'trunk-roads', 'bridges',
      'overview-place-labels', 'landmark-labels', 'hollywood-labels', 'rail-station-labels', 'world-place-labels', 'other-place-labels', 'town-labels', 'park-labels', 'airport-hit', 'hollywood-sites-hit', 'stadiums-hit',
      'transfer-stations', 'normal-stations',
      'buildings-flat', 'buildings-3d', 'parks-hit', 'arterials', 'highways', 'tunnels', 'district-fill', 'land-fill',
    ];
    const findClickable = (point: MapMouseEvent['point']): { kind: MapSelection['kind']; id: string } | undefined => {
      const layers = clickableLayers.filter((id) => this.map.getLayer(id));
      if (layers.length === 0) return undefined;
      const rendered = this.map.queryRenderedFeatures(point, { layers });
      // Stations and roads are drawn thin, so a click just beside one still counts.
      const thin = layers.filter((id) => id.includes('station') || ['arterials', 'highways', 'tunnels', 'ferries', 'world-routes', 'fast-rails', 'world-rails', 'railways', 'trunk-roads', 'bridges', 'city-dots'].includes(id));
      const around = this.map.queryRenderedFeatures([[point.x - 3, point.y - 3], [point.x + 3, point.y + 3]], { layers: thin });
      for (const layerId of layers) {
        const feature = (thin.includes(layerId) ? around : rendered).find((candidate) => {
          const id = featureId(candidate);
          return candidate.layer.id === layerId && id && (layerId.includes('station') || this.contentIds.has(id));
        });
        if (feature) return { kind: layerId.includes('station') ? 'station' : 'place', id: featureId(feature) };
      }
      return undefined;
    };
    this.map.on('click', (event) => {
      const selection = findClickable(event.point);
      if (selection) this.onSelection(selection);
      // On the world map Monaco is a single shape; touching it goes down to the city.
      else if (this.isWorldView() && this.map.queryRenderedFeatures(event.point, { layers: ['land-fill'] }).some((feature) => feature.properties?.kind === 'monaco')) this.resetOverview();
    });
    let frame: number | undefined;
    let pending: MapMouseEvent | undefined;
    const clearHover = (): void => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      pending = undefined;
      this.map.getCanvas().style.cursor = '';
      this.onHover?.(undefined);
    };
    this.map.on('mousemove', (event) => {
      if (event.originalEvent.buttons !== 0) {
        clearHover();
        return;
      }
      pending = event;
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        const event = pending;
        pending = undefined;
        if (!event) return;
        const hovered = findClickable(event.point);
        this.map.getCanvas().style.cursor = hovered ? 'pointer' : '';
        this.onHover?.(hovered ? { selection: hovered, x: event.originalEvent.clientX, y: event.originalEvent.clientY } : undefined);
      });
    });
    this.map.getCanvas().addEventListener('mouseleave', clearHover);
    this.map.on('movestart', clearHover);
    this.map.once('remove', () => {
      clearHover();
      this.map.getCanvas().removeEventListener('mouseleave', clearHover);
    });
  }

  setDataset(name: DatasetName, data: Dataset): void {
    const shouldRefitOverview = shouldFitOverviewForDataset(name, this.isOverview);
    this.datasets[name] = data;
    const source = this.map.getSource(name) as GeoJSONSource | undefined;
    source?.setData(name === 'terrain' ? drawnTerrain(data) : name === 'labels' ? displayLabels(data) : name === 'blocks' || name === 'buildings' ? tagManhattanGeometry(data, this.datasets.districts) : data);
    if (name === 'roads' || name === 'metro_lines') for (const [id, derived] of Object.entries(overlaySources(this.datasets))) {
      if (derived.type === 'geojson') (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(derived.data);
    }
    if (name === 'districts') for (const id of ['blocks', 'buildings'] as const) (this.map.getSource(id) as GeoJSONSource | undefined)?.setData(tagManhattanGeometry(this.datasets[id], data));
    if (name === 'buildings' && this.selectedId) this.setSelectedId(this.selectedId);
    if (name === 'pois' || name === 'metro_stations') {
      (this.map.getSource('annotations') as GeoJSONSource | undefined)?.setData(createPointAnnotations(this.datasets));
    }
    if (this.activeSelection) this.syncSelectionHighlight();
    this.applyLensVisuals();
    this.applyRenderingState();
    if (shouldRefitOverview) this.fitInitialBounds();
  }

  setSelectedId(id: string | undefined): void {
    this.selectedId = id;
    this.applyRenderingState();
  }

  setSelectionHighlight(selection: MapSelection | undefined): void {
    this.activeSelection = selection;
    this.syncSelectionHighlight();
  }

  private syncSelectionHighlight(): void {
    const source = this.map.getSource('selection-highlight') as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(buildSelectionHighlight(this.activeSelection, this.datasets));
  }

  setLens(lensId: MapLensId): void {
    this.activeLens = lensId;
    if (lensId !== 'buildings') this.activeHeightBand = undefined;
    this.applyLensVisuals();
    this.applyRenderingState();
  }

  setHeightBandFilter(bandId: string | undefined): void {
    this.activeHeightBand = bandId;
    this.applyRenderingState();
  }

  private applyLensVisuals(): void {
    const isTransit = this.activeLens === 'transit';
    const isBuildings = this.activeLens === 'buildings';
    const isDistricts = this.activeLens === 'districts';

    if (this.map.getLayer('painted-terrain')) {
      // On a light map a lens steps the ground back by washing it out, not by darkening it.
      this.map.setPaintProperty('painted-terrain', 'raster-saturation', isTransit ? -0.7 : isBuildings ? -0.4 : isDistricts ? -0.55 : 0);
      this.map.setPaintProperty('painted-terrain', 'raster-brightness-min', isTransit ? 0.2 : isBuildings ? 0.08 : isDistricts ? 0.12 : 0);
    }
    if (this.map.getLayer('district-lens-fill')) {
      for (const id of ['district-lens-fill', 'hollywood-lens-fill']) this.map.setPaintProperty(id, 'fill-opacity', isDistricts ? 0.46 : 0);
    }
    if (this.map.getLayer('district-boundaries')) {
      this.map.setPaintProperty('district-boundaries', 'line-width', isDistricts ? 2 : 0.9);
      this.map.setPaintProperty('district-boundaries', 'line-opacity', isDistricts ? 0.9 : 0.34);
    }
    if (this.map.getLayer('metro-lines')) {
      this.map.setPaintProperty('metro-lines', 'line-opacity', isTransit ? 1 : metroOpacity);
    }
    if (this.map.getLayer('metro-casing')) {
      this.map.setPaintProperty('metro-casing', 'line-opacity', isTransit ? 1 : metroOpacity);
    }
  }

  setShowAllBuildings(enabled: boolean): void {
    this.showAllBuildings = enabled;
    this.applyRenderingState();
  }

  /** Where several places offer the ground, the quickest from here is found out once a week, after the first view is complete, and asked first. */
  private askNearestPlace(): void {
    const { ground } = this, KEY = 'ground-place', WEEK = 7 * 864e5;
    if (!ground || ground.places < 2) return;
    try { const [place, found] = JSON.parse(localStorage.getItem(KEY) ?? '[]') as [string?, number?]; if (place && Date.now() - found! < WEEK) { ground.prefer(place); return; } } catch { /* No storage here, or something else in it. */ }
    setTimeout(() => void ground.race().then((place) => { try { localStorage.setItem(KEY, JSON.stringify([place, Date.now()])); } catch { /* Found out again next time. */ } }), 6000);
  }
  /** Draws the map with fewer pixels on a phone that cannot keep up; see `Resolution`. */
  private keepSmooth(): void {
    const resolution = new Resolution(resolutions(window.devicePixelRatio)); let last = 0, intervals: number[] = [];
    this.map.on('movestart', () => { last = 0; intervals = []; });
    this.map.on('render', () => { if (!this.map.isMoving()) return; const now = performance.now(); if (last) intervals.push(now - last); last = now; });
    this.map.on('moveend', () => {
      const ratio = resolution.judge(intervals); intervals = [];
      if (ratio === this.map.getPixelRatio()) return;
      // Changing it counts as a movement to the map library, though the view stays where it is.
      setTimeout(() => {
        const wasApplyingLayout = this.applyingLayout; this.applyingLayout = true;
        try { this.map.setPixelRatio(ratio); this.map.redraw(); } finally { this.applyingLayout = wasApplyingLayout; }
      });
    });
  }
  /** Once a view is complete, the ground in its middle is fetched one step closer, so that zooming in finds it ready. */
  private fetchCloserGround(): void {
    if (!this.ground || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const { clientWidth, clientHeight } = this.map.getContainer(), { lng, lat } = this.map.getCenter(), zoom = this.map.getZoom() + Math.log2(512 / groundTileSize(window.devicePixelRatio));
    const tiles = closerTiles(zoom, [lng, lat], [clientWidth / 1024, clientHeight / 1024]);
    this.ground.prefetch(tiles.flatMap(([z, x, y]) => this.ground!.find(z, x, y, !this.plainGround) ?? []));
  }
  private applyRenderingState(): void {
    // With the buildings switched off, the ground is shown without them too.
    if (this.plainGround === this.layerVisibility.buildings) {
      this.plainGround = !this.plainGround;
      (this.map.getSource('painted-terrain') as RasterTileSource | undefined)?.setTiles(groundTiles(!this.plainGround));
    }
    const state = mapRenderState(
      this.map.getPitch(), this.layerVisibility.buildings, this.showAllBuildings, this.selectedId,
    );
    applyMapRenderState({
      setVisibility: (layerId, visible) => setVisibility(this.map, [layerId], visible),
      setKeyOnly: (keyOnly) => {
        if (this.map.getLayer('buildings-3d')) {
          this.map.setFilter('buildings-3d', keyOnly ? ['==', ['get', 'key'], 1] : null);
        }
      },
      setSelectedBuildingColor: (layerId, selectedId) => {
        if (this.map.getLayer(layerId)) {
          const baseColor = buildingColorExpression(selectedId);
          const color = this.activeLens === 'buildings' && this.activeHeightBand
            ? buildingBandColorExpression(this.activeHeightBand, selectedId, baseColor)
            : baseColor;
          this.map.setPaintProperty(layerId, layerId === 'buildings-flat' ? 'fill-color' : 'fill-extrusion-color', color);
        }
      },
    }, state);
  }

  setLayerVisible(group: LayerGroup, visible: boolean): void {
    this.layerVisibility[group] = visible;
    if (group !== 'buildings') setVisibility(this.map, layerIds[group], visible);
    this.applyRenderingState();
  }

  private applyLayerVisibility(): void {
    for (const group of Object.keys(layerIds) as LayerGroup[]) {
      if (group !== 'buildings') setVisibility(this.map, layerIds[group], this.layerVisibility[group]);
    }
    this.applyRenderingState();
  }

  updateLayout(): void {
    const refitOverview = this.isOverview;
    this.applyingLayout = true;
    try {
      this.map.resize();
      this.updateScaleControl();
      if (!refitOverview || !this.fitInitialBounds()) {
        const padding = this.getCameraPadding();
        const current = this.map.getPadding();
        if (padding.top !== current.top || padding.right !== current.right
          || padding.bottom !== current.bottom || padding.left !== current.left) {
          this.map.setPadding(padding);
        }
      }
    } finally {
      this.applyingLayout = false;
    }
  }

  setThreeDimensional(enabled: boolean): void {
    this.isOverview = false;
    if (!enabled) {
      this.map.easeTo({ pitch: 0, bearing: 0, padding: this.getCameraPadding(), duration: 650 });
      this.applyRenderingState();
      return;
    }
    const target = this.datasets.pois.features.find((feature) => feature.properties?.id === 'continental-tower');
    const continentalCenter = target?.geometry.type === 'Point'
      ? target.geometry.coordinates as [number, number]
      : undefined;
    const center = this.map.getCenter();
    const view = threeDimensionalView(
      this.map.getZoom(),
      [center.lng, center.lat],
      this.map.getBearing(),
      continentalCenter,
    );
    if (view.preset) {
      this.map.flyTo({
        center: view.center,
        zoom: view.zoom,
        pitch: view.pitch,
        bearing: view.bearing,
        padding: this.getCameraPadding(),
        duration: 1500,
        essential: true,
      });
    } else {
      this.map.easeTo({ pitch: view.pitch, padding: this.getCameraPadding(), duration: 650 });
    }
    this.applyRenderingState();
  }

  zoomBy(delta: number): void {
    this.isOverview = false;
    this.map.easeTo({ zoom: this.map.getZoom() + delta, duration: 240 });
  }

  panBy(dx: number, dy: number): void {
    this.isOverview = false;
    this.map.panBy([dx, dy], { duration: 180 });
  }

  resetNorth(): void {
    this.isOverview = false;
    this.map.easeTo({ bearing: 0, duration: 350 });
  }

  /** Shows both continents at once. */
  showWorld(): void {
    const bounds = overviewBounds(this.datasets.land);
    if (!bounds) return;
    this.isOverview = false;
    this.map.fitBounds(bounds, { padding: this.getCameraPadding(), absolutePadding: true, pitch: 0, bearing: 0, duration: 900, essential: true });
  }

  /** Whether the map is far enough out to show the world instead of the city. */
  isWorldView(): boolean {
    return this.map.getZoom() < MAP_ZOOM.region;
  }

  resetOverview(): void {
    const bounds = this.homeBounds();
    if (!bounds) return;
    this.applyingLayout = true;
    try {
      this.map.fitBounds(bounds, {
        padding: this.getCameraPadding(),
        absolutePadding: true,
        pitch: 0,
        bearing: 0,
        duration: 650,
        essential: true,
      });
      this.isOverview = true;
    } finally {
      this.applyingLayout = false;
    }
  }

  isInOverview(): boolean {
    return this.isOverview;
  }

  getCamera(): CameraSnapshot {
    const center = this.map.getCenter();
    return {
      zoom: this.map.getZoom(),
      lat: center.lat,
      lng: center.lng,
      pitch: this.map.getPitch(),
      bearing: this.map.getBearing(),
    };
  }

  restoreCamera(camera: CameraSnapshot): void {
    this.isOverview = false;
    this.applyingLayout = true;
    try {
      this.map.jumpTo({
        center: clampCenterToBounds({ lng: camera.lng, lat: camera.lat }, centerBounds),
        zoom: camera.zoom,
        pitch: camera.pitch,
        bearing: camera.bearing,
        padding: this.getCameraPadding(),
      });
    } finally {
      this.applyingLayout = false;
    }
    this.applyRenderingState();
  }

  focus(selection: MapSelection, initial = false): void {
    if (selection.kind === 'station') this.focusStation(selection.id, initial);
    else this.focusPlace(selection.id, initial);
  }

  focusPlace(id: string, initial = false): void {
    const duration = initial ? 0 : 850;
    const padding = this.getCameraPadding();
    const district = findById(this.datasets.districts, id), neighbour = (CONTINENTS[id] ?? [id]).flatMap((part) => findById(this.datasets.land, part));
    if (district.length > 0 || neighbour.length > 0) {
      this.isOverview = false;
      const points = (district.length > 0 ? district : neighbour).flatMap((feature) => positions(feature.geometry));
      this.map.fitBounds(boundsFromPositions(points), { padding, absolutePadding: true, duration, essential: true });
      return;
    }
    if (id === 'airport') {
      const airport = this.datasets.surface.features.filter(f => f.properties.kind === 'airport');
      if (airport.length) {
        this.isOverview = false;
        this.map.fitBounds(boundsFromPositions(airport.flatMap(f => positions(f.geometry))), { padding, absolutePadding: true, duration, essential: true, maxZoom: 13 });
        return;
      }
    }
    const park = findById(this.datasets.parks, id);
    const road = findById(this.datasets.roads, id);
    const geometry = park.length > 0 ? park : road;
    if (geometry.length > 0) {
      const points = geometry.flatMap((feature) => positions(feature.geometry));
      const bounds = boundsFromPositions(points);
      const fit = this.map.cameraForBounds(bounds, { padding, maxZoom: 15 });
      const center = centerOf(geometry);
      if (fit && center) {
        this.isOverview = false;
        this.map.easeTo({
          center,
          zoom: geometryFocusZoom(this.map.getZoom(), fit.zoom ?? 15),
          padding,
          duration,
          essential: true,
        });
        return;
      }
    }
    const point = findById(this.datasets.pois, id);
    const center = centerOf(point);
    if (center) {
      this.isOverview = false;
      this.map.easeTo({
        center,
        // Out in the world there is nothing to see from close by.
        zoom: point[0]?.properties?.region === 'world' ? id === 'nile' ? 7.6 : 9.8 : pointFocusZoom(this.map.getZoom(), 15),
        padding,
        duration,
        essential: true,
      });
    }
  }

  focusStation(id: string, initial = false): void {
    const station = this.datasets.metro_stations.features.find((feature) => feature.properties?.id === id);
    const center = station?.geometry.type === 'Point'
      ? station.geometry.coordinates as [number, number]
      : undefined;
    if (!center) return;
    this.isOverview = false;
    this.map.easeTo({
      center,
      zoom: pointFocusZoom(this.map.getZoom(), 14),
      padding: this.getCameraPadding(),
      duration: initial ? 0 : 850,
      essential: true,
    });
  }
}
