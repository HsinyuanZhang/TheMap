import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_UI_STATE,
  formatCameraParam,
  formatHashState,
  loadPersistedUiState,
  parseCameraParam,
  parseHashState,
  savePersistedUiState,
  UI_STATE_STORAGE_KEY,
} from '../src/view-state';

test('URL hash parses and formats place and camera state with zoom and pitch clamping', () => {
  assert.deepEqual(parseHashState(''), {});
  assert.deepEqual(parseHashState('#place=central'), { place: 'central' });
  assert.deepEqual(parseHashState('#v=12.40/40.1520/-149.8450'), {
    camera: { zoom: 12.4, lat: 40.152, lng: -149.845, pitch: 0, bearing: 0 },
  });
  assert.deepEqual(parseHashState('#place=continental-tower&v=19/40.02/-149.91/90/-18'), {
    place: 'continental-tower',
    camera: { zoom: 15.5, lat: 40.02, lng: -149.91, pitch: 75, bearing: -18 },
  });
  assert.deepEqual(parseCameraParam('5/40.1/-149.8'), {
    zoom: 8.4, lat: 40.1, lng: -149.8, pitch: 0, bearing: 0,
  });
  assert.equal(parseCameraParam('not-a-camera'), undefined);
  assert.equal(parseCameraParam('12/99/-149.8'), undefined);

  assert.equal(formatCameraParam({ zoom: 12.4, lat: 40.152, lng: -149.845, pitch: 0, bearing: 0 }), '12.40/40.1520/-149.8450');
  assert.equal(formatCameraParam({ zoom: 14.6, lat: 40.02, lng: -149.91, pitch: 65, bearing: -18 }), '14.60/40.0200/-149.9100/65/-18');
  assert.equal(formatHashState({}), '');
  assert.equal(
    formatHashState({ place: 'central', camera: { zoom: 12.5, lat: 40.1, lng: -149.8, pitch: 0, bearing: 0 } }),
    '#place=central&v=12.50/40.1000/-149.8000',
  );
});

test('UI state persistence saves, restores, and tolerates corrupt or missing storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };

  assert.deepEqual(loadPersistedUiState(mockStorage), DEFAULT_UI_STATE);

  const saved = {
    lens: 'transit' as const,
    layers: { metro: true, roads: false, buildings: true, places: false },
    allBuildings: true,
    legendOpen: true,
  };
  savePersistedUiState(saved, mockStorage);
  assert.deepEqual(loadPersistedUiState(mockStorage), saved);

  store.set(UI_STATE_STORAGE_KEY, '{not-valid-json');
  assert.deepEqual(loadPersistedUiState(mockStorage), DEFAULT_UI_STATE);

  store.set(UI_STATE_STORAGE_KEY, JSON.stringify({ lens: 'unknown', layers: { metro: false } }));
  assert.deepEqual(loadPersistedUiState(mockStorage), {
    ...DEFAULT_UI_STATE,
    layers: { ...DEFAULT_UI_STATE.layers, metro: false },
  });
});
