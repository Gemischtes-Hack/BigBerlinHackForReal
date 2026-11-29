// One MapLibre map at a time: every map registers here and is disposed through here.
// Phones keep only a few WebGL contexts (WebKit warns "too many active WebGL contexts"
// and drops the oldest); a map left behind by a view that is gone would hold one.

interface Disposable {
  remove(): void;
  getContainer(): HTMLElement;
}

const live = new Set<Disposable>();

function removeQuietly(map: Disposable): void {
  try {
    map.remove();
  } catch (error) {
    // a map whose context is already lost may throw while tearing down; the view must not go with it
    console.warn('[map] could not remove the map cleanly:', error instanceof Error ? error.message : error);
  }
}

/** Registers a new map; any map whose container has left the page is removed first. */
export function trackMap(map: Disposable): void {
  for (const other of live) {
    if (other !== map && !other.getContainer().isConnected) {
      live.delete(other);
      removeQuietly(other);
    }
  }
  live.add(map);
}

/** Removes the map and frees its WebGL context; never throws. */
export function disposeMap(map: Disposable): void {
  live.delete(map);
  removeQuietly(map);
}

/** How many maps are alive, for checks. */
export function liveMaps(): number {
  return live.size;
}
