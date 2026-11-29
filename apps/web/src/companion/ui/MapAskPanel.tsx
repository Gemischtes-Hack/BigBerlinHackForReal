// The ask panel on the map screen: the companion bound to the tour on the map,
// typed questions and suggestions, the answer in the app's panel style, and the
// way to the full Unterwegs view.
import type { Tour } from '@wander/contracts';
import type { Command } from '@wander/offline/companion';
import { useState, type FormEvent } from 'react';
import { fieldHash } from '../../offline/ui/saved-tours.ts';
import { CloseIcon } from '../../ui/icons.tsx';
import { rememberFieldTour } from '../../tour/planned.ts';
import { useCompanion } from './useCompanion.ts';

const SUGGESTIONS: { label: string; command: Command }[] = [
  { label: 'Wie weit ist es noch?', command: { befehl: 'rest', was: 'strecke' } },
  { label: 'Gibt es Wasser voraus?', command: { befehl: 'finde', was: 'wasser', richtung: 'voraus' } },
  { label: 'Schnellster Abstieg?', command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
];

export default function MapAskPanel({ tour, onClose }: { tour?: Tour | undefined; onClose(): void }) {
  const companion = useCompanion(tour?.id, tour);
  const [text, setText] = useState('');
  const answer = companion.exchange?.answer;
  const ask = (sentence: string, command?: Command) => {
    setText(sentence);
    void companion.ask(sentence, command);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };
  return (
    <section className="panel map-ask-panel" aria-label="Begleiter">
      <header className="map-ask-head">
        <strong>Begleiter</strong>
        <button type="button" className="icon-button" aria-label="Schließen" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </header>
      {companion.busy && <p role="status">Denkt nach …</p>}
      {answer && !companion.busy && (
        <div className="map-ask-answer" aria-live="polite">
          <p className="map-ask-title">{answer.title}</p>
          {answer.lines[0] && <p className="map-ask-headline">{answer.lines[0]}</p>}
          {answer.lines.slice(1, 3).map((line) => (
            <p key={line}>{line}</p>
          ))}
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
        <input id="map-ask-input" className="companion-input" value={text} onChange={(event) => setText(event.target.value)}
          placeholder="Frage tippen" enterKeyHint="send" autoComplete="off" />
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
