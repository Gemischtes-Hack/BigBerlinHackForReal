import type { Answer, AnswerFocus, EmergencyInfo, LoadState } from '@wander/offline/companion';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useOnline } from '../../offline/ui/useOffline.ts';
import { MicIcon } from '../../ui/icons.tsx';
import type { VoiceStore } from '../../voice/offline/offline.ts';
import { thinkingChime } from '../../voice/player.ts';
import { CHIPS_BY_STAGE } from '../kesch-chips.ts';
import { CompanionMap } from './CompanionMap.tsx';
import { TOUR_CHOICES, type TourChoice } from './saved-tour.ts';
import { useCompanion } from './useCompanion.ts';
import { OFFLINE_VOICE_NOTE, useVoice, type VoicePhase } from './useVoice.ts';
import './companion.css';

/** Questions the model maps reliably and that show their part of the tour on the map. */
const CHIPS = [
  'How far is it still?',
  'Will we make it before dark?',
  'Is there water ahead?',
  "Where's the nearest hut?",
  'Quickest way down?',
  'Should we turn around?',
  'Any dangerous spots ahead?',
  'Wie weit ist es noch?',
];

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

function voiceStoreLine(store: VoiceStore): string {
  switch (store.state) {
    case 'ready':
      return 'Sprache ohne Netz bereit (whisper tiny.en, Phonon).';
    case 'storing':
      return `Sprache ohne Netz wird gespeichert: ${store.done} von ${store.total} Dateien`;
    case 'missing':
      return 'Sprache ohne Netz noch nicht gespeichert; das geschieht beim nächsten Besuch mit Netz.';
    case 'unknown':
      return '';
  }
}

/** The title and the main line, read aloud; the details stay on screen. */
export function spokenText(answer: Answer): string {
  return [answer.title, ...answer.lines.slice(0, 1)].join('. ').replace(/\.\./g, '.');
}

function micLabel(phase: VoicePhase, thinking: boolean): string {
  if (phase === 'recording') return 'Stop & send';
  if (phase === 'requesting') return 'Microphone …';
  if (phase === 'transcribing') return 'Listening back …';
  if (thinking) return 'Thinking …';
  if (phase === 'speaking') return 'Speaking … tap to ask again';
  return 'Tap to speak';
}

const day = (instant: string, timeZone: string): string =>
  new Date(instant).toLocaleDateString('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' });
const time = (instant: string, timeZone: string): string =>
  new Date(instant).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });

const clock = (min: number): string => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Sunrise to sunset as a bar, with now and the planned arrival on it. */
function DaylightBar({ daylight }: { daylight: NonNullable<AnswerFocus['daylight']> }) {
  const { sunriseMin, sunsetMin, nowMin, arriveMin } = daylight;
  const at = (min: number) => `${Math.min(100, Math.max(0, (min / 1440) * 100))}%`;
  return (
    <div className="companion-daylight" aria-label="Tageslicht">
      <div className="companion-daylight-track">
        {sunriseMin !== null && sunsetMin !== null && (
          <span className="companion-daylight-day" style={{ left: at(sunriseMin), right: `calc(100% - ${at(sunsetMin)})` }} />
        )}
        <span className="companion-daylight-mark" data-kind="now" style={{ left: at(nowMin) }} />
        {arriveMin !== null && <span className="companion-daylight-mark" data-kind="arrive" style={{ left: at(arriveMin) }} />}
      </div>
      <p>
        {sunriseMin !== null && <>☀ {clock(sunriseMin)} </>}
        {sunsetMin !== null && <>· ☾ {clock(sunsetMin)} </>}· now {clock(nowMin)}
        {arriveMin !== null && <> · arrival {clock(arriveMin)}</>}
      </p>
    </div>
  );
}

/** Elevation along the route; walked part shaded, "you are here" as a dot. */
function Profile({ points, hereKm }: { points: NonNullable<AnswerFocus['profile']>; hereKm: number }) {
  const width = 320;
  const height = 54;
  const total = points[points.length - 1]?.km ?? 1;
  const low = Math.min(...points.map((p) => p.elevationM));
  const span = Math.max(1, Math.max(...points.map((p) => p.elevationM)) - low);
  const x = (km: number) => (km / total) * width;
  const y = (m: number) => height - 4 - ((m - low) / span) * (height - 14);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.km).toFixed(1)},${y(p.elevationM).toFixed(1)}`).join(' ');
  const here = points.reduce((best, p) => (Math.abs(p.km - hereKm) < Math.abs(best.km - hereKm) ? p : best), points[0]!);
  return (
    <svg className="companion-profile" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Höhenprofil, du bist bei km ${hereKm.toFixed(1)}`}>
      <path d={`${line} L${width},${height} L0,${height} Z`} className="companion-profile-area" />
      <rect x="0" y="0" width={x(hereKm)} height={height} className="companion-profile-walked" />
      <path d={line} className="companion-profile-line" />
      <circle cx={x(here.km)} cy={y(here.elevationM)} r="4.5" className="companion-profile-here" />
    </svg>
  );
}

function AnswerCard({
  answer,
  ms,
  model,
  timeZone,
  details,
  asked,
  onSpeak,
  speaking,
}: {
  asked?: { text: string; spoken: boolean } | null;
  answer: Answer;
  ms: number;
  model: boolean;
  timeZone?: string;
  details: boolean;
  onSpeak?: () => void;
  speaking?: boolean;
}) {
  const de = answer.lang === 'de';
  const [headline, ...rest] = answer.lines;
  return (
    <article className="panel companion-answer" aria-live="polite">
      {asked && (
        <p className="companion-answer-asked" data-testid="companion-asked">
          {asked.spoken ? 'You said:' : 'You asked:'} “{asked.text}”
        </p>
      )}
      <header className="companion-answer-head">
        <h2>{answer.title}</h2>
        {onSpeak && (
          <button type="button" className="companion-speak" onClick={onSpeak} disabled={speaking}>
            {speaking ? (de ? 'Liest vor …' : 'Reading …') : de ? 'Vorlesen' : 'Read aloud'}
          </button>
        )}
      </header>
      {headline && <p className="companion-headline">{headline}</p>}
      {rest.length > 0 && (
        <ul className="companion-lines">
          {rest.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {answer.gaps.length > 0 && (
        <ul className="companion-gaps">
          {answer.gaps.slice(0, details ? undefined : 2).map((gap) => (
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
        {(details ? answer.sources : answer.sources.slice(0, 1)).map((source) => (
          <p key={source.evidenceId} data-status={source.status}>
            <strong>{source.statusLabel}</strong> · {source.label}
            {source.issuedAt ? ` · ${de ? 'ausgegeben' : 'issued'} ${stamp(source.issuedAt, timeZone, answer.lang)}` : ''}
            {` · ${de ? 'abgerufen' : 'checked'} ${stamp(source.checkedAt, timeZone, answer.lang)}`}
          </p>
        ))}
        <p className="companion-timing">
          {model ? 'on-device model' : 'fixed rules'} · {(ms / 1000).toFixed(2)} s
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
  const companion = useCompanion();
  const [text, setText] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [more, setMore] = useState(false);
  const exchange = companion.exchange;
  const lang = exchange?.answer.lang ?? 'de';
  const tour = companion.active?.state === 'ready' ? companion.active.tour : null;
  const timeZone = tour?.timeZone;
  const offline = !useOnline();
  const [asked, setAsked] = useState<{ text: string; spoken: boolean } | null>(null);
  // A spoken question gets a spoken answer.
  const readAloud = useRef(false);
  const onHeard = useCallback(
    (heard: string) => {
      setText(heard);
      setAsked({ text: heard, spoken: true });
      readAloud.current = true;
      thinkingChime();
      void companion.ask(heard);
    },
    [companion],
  );
  const modelSettled = companion.model.state === 'ready' || companion.model.state === 'error';
  const voice = useVoice(onHeard, { online: !offline, store: modelSettled });
  useEffect(() => {
    if (!exchange) return;
    // an emergency opens the full 112 view at once, spoken or typed
    if (exchange.answer.command === 'notfall') setEmergency(true);
    if (!readAloud.current) return;
    readAloud.current = false;
    void voice.speak(spokenText(exchange.answer), exchange.answer.lang);
  }, [exchange]);
  const recording = voice.phase === 'recording';
  const thinking = companion.busy || voice.phase === 'transcribing';
  // a tapped heads-up shows its stretch until the next answer
  const [shownNote, setShownNote] = useState<string | null>(null);
  useEffect(() => setShownNote(null), [exchange]);
  const note = companion.notes[0] ?? null;
  const noteFocus = note && shownNote === note.text ? note.focus : null;
  const focus =
    noteFocus ?? (exchange && !companion.busy ? (exchange.answer.focus ?? companion.baseFocus) : companion.baseFocus);
  // on the Kesch-Trek the chips the model maps reliably for this stage
  const chips =
    companion.choice === 'kesch' && companion.stages
      ? (CHIPS_BY_STAGE[companion.stages.index + 1] ?? []).map((chip) => chip.label)
      : CHIPS;
  const totalKm = tour ? tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0) / 1000 : 0;
  const hereKm = focus?.here.km ?? 0;

  // a new answer starts at the top, below the map
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (exchange) scroller.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [exchange?.answer]);

  const ask = (sentence: string) => {
    if (sentence.trim()) setAsked({ text: sentence.trim(), spoken: false });
    void companion.ask(sentence);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };

  return (
    <main className="app companion companion-field">
      <header className="panel companion-header">
        <div className="companion-heading">
          <h1>{companion.origin ? companion.origin.title : 'Tour wird gelesen …'}</h1>
          <p>
            <span className="badge">{companion.origin?.kind === 'device' ? 'gespeichert' : 'Beispiel'}</span>{' '}
            <span className="companion-net">{offline ? 'Offline now' : 'Works offline'}</span>
          </p>
          {companion.stages && (
            <>
              <label className="companion-stage">
                <span className="visually-hidden">Etappe</span>
                <select value={companion.stages.index} onChange={(event) => companion.stages?.set(Number(event.target.value))}>
                  {companion.stages.names.map((name, index) => (
                    <option key={name} value={index}>
                      Stage {index + 1} of {companion.stages!.names.length} · {name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="companion-clock">
                Planned {day(companion.stages.departureAt, companion.stages.timeZone)}, start{' '}
                {time(companion.stages.departureAt, companion.stages.timeZone)}
                {companion.stages.demoClock && <> · demo clock {time(companion.stages.now(), companion.stages.timeZone)}</>}
              </p>
            </>
          )}
        </div>
        <button type="button" className="companion-sos" onClick={() => setEmergency(true)} aria-label="Notruf 112">
          SOS
        </button>
      </header>

      {note && (
        <button
          type="button"
          className="companion-headsup"
          data-danger={note.danger}
          aria-pressed={shownNote === note.text}
          onClick={() => setShownNote(shownNote === note.text ? null : note.text)}
        >
          <span aria-hidden="true">⚠</span> {note.text}
          {companion.notes.length > 1 && <span className="companion-headsup-more"> +{companion.notes.length - 1}</span>}
        </button>
      )}

      <section className="companion-mapcard">
        <CompanionMap tour={tour} focus={focus} />
        {(focus?.daylight || focus?.profile) && (
          <div className="companion-mapinfo">
            {focus.daylight && <DaylightBar daylight={focus.daylight} />}
            {focus.profile && focus.profile.length > 1 && <Profile points={focus.profile} hereKm={hereKm} />}
          </div>
        )}
        {focus?.exits.length ? <p className="companion-maplegend">– – estimated, not walked</p> : null}
      </section>

      <div className="companion-scroll" ref={scroller}>
        {asked && !(exchange && !companion.busy) && (
          <p className="panel companion-asked" data-testid="companion-asked">
            <strong>{asked.spoken ? 'You said:' : 'You asked:'}</strong> “{asked.text}”
          </p>
        )}

        {thinking && (
          <p className="panel companion-thinking" role="status" aria-live="polite">
            <span className="companion-pulse" aria-hidden="true" />
            {voice.phase === 'transcribing' ? 'Transcribing your question …' : 'Thinking – the model on this phone reads your question …'}
          </p>
        )}

        {exchange && !companion.busy && (
          <AnswerCard
            answer={exchange.answer}
            ms={exchange.ms}
            model={exchange.understood.source === 'modell'}
            asked={asked}
            details={more}
            {...(timeZone ? { timeZone } : {})}
            {...(voice.canSpeak
              ? {
                  onSpeak: () => {
                    voice.unlockAudio();
                    void voice.speak(spokenText(exchange.answer), exchange.answer.lang);
                  },
                  speaking: voice.phase === 'speaking',
                }
              : {})}
          />
        )}

        <form className="companion-ask" onSubmit={submit}>
          <div className="companion-chips" role="group" aria-label="Beispielfragen">
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                className="companion-chip"
                onClick={() => {
                  setText(chip);
                  ask(chip);
                }}
              >
                {chip}
              </button>
            ))}
          </div>
          <div className="companion-typed">
            <label htmlFor="companion-input" className="visually-hidden">
              Frage
            </label>
            <input
              id="companion-input"
              className="companion-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Or type a question"
              enterKeyHint="send"
              autoComplete="off"
            />
            <button type="submit" className="companion-send" disabled={companion.busy || !text.trim()}>
              {companion.busy ? '…' : 'Fragen'}
            </button>
          </div>
          <button type="button" className="companion-more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>
            {more ? 'Less' : 'More'}
          </button>
        </form>

        {more && (
          <section className="panel companion-model">
            {tour && (
              <div className="companion-demo">
                <label htmlFor="companion-km">
                  Demo position: km {hereKm.toFixed(1)} of {totalKm.toFixed(1)}
                  {companion.manualKm === null ? ' (plan or GPS)' : ''}
                </label>
                <input
                  id="companion-km"
                  type="range"
                  min={0}
                  max={totalKm}
                  step={0.1}
                  value={companion.manualKm ?? hereKm}
                  onChange={(event) => companion.setManualKm(Number(event.target.value))}
                />
                {companion.manualKm !== null && (
                  <button type="button" className="segment" onClick={() => companion.setManualKm(null)}>
                    Back to plan
                  </button>
                )}
              </div>
            )}
            <label className="companion-tour-choice">
              Tour
              <select value={companion.choice} onChange={(event) => companion.setChoice(event.target.value as TourChoice)}>
                {TOUR_CHOICES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <p>{modelLine(companion.model, companion.modelName, companion.modelBytes)}</p>
            {(companion.model.state === 'idle' || companion.model.state === 'error') && (
              <button type="button" className="segment" onClick={companion.loadModel}>
                Sprachmodell laden
              </button>
            )}
            <p data-testid="voice-store">{voiceStoreLine(voice.store)}</p>
          </section>
        )}
      </div>

      <footer className="companion-micbar">
        <button
          type="button"
          className="companion-mic"
          data-phase={voice.phase}
          aria-pressed={recording}
          disabled={voice.phase === 'requesting' || thinking}
          onClick={() => void (recording ? voice.stop() : voice.start())}
        >
          {recording ? <span className="companion-pulse" aria-hidden="true" /> : <MicIcon size={28} />}
          {micLabel(voice.phase, thinking)}
        </button>
        <p className="companion-hint" role="status" aria-live="polite">
          {recording
            ? 'Recording – ask your question, then tap “Stop & send”.'
            : (voice.note ??
              (offline && !voice.local
                ? OFFLINE_VOICE_NOTE
                : voice.local
                  ? 'Ohne Netz: Sprache läuft auf diesem Telefon (Englisch). Tippen geht immer.'
                  : 'Online: Gradium hears and speaks; the model answers on this phone. Typing always works.'))}
        </p>
      </footer>

      {emergency && <EmergencyView info={companion.emergency(lang)} lang={lang} onClose={() => setEmergency(false)} />}
    </main>
  );
}
