import { buildAlternative, type Alternative, type PlaceRef, type Targets } from './measure.ts';
import type { Intent } from './intent.ts';

export type RevisionAction = 'shorter' | 'reverse' | 'meal';

export interface Plan {
  revision: number;
  intent: Intent;
  alternatives: Alternative[];
  /** Present when this plan came from a revision. */
  summary?: string;
}

/** A before/after line for the first alternative. */
export function summarize(before: Plan, after: Plan, action: RevisionAction): string {
  const a = before.alternatives[0]?.measures;
  const b = after.alternatives[0]?.measures;
  const label = { shorter: 'Kürzer', reverse: 'Richtung umgekehrt', meal: 'Einkehr ergänzt' }[action];
  if (!a || !b) return `${label}: keine Vergleichsroute`;
  return `${label}: ${a.distanceKm} km / ${a.ascentM} hm → ${b.distanceKm} km / ${b.ascentM} hm`;
}

/**
 * Plan history with undo. A failed or cancelled revision never replaces the
 * current plan; callers simply do not push.
 */
export class History {
  #stack: Plan[] = [];
  get current(): Plan | undefined {
    return this.#stack[this.#stack.length - 1];
  }
  get canUndo(): boolean {
    return this.#stack.length > 1;
  }
  push(plan: Plan): void {
    this.#stack.push(plan);
  }
  undo(): Plan | undefined {
    if (this.canUndo) this.#stack.pop();
    return this.current;
  }
  reset(plan: Plan): void {
    this.#stack = [plan];
  }
}

export function reverseAlternative(alt: Alternative, places: readonly PlaceRef[], targets: Targets): Alternative {
  return buildAlternative(alt.id, alt.label, [...alt.coordinates].reverse(), places, targets);
}
