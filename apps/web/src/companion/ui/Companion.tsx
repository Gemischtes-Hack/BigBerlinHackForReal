import { loadLibrary, PACK_PATHS } from '../../offline/index.ts';
import { MapPanel } from '../../offline/ui/MapPanel.tsx';
import { useNow, useOfflineValue } from '../../offline/ui/useOffline.ts';
import { loadCompanionMap } from '../../offline/ui/companion-map.ts';
import type { Answer, EmergencyInfo, LoadState } from '@wander/offline/companion';
import { useState, type FormEvent } from 'react';
import { useCompanion } from './useCompanion.ts';
import './companion.css';

const CHIPS = ['Wie weit ist es noch?', 'Wo ist Wasser?', 'Schaff ich es vor Dunkelheit?', 'How far is it still?'];

function stamp(instant: string, timeZone: string | undefined, lang: 'de' | 'en'): string {
  return new Date(instant).toLocaleString(lang === 'de' ? 'de-DE' : 'en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function modelLine(state: LoadState, name: string, bytes: number): string {
  switch (state.state) {
    case 'idle':
      return `Feste Regeln verstehen die Fragen. Sprachmodell ${name} nicht geladen.`;
    case 'downloading':
      return `Sprachmodell wird gespeichert: ${Math.round(state.fraction * 100)} %${bytes ? ` von ${Math.round(bytes / 1e6)} MB` : ''}`;
    case 'loading':
    case 'preparing':
      return 'Sprachmodell wird geladen …';
    case 'ready':
      return `Sprachmodell bereit (${state.detail ?? name}).`;
    case 'error':
      return state.message;
  }
}

function AnswerCard({ answer, ms, via, timeZone }: { answer: Answer; ms: number; via: string; timeZone?: string }) {
  const de = answer.lang === 'de';
  return (
    <article className="panel companion-answer" aria-live="polite">
      <h2>{answer.title}</h2>
      <ul className="companion-lines">
        {answer.lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {answer.gaps.length > 0 && (
        <ul className="companion-gaps">
          {answer.gaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      )}
      <footer className="evidence-note">
        {answer.savedAt && (
          <p>
            <strong>{de ? 'Gespeicherte Tour' : 'Saved tour'}</strong> · {de ? 'Stand' : 'as of'}{' '}
            {stamp(answer.savedAt, timeZone, answer.lang)}
          </p>
        )}
        {answer.sources.map((source) => (
          <p key={source.evidenceId} data-status={source.status}>
            <strong>{source.statusLabel}</strong> · {source.label}
            {source.issuedAt
              ? ` · ${de ? 'ausgegeben' : 'issued'} ${stamp(source.issuedAt, timeZone, answer.lang)}`
              : ''}
            {` · ${de ? 'abgerufen' : 'checked'} ${stamp(source.checkedAt, timeZone, answer.lang)}`}
          </p>
        ))}
        <p>
          {via} · {Math.round(ms)} ms
        </p>
      </footer>
    </article>
  );
}

function EmergencyView({ info, onClose, lang }: { info: EmergencyInfo; onClose: () => void; lang: 'de' | 'en' }) {
  const de = lang === 'de';
  const [main, ...others] = info.numbers;
  return (
    <section
      className="panel companion-emergency"
      role="dialog"
      aria-modal="true"
      aria-label={de ? 'Notruf' : 'Emergency'}
    >
      {main && (
        <a className="companion-call" href={main.href}>
          {de ? `${main.number} anrufen` : `Call ${main.number}`}
          <span>{main.label}</span>
        </a>
      )}
      <ul className="companion-numbers">
        {others.map((entry) => (
          <li key={entry.number}>
            <a href={entry.href}>
              <strong>{entry.number}</strong> {entry.label}
            </a>
          </li>
        ))}
      </ul>
      <p className="companion-position">
        {info.position ? (
          <>
            <strong>{info.position.coords}</strong>
            <br />
            {info.positionNote}
          </>
        ) : (
          info.positionNote
        )}
      </p>
      <button type="button" className="segment" onClick={onClose}>
        {de ? 'Schließen' : 'Close'}
      </button>
    </section>
  );
}

export function Companion() {
  const library = useOfflineValue(loadLibrary, []);
  const downloaded = (library.value ?? []).filter((row) => row.health.state === 'complete' && row.entry.active);
  const [selection, setSelection] = useState<string>();
  const tourId = downloaded.find(({ entry }) => entry.tourId === selection)?.entry.tourId ??
    downloaded.find(({ entry }) => entry.active?.manifest.assets.some(({ path }) => path === PACK_PATHS.map))?.entry.tourId ??
    downloaded[0]?.entry.tourId;
  const companion = useCompanion(tourId);
  const map = useOfflineValue(() => tourId ? loadCompanionMap(tourId) : Promise.resolve(undefined), [tourId]);
  const now = useNow();
  const location = companion.reading.location;
  const [text, setText] = useState('');
  const [emergency, setEmergency] = useState(false);
  const exchange = companion.exchange;
  const lang = exchange?.answer.lang ?? 'de';
  const timeZone = exchange?.tour.state === 'ready' ? exchange.tour.tour.timeZone : undefined;
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void companion.ask(text);
  };

  return (
    <main className="app companion">
      <header className="panel companion-header">
        <div className="companion-heading">
          <h1>Unterwegs</h1>
          <p>
            {companion.origin ? companion.origin.title : 'Tour wird gelesen …'}{' '}
            <span className="badge">{companion.origin?.kind === 'device' ? 'gespeichert' : 'Beispiel'}</span>
          </p>
          <p>{offline ? 'Ohne Netz' : 'Mit Netz'}</p>
        </div>
        <button type="button" className="companion-sos" onClick={() => setEmergency(true)}>
          Notruf 112
        </button>
      </header>

      <section className="companion-map" aria-label="Offline-Karte">
        {downloaded.length > 1 && <label>Heruntergeladene Tour
          <select value={tourId} onChange={(event) => setSelection(event.currentTarget.value)} disabled={companion.busy}>
            {downloaded.map(({ entry }) => <option value={entry.tourId} key={entry.tourId}>{entry.title}</option>)}
          </select>
        </label>}
        {map.value && map.value.tourId === tourId
          ? <MapPanel key={`${tourId}-${map.value.version}`} {...map.value} marker={undefined} location={location?.position.slice(0, 2) as [number, number] | undefined} />
          : !library.loading && <p>{tourId ? 'Dieser Download enthält keine Offline-Karte.' : 'Lade unter Meine Touren eine Karte für unterwegs herunter.'}</p>}
        <p className="companion-position" role="status">
          {location ? `Standort vor ${Math.max(0, Math.round((now.getTime() - Date.parse(location.measuredAt ?? now.toISOString())) / 60_000))} min gemessen${location.accuracyM === null ? '' : ` · Genauigkeit ±${Math.round(location.accuracyM)} m`}`
            : companion.reading.status === 'denied' ? 'Standortfreigabe fehlt.'
            : companion.reading.status === 'pending' ? 'Standort wird gesucht …' : 'Standort derzeit nicht verfügbar.'}
        </p>
      </section>
      <form className="panel companion-ask" onSubmit={submit}>
        <label htmlFor="companion-input" className="visually-hidden">
          Frage
        </label>
        <input
          id="companion-input"
          className="companion-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Frag etwas, z. B. Wie weit ist es noch?"
          enterKeyHint="send"
          autoComplete="off"
        />
        <p className="companion-hint">Zum Sprechen: Mikrofon auf der iPhone-Tastatur.</p>
        <div className="companion-chips" role="group" aria-label="Beispielfragen">
          {CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              className="companion-chip"
              onClick={() => {
                setText(chip);
                void companion.ask(chip);
              }}
            >
              {chip}
            </button>
          ))}
        </div>
        <button type="submit" className="segment companion-send" data-state="on" disabled={companion.busy}>
          {companion.busy ? '…' : 'Fragen'}
        </button>
      </form>

      {exchange && (
        <AnswerCard
          answer={exchange.answer}
          ms={exchange.ms}
          via={exchange.understood.source === 'modell' ? 'Sprachmodell' : (exchange.understood.note ?? 'Feste Regeln')}
          {...(timeZone ? { timeZone } : {})}
        />
      )}

      <section className="panel companion-model">
        <p>{modelLine(companion.model, companion.modelName, companion.modelBytes)}</p>
        {(companion.model.state === 'idle' || companion.model.state === 'error') && (
          <button type="button" className="segment" onClick={companion.loadModel}>
            Sprachmodell laden
          </button>
        )}
      </section>

      {emergency && <EmergencyView info={companion.emergency(lang)} lang={lang} onClose={() => setEmergency(false)} />}
    </main>
  );
}
