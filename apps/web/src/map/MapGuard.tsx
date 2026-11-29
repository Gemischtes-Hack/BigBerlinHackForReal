import { Component, createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import './map-guard.css';

/** Tells the guard that the map's WebGL context is lost (Safari drops it under memory pressure). */
const ContextLost = createContext<(() => void) | null>(null);

/** For the map inside a MapGuard: call the returned function on MapLibre's `webglcontextlost`. */
export function useMapContextLost(): (() => void) | null {
  return useContext(ContextLost);
}

class Boundary extends Component<{ onError(error: Error): void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: Error) {
    console.warn('[map] the map stopped:', error.message);
    this.props.onError(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** A failure this soon after the last one is not retried by itself. */
const RETRY_WINDOW_MS = 15_000;

/**
 * Keeps a map view from taking the page down. A render error re-mounts the map once;
 * a second one, or a lost WebGL context, unmounts the map (freeing its memory) and shows
 * a placeholder that re-mounts it on tap. `frame` sizes the placeholder like the map.
 */
export function MapGuard({ children, frame }: { children: ReactNode; frame: string }) {
  const [attempt, setAttempt] = useState(0);
  const [paused, setPaused] = useState<'lost' | 'error' | null>(null);
  const lastError = useRef(0);
  const onLost = useCallback(() => setPaused('lost'), []);
  const onError = useCallback(() => {
    const now = Date.now();
    const again = now - lastError.current < RETRY_WINDOW_MS;
    lastError.current = now;
    if (again) setPaused('error');
    else setAttempt((count) => count + 1);
  }, []);
  const reload = () => {
    setPaused(null);
    setAttempt((count) => count + 1);
  };
  if (paused) {
    return (
      <div className={`${frame} map-paused-frame`} data-map-paused={paused}>
        <button type="button" className="map-paused" onClick={reload}>
          <strong>Map paused</strong>
          <span>Tap to reload map</span>
        </button>
      </div>
    );
  }
  return (
    <Boundary key={attempt} onError={onError}>
      <ContextLost value={onLost}>{children}</ContextLost>
    </Boundary>
  );
}
