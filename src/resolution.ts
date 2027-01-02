/** Below some forty frames a second movement is no longer smooth. */
const SLOW = 24;
/** The densities, in pixels of the picture per pixel of the page, at which the map may be drawn on a screen of this density, finest first. */
export const resolutions = (deviceRatio: number): number[] => { const finest = Math.min(deviceRatio, 2.5); return [finest, ...[2, 1.5].filter((ratio) => ratio < finest)]; };

/**
 * Decides, from how smoothly the map has been moving, whether it should be drawn with fewer pixels. Most of the work on a phone is done by its graphics
 * chip and grows with the number of pixels, so on a slow one this is what helps. It goes one step at a time, and back again if the step has not helped:
 * then something else is holding the phone up, such as a battery saver that allows only thirty frames a second.
 */
export class Resolution {
  private step = 0;
  private slow = 0;
  private before?: number;
  private settled = false;
  constructor(private readonly steps: readonly number[]) {}
  get ratio(): number { return this.steps[this.step]!; }
  /** Takes the times between the frames of one movement, in milliseconds, and returns the density to draw at from now on. */
  judge(intervals: readonly number[]): number {
    const frames = intervals.filter((time) => time < 250).sort((a, b) => a - b), usual = frames[frames.length >> 1];
    if (this.settled || usual === undefined || frames.length < 15) return this.ratio;
    if (this.before !== undefined) {
      if (usual > this.before * 0.87) { this.step--; this.settled = true; return this.ratio; }
      this.before = undefined;
    }
    // Once may be chance: something may have been loading.
    this.slow = usual > SLOW ? this.slow + 1 : 0;
    if (this.slow >= 2 && this.step < this.steps.length - 1) { this.before = usual; this.slow = 0; this.step++; }
    return this.ratio;
  }
}
