/**
 * Entry point for voice-input: hand a transcript to the planning text box.
 * With `submit: true` the sentence is planned immediately.
 *
 *   import { setPlanningSentence } from './planning/sentence.ts';
 *   setPlanningSentence('Rundweg am Tegernsee mit Hund', { submit: true });
 *
 * The PlanningPanel component also accepts the same values as props
 * (`sentence`, `autoSubmit`).
 */
export const PLANNING_SENTENCE_EVENT = 'wander:planning-sentence';

export interface PlanningSentenceDetail {
  text: string;
  submit: boolean;
}

export function setPlanningSentence(text: string, options: { submit?: boolean } = {}): void {
  window.dispatchEvent(
    new CustomEvent<PlanningSentenceDetail>(PLANNING_SENTENCE_EVENT, { detail: { text, submit: options.submit ?? false } }),
  );
}
