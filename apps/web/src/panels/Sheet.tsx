import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react';

export type SheetPosition = 'collapsed' | 'metrics' | 'detail';

const ORDER: readonly SheetPosition[] = ['collapsed', 'metrics', 'detail'];

const LABEL: Record<SheetPosition, string> = {
  collapsed: 'eingeklappt',
  metrics: 'Kennzahlen',
  detail: 'Details',
};

/** Height of each position for the height below the app header. The map keeps a visible strip at every position. */
export function sheetHeights(availableHeight: number): Record<SheetPosition, number> {
  const collapsed = 112;
  const detail = Math.max(collapsed + 80, Math.min(Math.round(availableHeight * 0.62), availableHeight - 300));
  const metrics = Math.max(collapsed + 40, Math.min(Math.round(availableHeight * 0.5), 404, detail - 60));
  return { collapsed, metrics, detail };
}

/** Height of the area the sheet is placed in, which sits below the app header. */
function useAvailableHeight(ref: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useLayoutEffect(() => {
    const area = ref.current?.parentElement;
    if (!area) return;
    const update = () => setHeight(area.clientHeight || window.innerHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(area);
    return () => observer.disconnect();
  }, [ref]);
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
  /** Heights of the three positions for the available height; the stage sheet's by default. */
  heights?: (availableHeight: number) => Record<SheetPosition, number>;
  /** Accessible name of the sheet. */
  label?: string;
}

/**
 * The grip supports dragging, tapping and keyboard changes between the three positions.
 */
export function Sheet({ position, onPositionChange, onHeight, summary, children, heights: heightsFor = sheetHeights, label = 'Etappe' }: SheetProps) {
  const section = useRef<HTMLElement>(null);
  const heights = heightsFor(useAvailableHeight(section));
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const drag = useRef<{ startY: number; startHeight: number; lastY: number; lastT: number; velocity: number; moved: boolean } | null>(null);

  const settled = heights[position];
  useLayoutEffect(() => onHeight(settled), [settled, onHeight]);

  const index = ORDER.indexOf(position);
  const step = (offset: number) => {
    const next = ORDER[index + offset];
    if (next) onPositionChange(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startY: event.clientY, startHeight: settled, lastY: event.clientY, lastT: event.timeStamp, velocity: 0, moved: false };
  };

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state || !event.isPrimary) return;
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
      ref={section}
      className="sheet panel"
      aria-label={label}
      data-position={position}
      data-dragging={dragHeight !== null || undefined}
      data-testid="sheet"
      style={{ height: dragHeight ?? settled }}
    >
      <button
        type="button"
        className="sheet-handle"
        aria-label={`Blatt, Stellung ${LABEL[position]}. Pfeil auf oder ab ändert die Stellung.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => { if (event.isPrimary) endDrag(); }}
        onPointerCancel={(event) => {
          if (!event.isPrimary) return;
          drag.current = null;
          setDragHeight(null);
        }}
        onKeyDown={onGripKey}
        onClick={(event) => {
          if (event.detail === 0) onPositionChange(ORDER[(index + 1) % ORDER.length]!);
        }}
      >
        <span className="sheet-handle-bar" />
      </button>
      <div className="sheet-summary">{summary}</div>
      <div className="sheet-body" inert={position === 'collapsed'}>
        {children}
      </div>
    </section>
  );
}
