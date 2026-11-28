import { createContext, useContext, useEffect, useMemo, useReducer, useRef, type Dispatch, type ReactNode } from 'react';
import { distanceAtTime, momentAt } from '../tour/geometry.ts';
import type { Stage, Tour } from '../tour/model.ts';
import { useReducedMotion } from '../ui/hooks.ts';
import {
  initialSelection,
  reduceSelection,
  selectedMoment,
  stageOf,
  type SelectedMoment,
  type Selection,
  type SelectionAction,
} from './selection.ts';

interface SelectionContextValue {
  tour: Tour;
  stage: Stage;
  stageIndex: number;
  selection: Selection;
  /** Null until a place on the stage is selected. */
  moment: SelectedMoment | null;
  dispatch: Dispatch<SelectionAction>;
}

const SelectionContext = createContext<SelectionContextValue | null>(null);

/** A whole stage plays back in this many seconds, following the route clock. */
const PLAYBACK_SECONDS = 40;

function usePlayback(stage: Stage, selection: Selection, dispatch: Dispatch<SelectionAction>) {
  const reducedMotion = useReducedMotion();
  const distanceRef = useRef(selection.distanceM);
  distanceRef.current = selection.distanceM;

  useEffect(() => {
    if (!selection.playing) return;
    const startMs = Date.parse(stage.departure);
    const endMs = Date.parse(stage.arrival);
    const rate = (endMs - startMs) / (PLAYBACK_SECONDS * 1000);

    // Resume from the route time of the current place.
    let routeMs = Date.parse(momentAt(stage.profile, distanceRef.current ?? 0).time);

    const advance = (elapsedMs: number) => {
      routeMs = Math.min(endMs, routeMs + elapsedMs * rate);
      dispatch({ type: 'tick', distanceM: distanceAtTime(stage.profile, routeMs) });
      if (routeMs >= endMs) dispatch({ type: 'pause' });
    };

    if (reducedMotion) {
      // No continuous movement: one discrete step per second.
      const timer = window.setInterval(() => advance(1000), 1000);
      return () => window.clearInterval(timer);
    }

    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      // A background tab can hand back a very long frame; cap the jump.
      advance(Math.min(now - last, 250));
      last = now;
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [selection.playing, stage, reducedMotion, dispatch]);
}

export function SelectionProvider({ tour, children }: { tour: Tour; children: ReactNode }) {
  const [selection, dispatch] = useReducer(
    (state: Selection, action: SelectionAction) => reduceSelection(tour, state, action),
    tour,
    initialSelection,
  );
  const stage = stageOf(tour, selection);
  usePlayback(stage, selection, dispatch);

  const value = useMemo<SelectionContextValue>(
    () => ({
      tour,
      stage,
      stageIndex: tour.stages.indexOf(stage),
      selection,
      moment: selectedMoment(stage, selection),
      dispatch,
    }),
    [tour, stage, selection],
  );

  return <SelectionContext value={value}>{children}</SelectionContext>;
}

export function useSelection(): SelectionContextValue {
  const value = useContext(SelectionContext);
  if (!value) throw new Error('useSelection needs a SelectionProvider');
  return value;
}
