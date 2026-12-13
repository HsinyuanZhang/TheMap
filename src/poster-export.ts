import type { MapLensDefinition } from './map-lenses';
import type { Map as MapLibreMap } from 'maplibre-gl';

export interface PosterMetadata {
  lens: MapLensDefinition;
  selectedTitle?: string;
  selectedSubtitle?: string;
}

const POSTER_W = 1600;
const POSTER_H = 900;
const BAR_H = 112;

export function composeAtlasPoster(
  mapCanvas: HTMLCanvasElement,
  meta: PosterMetadata,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create 2D poster canvas context.');

  const mapH = POSTER_H - BAR_H;
  ctx.fillStyle = '#14191f';
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // Center-crop the live MapLibre canvas cleanly into the 1600x788 map viewport.
  const srcW = mapCanvas.width;
  const srcH = mapCanvas.height;
  if (srcW === 0 || srcH === 0) throw new Error('Map canvas is empty.');
  if (srcW > 0 && srcH > 0) {
    const srcAspect = srcW / srcH;
    const dstAspect = POSTER_W / mapH;
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    if (srcAspect > dstAspect) {
      sw = srcH * dstAspect;
      sx = (srcW - sw) / 2;
    } else {
      sh = srcW / dstAspect;
      sy = (srcH - sh) / 2;
    }
    ctx.drawImage(mapCanvas, sx, sy, sw, sh, 0, 0, POSTER_W, mapH);
  }

  // Subtle dark edge vignette over the map area.
  const vignette = ctx.createRadialGradient(
    POSTER_W / 2, mapH / 2, mapH * 0.36,
    POSTER_W / 2, mapH / 2, POSTER_W * 0.64,
  );
  vignette.addColorStop(0, 'rgba(12, 16, 20, 0)');
  vignette.addColorStop(1, 'rgba(10, 13, 17, 0.36)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, POSTER_W, mapH);

  // Charcoal open-world bottom cartouche bar.
  const barGrad = ctx.createLinearGradient(0, mapH, 0, POSTER_H);
  barGrad.addColorStop(0, '#1c2127');
  barGrad.addColorStop(1, '#12161b');
  ctx.fillStyle = barGrad;
  ctx.fillRect(0, mapH, POSTER_W, BAR_H);

  // Outer frame + steel divider line.
  ctx.strokeStyle = '#6f7a85';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, mapH + 1);
  ctx.lineTo(POSTER_W, mapH + 1);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(196, 206, 216, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, POSTER_W - 2, POSTER_H - 2);

  // Emblem on the left.
  const cx = 64;
  const cy = mapH + BAR_H / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#20262d';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#dce3ea';
  ctx.stroke();

  ctx.fillStyle = '#eef2f6';
  ctx.font = '700 26px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('M', cx, cy + 1);

  // Main title & subtitle.
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#eef2f6';
  ctx.font = '700 30px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif';
  ctx.fillText('摩纳哥地图', 108, mapH + 54);

  ctx.fillStyle = '#9aa5b1';
  ctx.font = '15px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif';
  ctx.fillText('摩纳哥特别行政区 · 开放世界城市地图', 108, mapH + 84);

  // Center lens badge.
  const midX = 630;
  ctx.strokeStyle = 'rgba(196, 206, 216, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(midX - 28, mapH + 24);
  ctx.lineTo(midX - 28, POSTER_H - 24);
  ctx.stroke();

  ctx.fillStyle = '#eef2f6';
  ctx.font = '600 19px "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif';
  ctx.fillText(meta.selectedTitle ? `${meta.lens.label} · ${meta.selectedTitle}` : meta.lens.label, midX, mapH + 50);

  ctx.fillStyle = '#9aa5b1';
  ctx.font = '15px system-ui, -apple-system, sans-serif';
  const caption = meta.selectedSubtitle || meta.lens.description;
  ctx.fillText(caption.slice(0, 42), midX, mapH + 80);

  // Right attribution / offline cartography mark.
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8b96a3';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.fillText('本地矢量与地形渲染 · TheMap', POSTER_W - 40, mapH + 54);
  ctx.fillStyle = '#cbd4dd';
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('MONACO CITY MAP', POSTER_W - 40, mapH + 80);

  return canvas;
}

export function captureAtlasPoster(map: Pick<MapLibreMap, 'loaded' | 'once' | 'on' | 'off' | 'triggerRepaint' | 'getCanvas'>, meta: PosterMetadata): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      map.off('idle', render);
      map.off('render', capture);
      map.off('remove', removed);
    };
    const removed = (): void => {
      cleanup();
      reject(new Error('Map removed during export.'));
    };
    const capture = (): void => {
      cleanup();
      try { resolve(composeAtlasPoster(map.getCanvas(), meta)); }
      catch (error) { reject(error); }
    };
    const render = (): void => {
      map.once('render', capture);
      map.triggerRepaint();
    };
    map.once('remove', removed);
    if (map.loaded()) render();
    else map.once('idle', render);
  });
}

export async function downloadAtlasPoster(map: MapLibreMap, meta: PosterMetadata): Promise<void> {
  const poster = await captureAtlasPoster(map, meta);
  const link = document.createElement('a');
  const slug = meta.selectedTitle ? `-${meta.selectedTitle}` : '';
  link.download = `monaco-map-${meta.lens.id}${slug}.png`;
  link.href = poster.toDataURL('image/png');
  link.click();
}
