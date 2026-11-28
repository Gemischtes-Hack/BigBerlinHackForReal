import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChevronIcon } from '../ui/icons.tsx';

export type SheetPosition = 'collapsed' | 'metrics' | 'detail';

const ORDER: readonly SheetPosition[] = ['collapsed', 'metrics', 'detail'];

const LABEL: Record<SheetPosition, string> = {
  collapsed: 'eingeklappt',
  metrics: 'Kennzahlen',
  detail: 'Details',
};

/** Height of each position for a viewport height. The map keeps a visible strip at every position. */
export function sheetHeights(viewportHeight: number): Record<SheetPosition, number> {
  const collapsed = 112;
  const detail = Math.max(collapsed + 80, Math.min(Math.round(viewportHeight * 0.62), viewportHeight - 300));
  const metrics = Math.max(collapsed + 40, Math.min(Math.round(viewportHeight * 0.5), 404, detail - 60));
  return { collapsed, metrics, detail };
}

function useViewportHeight(): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const update = () => setHeight(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return height;
}

interface SheetProps {
  position: SheetPosition;
  onPositionChange(position: SheetPosition): void;
  /** Reports the settled height so the map can keep the route clear of the sheet. */
  onHeight(height: number): void;
  /** Always visible, also when collapsed. */
  summary: ReactNode;
  children: ReactNode;
}

/**
 * Bottom sheet with three positions. Dragging the grip, the two buttons and
 * the arrow keys on the grip all perform the same transitions.
 */
export function Sheet({ position, onPositionChange, onHeight, summary, children }: SheetProps) {
  const viewportHeight = useViewportHeight();
  const heights = sheetHeights(viewportHeight);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ startY: number; startHeight: number; lastY: number; lastT: number; velocity: number; moved: boolean } | null>(null);

  const settled = heights[position];
  useLayoutEffect(() => onHeight(settled), [settled, onHeight]);

  const index = ORDER.indexOf(position);
  const step = (offset: number) => {
    const next = ORDER[index + offset];
    if (next) onPositionChange(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // The two step buttons keep their own clicks; capturing the pointer here
    // would redirect them to the grip.
    if (event.button !== 0 || (event.target as Element).closest('[data-sheet-step]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: settled, lastY: event.clientY, lastT: event.timeStamp, velocity: 0, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.abs(dy) < 4) return;
    state.moved = true;
    const dt = Math.max(event.timeStamp - state.lastT, 1);
    state.velocity = (event.clientY - state.lastY) / dt;
    state.lastY = event.clientY;
    state.lastT = event.timeStamp;
    setDragHeight(Math.min(heights.detail, Math.max(heights.collapsed, state.startHeight - dy)));
  };

  const endDrag = () => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (!state.moved || dragHeight === null) {
      // A tap on the grip without dragging steps upwards and wraps around.
      setDragHeight(null);
      onPositionChange(ORDER[(index + 1) % ORDER.length]!);
      return;
    }
    // A flick carries the sheet towards the next position in its direction;
    // a drag that came to rest before release stays where it was let go.
    const resting = performance.now() - state.lastT > 90;
    const projected = dragHeight - (resting ? 0 : state.velocity * 180);
    const nearest = ORDER.reduce((best, candidate) =>
      Math.abs(heights[candidate] - projected) < Math.abs(heights[best] - projected) ? candidate : best,
    );
    setDragHeight(null);
    onPositionChange(nearest);
  };

  const onGripKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp') step(1);
    else if (event.key === 'ArrowDown') step(-1);
    else if (event.key === 'Home') onPositionChange('detail');
    else if (event.key === 'End') onPositionChange('collapsed');
    else return;
    event.preventDefault();
  };

  return (
    <section
      className="sheet panel"
      aria-label="Etappe"
      data-position={position}
      data-dragging={dragHeight !== null || undefined}
      data-testid="sheet"
      style={{ height: dragHeight ?? settled }}
    >
      <div
        className="sheet-grip"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <button type="button" className="icon-button" data-sheet-step aria-label="Blatt verkleinern" disabled={index === 0} onClick={() => step(-1)}>
          <ChevronIcon direction="down" />
        </button>
        <button
          type="button"
          className="sheet-handle"
          aria-label={`Blatt, Stellung ${LABEL[position]}. Pfeil auf oder ab ändert die Stellung.`}
          onKeyDown={onGripKey}
          onClick={(event) => {
            // Pointer taps are handled with the drag; this is Enter or Space.
            if (event.detail === 0) onPositionChange(ORDER[(index + 1) % ORDER.length]!);
          }}
        >
          <span className="sheet-handle-bar" />
        </button>
        <button
          type="button"
          className="icon-button"
          data-sheet-step
          aria-label="Blatt vergrößern"
          disabled={index === ORDER.length - 1}
          onClick={() => step(1)}
        >
          <ChevronIcon direction="up" />
        </button>
      </div>
      <div className="sheet-summary">{summary}</div>
      <div className="sheet-body" inert={position === 'collapsed'}>
        {children}
      </div>
    </section>
  );
}
