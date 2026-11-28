/** Below this many frames per second the 3D view hands back to 2D. */
export const MIN_FPS = 20;
const WINDOW = 45;

/** True when the median frame interval of a window is slower than the limit. */
export function tooSlow(intervalsMs: readonly number[], minFps = MIN_FPS): boolean {
  if (intervalsMs.length < 10) return false;
  const sorted = [...intervalsMs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  return median > 1000 / minFps;
}

/** `?terrain=slow` pretends the device cannot keep up, for checking the fallback by hand. */
export function slowRequested(): boolean {
  return new URLSearchParams(window.location.search).get('terrain') === 'slow';
}

/**
 * Watches frame pacing while the map is busy rendering. Two slow windows in a
 * row trigger the fallback, so one hitch during tile loading does not.
 */
export function watchFrames(isRendering: () => boolean, onSlow: () => void): () => void {
  if (slowRequested()) {
    const timer = window.setTimeout(onSlow, 1500);
    return () => window.clearTimeout(timer);
  }
  let frame = 0;
  let last = performance.now();
  let intervals: number[] = [];
  let strikes = 0;
  const tick = (now: number) => {
    if (isRendering()) intervals.push(now - last);
    last = now;
    if (intervals.length >= WINDOW) {
      strikes = tooSlow(intervals) ? strikes + 1 : 0;
      intervals = [];
      if (strikes >= 2) {
        onSlow();
        return;
      }
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
