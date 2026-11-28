import { clamp, hazardsAt, momentAt, mostSevere, type Moment } from '../tour/geometry.ts';
import type { Hazard, Stage, Tour } from '../tour/model.ts';

/**
 * The one selection every surface reads: which stage, where along it, and
 * which hazard interval. Route-local time and conditions are derived from the
 * distance through the stage's timed profile, so map, inspector and profile
 * cannot drift apart.
 */
export interface Selection {
  stageId: string;
  /** Distance along the stage, or null before the first interaction. */
  distanceM: number | null;
  hazardId: string | null;
  /** The place along the route shown in the callout; absent when none is. */
  poiId?: string | undefined;
  playing: boolean;
}

export type SelectionAction =
  | { type: 'stage'; stageId: string }
  | { type: 'scrub'; distanceM: number }
  | { type: 'hazard'; hazardId: string }
  | { type: 'poi'; poiId: string }
  | { type: 'tap'; distanceM: number }
  | { type: 'clear' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'tick'; distanceM: number };

export function initialSelection(tour: Tour): Selection {
  const first = tour.stages[0];
  if (!first) throw new Error('A tour needs at least one stage');
  return { stageId: first.id, distanceM: null, hazardId: null, playing: false };
}

export function stageOf(tour: Tour, selection: Selection): Stage {
  const stage = tour.stages.find((s) => s.id === selection.stageId) ?? tour.stages[0];
  if (!stage) throw new Error('A tour needs at least one stage');
  return stage;
}

function moveTo(stage: Stage, state: Selection, distanceM: number): Selection {
  const d = clamp(distanceM, 0, stage.distanceM);
  const selected = stage.hazards.find((h) => h.id === state.hazardId);
  // Leaving the selected interval drops it; the hazards at the new place are
  // derived from the distance and shown on every surface.
  const hazardId = selected && d >= selected.fromM && d <= selected.toM ? selected.id : null;
  return { ...state, distanceM: d, hazardId, poiId: undefined };
}

export function reduceSelection(tour: Tour, state: Selection, action: SelectionAction): Selection {
  const stage = stageOf(tour, state);
  switch (action.type) {
    case 'stage':
      if (action.stageId === state.stageId || !tour.stages.some((s) => s.id === action.stageId)) return state;
      return { stageId: action.stageId, distanceM: null, hazardId: null, playing: false };

    case 'scrub':
      return { ...moveTo(stage, state, action.distanceM), playing: false };

    case 'tick':
      return state.playing ? moveTo(stage, state, action.distanceM) : state;

    case 'hazard': {
      const hazard = stage.hazards.find((h) => h.id === action.hazardId);
      if (!hazard) return state;
      if (state.hazardId === hazard.id) return { ...state, hazardId: null };
      const inside = state.distanceM !== null && state.distanceM >= hazard.fromM && state.distanceM <= hazard.toM;
      return { ...state, hazardId: hazard.id, distanceM: inside ? state.distanceM : hazard.fromM, poiId: undefined, playing: false };
    }

    case 'poi': {
      // A place puts the selection on the route point nearest it; choosing it again closes it.
      const poi = stage.pois.find((p) => p.id === action.poiId);
      if (!poi) return state;
      if (state.poiId === poi.id) return { ...state, poiId: undefined };
      return { ...state, poiId: poi.id, distanceM: clamp(poi.distanceM, 0, stage.distanceM), hazardId: null, playing: false };
    }

    case 'tap': {
      // A tap on the route selects the place and the worst interval there.
      const d = clamp(action.distanceM, 0, stage.distanceM);
      const here = hazardsAt(stage.hazards, d);
      const keep = here.find((h) => h.id === state.hazardId);
      return { ...state, distanceM: d, hazardId: (keep ?? mostSevere(here))?.id ?? null, poiId: undefined, playing: false };
    }

    case 'clear':
      return { ...state, distanceM: null, hazardId: null, poiId: undefined, playing: false };

    case 'play': {
      const atEnd = state.distanceM !== null && state.distanceM >= stage.distanceM;
      return { ...state, playing: true, distanceM: state.distanceM === null || atEnd ? 0 : state.distanceM, hazardId: atEnd ? null : state.hazardId, poiId: undefined };
    }

    case 'pause':
      return state.playing ? { ...state, playing: false } : state;
  }
}

/** Everything the surfaces show about the selected place. */
export interface SelectedMoment extends Moment {
  /** Hazard intervals that contain the selected distance, in list order. */
  hazards: Hazard[];
}

export function selectedMoment(stage: Stage, selection: Selection): SelectedMoment | null {
  if (selection.distanceM === null) return null;
  return { ...momentAt(stage, selection.distanceM), hazards: hazardsAt(stage.hazards, selection.distanceM) };
}
