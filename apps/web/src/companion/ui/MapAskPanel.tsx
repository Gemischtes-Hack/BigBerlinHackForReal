// The ask panel on the map screen: the companion bound to the tour on the map,
// typed questions and suggestions, the answer in the app's panel style, and the
// way to the full Unterwegs view. The answer's part of the tour is drawn on the
// map behind it, clear of the panel; the stage shown there is the one asked about.
import type { Tour } from '@wander/contracts';
import type { Command } from '@wander/offline/companion';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { showMapFocus, type MapFocus } from '../../map/focus.ts';
import { fieldHash } from '../../offline/ui/saved-tours.ts';
import { useSelection } from '../../state/SelectionProvider.tsx';
import { CloseIcon } from '../../ui/icons.tsx';
import { rememberFieldTour } from '../../tour/planned.ts';
import { mapFocus } from './map-focus.ts';
import { useCompanion } from './useCompanion.ts';

/** Typed questions stop here; a longer text is not a question to the companion (QA-22). */
const QUESTION_MAX = 200;

/** Room the panel takes: below it on a phone (it spans the map's width there), beside it otherwise. */
function cover(panel: HTMLElement): MapFocus['cover'] {
  const box = panel.getBoundingClientRect();
  const gap = 8;
  return box.left < window.innerWidth / 3 ? { bottom: window.innerHeight - box.top + gap } : { right: window.innerWidth - box.left + gap };
}

const SUGGESTIONS: { label: string; command: Command }[] = [
  { label: 'Wie weit ist es noch?', command: { befehl: 'rest', was: 'strecke' } },
  { label: 'Gibt es Wasser voraus?', command: { befehl: 'finde', was: 'wasser', richtung: 'voraus' } },
  { label: 'Schnellster Abstieg?', command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
];

export default function MapAskPanel({ tour, onClose }: { tour?: Tour | undefined; onClose(): void }) {
  const companion = useCompanion(tour?.id, tour);
  const [text, setText] = useState('');
  const answer = companion.exchange?.answer;
  const { tour: shown, stageIndex } = useSelection();
  const panel = useRef<HTMLElement>(null);

  // A trek walked by day is asked about the stage the map shows.
  const stages = companion.stages;
  useEffect(() => {
    if (stages && stages.index !== stageIndex && stageIndex < stages.names.length) stages.set(stageIndex);
  }, [stages, stageIndex]);

  // Only an answer about the tour on this map moves it; closing the panel gives the stage back.
  const active = companion.active?.state === 'ready' ? companion.active.tour : null;
  const focus = active?.id === shown.id ? (answer?.focus ?? null) : null;
  useEffect(() => {
    // the last answer stays on the map while the next one is worked out
    if (companion.busy) return;
    const drawn = mapFocus(focus, active);
    showMapFocus(drawn && panel.current ? { ...drawn, cover: cover(panel.current) } : drawn);
  }, [focus, active, companion.busy]);
  useEffect(() => () => showMapFocus(null), []);
  /** On a phone the answer takes the panel once it is there; "Neue Frage" brings back suggestions and input. */
  const [compose, setCompose] = useState(true);
  const [full, setFull] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ask = (sentence: string, command?: Command) => {
    setText(sentence);
    setFull(false);
    void companion.ask(sentence, command).then(() => setCompose(false));
  };
  const newQuestion = () => {
    setCompose(true);
    setText('');
    requestAnimationFrame(() => input.current?.focus());
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };
  return (
    <section ref={panel} className="panel map-ask-panel" aria-label="Begleiter" data-compose={compose || undefined}>
      <header className="map-ask-head">
        <strong>{answer && !compose ? answer.title : 'Begleiter'}</strong>
        <span className="map-ask-actions">
          {!compose && (
            <button type="button" className="companion-chip map-ask-new" onClick={newQuestion}>Neue Frage</button>
          )}
          <button type="button" className="icon-button" aria-label="Schließen" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </span>
      </header>
      {companion.busy && <p role="status">Denkt nach …</p>}
      {answer && !companion.busy && (
        <div className="map-ask-answer" aria-live="polite" data-full={full || undefined}>
          <p className="map-ask-title">{answer.title}</p>
          {answer.lines[0] && <p className="map-ask-headline">{answer.lines[0]}</p>}
          {answer.lines.slice(1, 3).map((line) => (
            <p key={line} className="map-ask-line">{line}</p>
          ))}
          {focus?.exits.length ? <p className="companion-maplegend">Auf der Karte gestrichelt: geschätzt, nicht begangen</p> : null}
          <button type="button" className="map-ask-full" aria-expanded={full} onClick={() => setFull((shown) => !shown)}>
            {full ? 'Kürzer' : 'Ganze Antwort'}
          </button>
        </div>
      )}
      <div className="companion-chips" role="group" aria-label="Beispielfragen">
        {SUGGESTIONS.map((chip) => (
          <button key={chip.label} type="button" className="companion-chip" disabled={companion.busy} onClick={() => ask(chip.label, chip.command)}>
            {chip.label}
          </button>
        ))}
      </div>
      <form className="companion-typed" onSubmit={submit}>
        <label htmlFor="map-ask-input" className="visually-hidden">Frage</label>
        <input ref={input} id="map-ask-input" className="companion-input" value={text} onChange={(event) => setText(event.target.value)}
          placeholder="Frage tippen" enterKeyHint="send" autoComplete="off" maxLength={QUESTION_MAX} />
        <button type="submit" className="companion-send" disabled={companion.busy || !text.trim()}>Fragen</button>
      </form>
      {tour && (
        <a className="map-ask-more" href={fieldHash(tour.id)} onClick={() => rememberFieldTour(tour)}>
          Unterwegs öffnen: Karte mit Antwort, Sprache, Notruf
        </a>
      )}
    </section>
  );
}
