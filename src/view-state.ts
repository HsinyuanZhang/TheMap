import { mapCameraLimits } from './map-camera';
import type { LayerGroup } from './map-layer-groups';
import type { MapLensId } from './map-lenses';

export interface CameraSnapshot {
  zoom: number;
  lat: number;
  lng: number;
  pitch: number;
  bearing: number;
}

export interface HashState {
  place?: string;
  camera?: CameraSnapshot;
}

export interface PersistedUiState {
  lens: MapLensId;
  layers: Record<LayerGroup, boolean>;
  allBuildings: boolean;
  legendOpen: boolean;
}

export const UI_STATE_STORAGE_KEY = 'themap.ui.v1';

const VALID_LENSES: ReadonlySet<string> = new Set(['standard', 'transit', 'buildings', 'districts']);

export const DEFAULT_UI_STATE: PersistedUiState = {
  lens: 'standard',
  layers: { metro: true, roads: true, buildings: true, places: true },
  allBuildings: false,
  legendOpen: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed === '-0' || fixed === '-0.00' || fixed === '-0.0000' ? (0).toFixed(digits) : fixed;
}

export function parseCameraParam(raw: string | null): CameraSnapshot | undefined {
  if (!raw) return undefined;
  const parts = raw.split('/').map(Number);
  if (parts.length < 3 || parts.length > 5 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [zoom, lat, lng, pitch = 0, bearing = 0] = parts as [number, number, number, number?, number?];
  if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return undefined;
  return {
    zoom: clamp(zoom, mapCameraLimits.minZoom, mapCameraLimits.maxZoom),
    lat,
    lng,
    pitch: clamp(pitch, 0, mapCameraLimits.maxPitch),
    bearing: ((bearing + 180) % 360 + 360) % 360 - 180,
  };
}

export function formatCameraParam(camera: CameraSnapshot): string {
  const zoom = round(clamp(camera.zoom, mapCameraLimits.minZoom, mapCameraLimits.maxZoom), 2);
  const lat = round(camera.lat, 4);
  const lng = round(camera.lng, 4);
  const pitch = Math.round(clamp(camera.pitch, 0, mapCameraLimits.maxPitch));
  const bearing = Math.round(camera.bearing);
  if (pitch !== 0 || bearing !== 0) return `${zoom}/${lat}/${lng}/${pitch}/${bearing}`;
  return `${zoom}/${lat}/${lng}`;
}

export function parseHashState(hash: string): HashState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const place = params.get('place') ?? undefined;
  const camera = parseCameraParam(params.get('v'));
  return {
    ...(place ? { place } : {}),
    ...(camera ? { camera } : {}),
  };
}

export function formatHashState(state: HashState): string {
  const parts: string[] = [];
  if (state.place) parts.push(`place=${encodeURIComponent(state.place)}`);
  if (state.camera) parts.push(`v=${formatCameraParam(state.camera)}`);
  return parts.length > 0 ? `#${parts.join('&')}` : '';
}

export function loadPersistedUiState(storage?: Pick<Storage, 'getItem'>): PersistedUiState {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!target) return { ...DEFAULT_UI_STATE, layers: { ...DEFAULT_UI_STATE.layers } };
  try {
    const raw = target.getItem(UI_STATE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UI_STATE, layers: { ...DEFAULT_UI_STATE.layers } };
    const parsed = JSON.parse(raw) as Partial<PersistedUiState>;
    const lens = typeof parsed.lens === 'string' && VALID_LENSES.has(parsed.lens)
      ? parsed.lens as MapLensId
      : DEFAULT_UI_STATE.lens;
    const rawLayers = (parsed.layers ?? {}) as Partial<Record<LayerGroup, unknown>>;
    return {
      lens,
      layers: {
        metro: typeof rawLayers.metro === 'boolean' ? rawLayers.metro : DEFAULT_UI_STATE.layers.metro,
        roads: typeof rawLayers.roads === 'boolean' ? rawLayers.roads : DEFAULT_UI_STATE.layers.roads,
        buildings: typeof rawLayers.buildings === 'boolean' ? rawLayers.buildings : DEFAULT_UI_STATE.layers.buildings,
        places: typeof rawLayers.places === 'boolean' ? rawLayers.places : DEFAULT_UI_STATE.layers.places,
      },
      allBuildings: typeof parsed.allBuildings === 'boolean' ? parsed.allBuildings : DEFAULT_UI_STATE.allBuildings,
      legendOpen: typeof parsed.legendOpen === 'boolean' ? parsed.legendOpen : DEFAULT_UI_STATE.legendOpen,
    };
  } catch {
    return { ...DEFAULT_UI_STATE, layers: { ...DEFAULT_UI_STATE.layers } };
  }
}

export function savePersistedUiState(
  state: PersistedUiState,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(UI_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private browsing restrictions.
  }
}
