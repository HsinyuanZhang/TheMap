import { beverlyHills } from '../data/beverly-hills';

export function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** The Beverly hills without their foot: the highest of them rules, and close ones run into each other. */
export function beverlyCrest(x: number, y: number): number {
  let sum = 0;
  for (const hill of beverlyHills) {
    const dx = (x - hill.center[0]) / hill.sigmaX, dy = (y - hill.center[1]) / hill.sigmaY, away = dx * dx + dy * dy;
    if (away < 9) sum += (hill.peak * hill.peak) ** 2 * Math.exp(-2 * away);
  }
  return Math.sqrt(Math.sqrt(sum));
}

export function beverlyHeight(x: number, y: number, crest?: number): number {
  if (x < 9 || x > 28 || y < 0 || y > 9) return 0;
  if (y < 2.8) return Math.min(35, 18 + 8 * Math.sin(x * 0.6)) * smooth((2.8 - y) / 0.5);
  const edge = Math.min(x - 15.3, 28 - x, y - 2.8, 9 - y);
  if (edge <= 0) return 0;
  return Math.min(320, (crest ?? beverlyCrest(x, y)) * smooth(edge / 1.15));
}
