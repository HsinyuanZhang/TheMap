export type LayerGroup = 'metro' | 'roads' | 'buildings' | 'places';

export const layerIds = {
  metro: ['metro-casing', 'metro-lines', 'transfer-stations', 'normal-stations', 'station-labels', 'transfer-station-labels', 'metro-badges'],
  roads: ['highway-casing', 'highways', 'arterial-casing', 'arterials', 'local-roads-casing', 'rural-roads-casing', 'local-roads', 'rural-roads', 'highway-centerline', 'highway-shields', 'road-labels', 'bridges', 'bridge-decks', 'rail-tunnels', 'railways', 'railway-gaps', 'tunnel-casing', 'tunnels', 'tunnel-labels', 'rail-labels', 'trunk-roads', 'trunk-roads-casing', 'world-routes', 'world-rails', 'fast-rails-casing', 'fast-rails', 'ferries', 'route-labels'],
  buildings: ['building-shadows-low', 'building-shadows-high', 'buildings-flat', 'buildings-3d', 'stadiums-3d', 'trees-3d'],
  places: ['overview-place-labels', 'park-labels', 'landmark-labels', 'other-place-labels', 'hollywood-labels', 'rail-station-labels', 'world-place-labels', 'town-labels', 'city-dots', 'capital-dot', 'city-names'],
} as const satisfies Record<LayerGroup, readonly string[]>;
