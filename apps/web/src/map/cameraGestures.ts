import type * as maplibregl from 'maplibre-gl';

/** Same speeds as MapLibre's own right-drag rotate and pitch. */
const BEARING_PER_PX = 0.8;
const PITCH_PER_PX = -0.5;
const CLICK_TOLERANCE_PX = 3;

/** Mac users expect ⌘ for map tools; everyone else gets Ctrl. */
export function isApplePlatform(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export interface MetaDrag {
  setEnabled(enabled: boolean): void;
  destroy(): void;
}

/**
 * MapLibre turns and tilts the camera with right-drag and Ctrl+drag. On a Mac
 * Ctrl+click is a right click, and many map apps use ⌘+drag instead, so this
 * adds ⌘(meta)+drag with the same behaviour: sideways turns, up and down tilts.
 *
 * It listens in the capture phase on the canvas container, before MapLibre's
 * own handlers, so the same drag does not also pan the map.
 */
export function attachMetaDrag(map: maplibregl.Map, onUse: () => void): MetaDrag {
  const container = map.getCanvasContainer();
  let enabled = false;
  let last: { x: number; y: number } | null = null;
  let start: { x: number; y: number } | null = null;
  let dragged = false;

  const move = (event: MouseEvent) => {
    if (!last || !start) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    last = { x: event.clientX, y: event.clientY };
    if (!dragged && Math.hypot(event.clientX - start.x, event.clientY - start.y) < CLICK_TOLERANCE_PX) return;
    if (!dragged) onUse();
    dragged = true;
    map.jumpTo(
      { bearing: map.getBearing() + dx * BEARING_PER_PX, pitch: Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + dy * PITCH_PER_PX)) },
      { originalEvent: event },
    );
  };

  const up = () => {
    last = null;
    start = null;
    container.classList.remove('camera-turning');
    window.removeEventListener('mousemove', move, true);
    window.removeEventListener('mouseup', up, true);
  };

  const down = (event: MouseEvent) => {
    dragged = false;
    if (!enabled || event.button !== 0 || !event.metaKey || event.ctrlKey) return;
    // Keep MapLibre's pan from seeing this drag.
    event.stopPropagation();
    event.preventDefault();
    last = start = { x: event.clientX, y: event.clientY };
    container.classList.add('camera-turning');
    window.addEventListener('mousemove', move, true);
    window.addEventListener('mouseup', up, true);
  };

  // A turn is not a tap on the route.
  const click = (event: MouseEvent) => {
    if (!dragged) return;
    dragged = false;
    event.stopPropagation();
  };

  container.addEventListener('mousedown', down, true);
  container.addEventListener('click', click, true);

  return {
    setEnabled(next) {
      enabled = next;
      if (!next) up();
    },
    destroy() {
      up();
      container.removeEventListener('mousedown', down, true);
      container.removeEventListener('click', click, true);
    },
  };
}
