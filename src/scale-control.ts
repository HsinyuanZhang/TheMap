import type { IControl, Map as MapLibreMap } from 'maplibre-gl';
import { MAP_ZOOM } from './map-lod';
import { WORLD_SCALE } from './map-overlays';

/** The length shown on the scale bar, and how wide it is drawn: the longest of 1, 2, 3 or 5 times a power of ten that fits. */
export function scaleBar(metresPerPixel: number, zoom: number, widest = 120): { label: string; width: number } {
  // The world is drawn at a tenth of the size of the city, so from afar a distance counts ten times.
  const scale = metresPerPixel * (zoom < MAP_ZOOM.region ? WORLD_SCALE : 1), most = scale * widest, power = 10 ** Math.floor(Math.log10(most)), lead = most / power;
  const length = power * (lead >= 5 ? 5 : lead >= 3 ? 3 : lead >= 2 ? 2 : 1);
  return { label: length >= 1000 ? `${length / 1000} km` : `${length} m`, width: Math.round(length / scale) };
}
export class WorldScaleControl implements IControl {
  private map?: MapLibreMap;
  private readonly bar = document.createElement('div');
  private readonly update = (): void => {
    const map = this.map!, y = map.getContainer().clientHeight / 2, x = map.getContainer().clientWidth / 2;
    const { label, width } = scaleBar(map.unproject([x - 50, y]).distanceTo(map.unproject([x + 50, y])) / 100, map.getZoom());
    if (this.bar.textContent !== label) this.bar.textContent = label;
    this.bar.style.width = `${width}px`;
  };
  onAdd(map: MapLibreMap): HTMLElement {
    this.map = map; this.bar.className = 'maplibregl-ctrl maplibregl-ctrl-scale';
    map.on('move', this.update); this.update();
    return this.bar;
  }
  onRemove(): void { this.map?.off('move', this.update); this.bar.remove(); this.map = undefined; }
}
