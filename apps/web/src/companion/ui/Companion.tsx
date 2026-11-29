import { toGeoJson, type Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Answer, AnswerFocus, Command, EmergencyInfo, LoadState } from '@wander/offline/companion';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { applyVerdict, fetchStart } from '../../forecast/overlay.ts';
import { loadLibrary } from '../../offline/index.ts';
import { loadCompanionMap } from '../../offline/ui/companion-map.ts';
import { MapPanel } from '../../offline/ui/LazyMapPanel.tsx';
import { fieldHash, mergeSavedTours, useSavedAccountTours } from '../../offline/ui/saved-tours.ts';
import { useNow, useOfflineValue, useOnline } from '../../offline/ui/useOffline.ts';
import { isAccountRoute, openAccountTour } from '../../planning/client.ts';
import { fieldTour, plannedTour, rememberFieldTour, rememberActiveTour } from '../../tour/planned.ts';
import { KeyboardIcon, MicIcon } from '../../ui/icons.tsx';
import { COMPACT_QUERY, useMediaQuery } from '../../ui/hooks.ts';
import { Sheet, type SheetPosition } from '../../panels/Sheet.tsx';
import type { VoiceStore } from '../../voice/offline/offline.ts';
import { thinkingChime } from '../../voice/player.ts';
import { CHIPS_BY_STAGE } from '../kesch-chips.ts';
import { mapFocus } from './map-focus.ts';
import { DownloadAction, useAccountCopyRefresh } from '../../offline/SaveOffline.tsx';
import { defaultFieldTour, KESCH_DOCUMENT_ID, KESCH_LABEL, KESCH_TOUR_ID, keschWithForecast } from './saved-tour.ts';
import { useCompanion } from './useCompanion.ts';
import { DemoPositionChip } from './DemoPositionChip.tsx';
import { OFFLINE_VOICE_NOTE, useVoice, type VoicePhase } from './useVoice.ts';
import { CheckIn } from '../../share/CheckIn.tsx';
import { TryBanner } from '../../handoff/TryBanner.tsx';
import { OnlineAssist } from './OnlineAssist.tsx';
import './companion.css';

/** Suggested questions with the command they stand for; they show their part of the tour on the map. */
const CHIPS: { label: string; command: Command }[] = [
  { label: 'How far is it still?', command: { befehl: 'rest', was: 'strecke' } },
  { label: 'Will we make it before dark?', command: { befehl: 'tageslicht', frage: 'ankunft' } },
  { label: 'Is there water ahead?', command: { befehl: 'finde', was: 'wasser', richtung: 'voraus' } },
  { label: 'Where is the nearest hut?', command: { befehl: 'finde', was: 'huette', richtung: 'egal' } },
  { label: 'Quickest way down?', command: { befehl: 'abstieg', grund: null, art: 'kurz' } },
  { label: 'Any dangerous spots ahead?', command: { befehl: 'stellen' } },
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
      return `Fixed rules understand the questions. Language model ${name} not loaded.`;
    case 'downloading':
      return `Saving language model: ${Math.round(state.fraction * 100)} %${bytes ? ` of ${Math.round(bytes / 1e6)} MB` : ''}`;
    case 'loading':
    case 'preparing':
      return 'Loading language model …';
    case 'ready':
      return `Language model ready (${state.detail ?? name}).`;
    case 'error':
      return state.message;
  }
}

/**
 * Before the one big download: what it is for, how big, and a button; during it
 * the progress; after a failure the reason and a retry. Hidden once the model is
 * ready or while a stored one loads.
 */
const CACHED_KEY = 'wander.companionModelStored';

/** What the last check said about the stored model; a first visit has none stored. */
function lastKnownCached(): boolean {
  try {
    return window.localStorage.getItem(CACHED_KEY) === '1';
  } catch {
    return false;
  }
}

function ModelNotice({ companion, online }: { companion: ReturnType<typeof useCompanion>; online: boolean }) {
  const { model, modelBytes } = companion;
  // until the device is checked, the last answer stands in, so the notice does not push the questions down later
  const modelCached = companion.modelCached ?? lastKnownCached();
  useEffect(() => {
    if (companion.modelCached === null) return;
    try {
      window.localStorage.setItem(CACHED_KEY, companion.modelCached ? '1' : '0');
    } catch {
      /* storage can be blocked; the notice then waits for the check */
    }
  }, [companion.modelCached]);
  const mb = Math.round(modelBytes / 1e6);
  // one line in the sheet: what it is, how big, and the one action
  if (model.state === 'downloading') {
    return (
      <div className="companion-row companion-model-notice" role="status">
        <span>Saving the language model: {Math.round(model.fraction * mb)} of {mb} MB</span>
        <progress max={1} value={model.fraction} aria-label="Language model download" />
      </div>
    );
  }
  if (model.state === 'error') {
    return (
      <div className="companion-row companion-model-notice" data-tone="caution" role="alert">
        <span title={model.message}>Language model not loaded ({model.message.replace(/\.$/, '')}); fixed rules answer.</span>
        {online && <button type="button" className="button" onClick={companion.loadModel}>Retry</button>}
      </div>
    );
  }
  if (model.state !== 'idle' || modelCached !== false) return null;
  return (
    <div className="companion-row companion-model-notice">
      <span>
        For answers offline: language model, <strong>{mb} MB</strong>{online ? ', best on Wi-Fi' : ', needs a connection'}
      </span>
      {online && <button type="button" className="button" onClick={companion.loadModel}>Save</button>}
    </div>
  );
}

function voiceStoreLine(store: VoiceStore): string {
  switch (store.state) {
    case 'ready':
      return 'Offline voice ready (whisper tiny.en, Phonon).';
    case 'storing':
      return `Saving offline voice: ${store.done} of ${store.total} files`;
    case 'missing':
      return 'Offline voice not saved yet; this happens on your next visit with a connection.';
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
  if (phase === 'transcribing') return 'Recognising …';
  if (thinking) return 'Thinking …';
  if (phase === 'speaking') return 'Speaking … tap for a new question';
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
    <div className="companion-daylight" aria-label="Daylight">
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
    <svg className="companion-profile" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Elevation profile, you are at km ${hereKm.toFixed(1)}`}>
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
  provisional = false,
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
  /** A rules answer while the model is still loading. */
  provisional?: boolean;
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
          {de ? (asked.spoken ? 'Du hast gesagt:' : 'Du hast gefragt:') : asked.spoken ? 'You said:' : 'You asked:'} “{asked.text}”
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
            <strong>{de ? 'Saved tour' : 'Saved tour'}</strong> · {de ? 'Stand' : 'as of'}{' '}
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
          {model && <span className="badge companion-on-device" data-testid="on-device">On device</span>}{' '}
          {model ? 'Language model on device' : provisional ? 'fixed rules, provisional: the language model is still loading' : 'fixed rules'} · {(ms / 1000).toFixed(2)} s
        </p>
      </footer>
    </article>
  );
}

function EmergencyView({ info, onClose, lang }: { info: EmergencyInfo; onClose: () => void; lang: 'de' | 'en' }) {
  const de = lang === 'de';
  const [main, ...others] = info.numbers;
  // a modal dialog as in the app: focus stays inside, Escape closes, the page behind is inert (QA-23)
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    // no close() on cleanup: it fires onClose (and React's double effect in dev would shut it at once); leaving the DOM ends the modal
    if (element && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="panel companion-emergency"
      role="dialog"
      aria-modal="true"
      aria-label={de ? 'Notruf' : 'Emergency'}
      onClose={onClose}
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
    </dialog>
  );
}

export function Companion({ tourId }: { tourId?: string | undefined }) {
  // the map library loads while the route is read, not after it (the map shows sooner)
  useEffect(() => void import('../../offline/ui/MapPanel.tsx').catch(() => undefined), []);
  // a local demo opens on its default tour instead of the empty picker
  useEffect(() => {
    // the Kesch-Trek's saved copy opens as the Kesch-Trek, with its extras from the bundled file
    const fallback = tourId === KESCH_DOCUMENT_ID ? KESCH_TOUR_ID : tourId ? undefined : defaultFieldTour();
    if (fallback) window.location.replace(fieldHash(fallback));
  }, [tourId]);
  useEffect(() => { if (tourId && tourId !== KESCH_DOCUMENT_ID) rememberActiveTour(tourId); }, [tourId]);
  // the share sheet and the tab use the current tour's name
  useEffect(() => {
    document.title = tourId === KESCH_TOUR_ID ? 'Wander · Kesch-Trek' : 'Wander';
    return () => { document.title = 'Wander'; };
  }, [tourId]);
  const bundled = tourId === KESCH_TOUR_ID;
  const online = useOnline();
  const library = useOfflineValue(loadLibrary, []);
  const saved = useSavedAccountTours(online);
  const downloaded = (library.value ?? []).filter((row) => row.health.state === 'complete' && row.entry.active);
  const available = mergeSavedTours(saved.tours, downloaded).filter(({ id }) => id !== KESCH_DOCUMENT_ID);
  // the Kesch-Trek's own saved copy carries its map tiles for offline use
  const mapId = bundled ? KESCH_DOCUMENT_ID : tourId;
  const mapSaved = downloaded.some((row) => row.entry.tourId === mapId);
  const map = useOfflineValue(() => mapId ? loadCompanionMap(mapId) : Promise.resolve(undefined), [mapId, mapSaved]);
  const localMap = map.value?.tourId === mapId ? map.value : undefined;
  const useDeviceMap = Boolean(localMap && (bundled ? localMap.descriptor : localMap.descriptor || !online || !tourId || !isAccountRoute(tourId)));
  const [live, setLive] = useState<Tour>();
  const [loadFailed, setLoadFailed] = useState(false);
  const activeLive = live?.id === tourId ? live : undefined;
  const currentOverlay = useMemo(() => activeLive ? toGeoJson(activeLive) : undefined, [activeLive]);
  useEffect(() => {
    setLoadFailed(false);
    if (!tourId || bundled || map.loading || useDeviceMap) return;
    // a catalogue example opens from the app's own copy, no download needed first
    const example = tourId === exampleTour.id ? exampleTour : undefined;
    const cached = fieldTour(tourId) ?? plannedTour(tourId) ?? example;
    if (cached) setLive(cached);
    const controller = new AbortController();
    // online, the example fetches its forecast along the route once and keeps it for this session
    if (example && cached === example && online) {
      void fetchStart(0, controller.signal, example).then((forecast) => {
        if (controller.signal.aborted) return;
        const refreshed = applyVerdict(example, forecast.verdict);
        rememberFieldTour(refreshed);
        setLive(refreshed);
      }).catch(() => undefined);
      return () => controller.abort();
    }
    // not on the device, not in this browser and no account tour to fetch: say so instead of waiting
    if (!online || !isAccountRoute(tourId)) {
      if (!cached) setLoadFailed(true);
      return;
    }
    setLoadFailed(false);
    void openAccountTour(tourId, controller.signal).then(async ({ tour }) => {
      if (controller.signal.aborted) return;
      // Keep the inspected conditions available while checking for a refresh.
      if (!cached) setLive(tour);
      const enriched = await fetch('/api/planning/enrich', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tour }), signal: controller.signal,
      }).then((response) => response.ok ? response.json() as Promise<{ tour: Tour }> : undefined).catch(() => undefined);
      if (controller.signal.aborted) return;
      const route = enriched?.tour ?? tour;
      const forecast = await fetchStart(0, controller.signal, route).catch(() => undefined);
      if (controller.signal.aborted) return;
      const refreshed = forecast ? applyVerdict(route, forecast.verdict) : enriched?.tour;
      if (refreshed) {
        rememberFieldTour(refreshed);
        setLive(refreshed);
      }
    }).catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [tourId, bundled, map.loading, useDeviceMap, online]);
  useAccountCopyRefresh(bundled ? undefined : tourId, online);
  // the Kesch-Trek reads its forecast from its saved copy, so a new download reloads it
  const companion = useCompanion(tourId, useDeviceMap ? undefined : activeLive, bundled ? `${mapSaved}` : undefined);
  const now = useNow();
  const location = companion.reading.location;
  const [text, setText] = useState('');
  const [emergency, setEmergency] = useState(false);
  // the SOS view shows the position, so opening it is the moment to ask for the GPS
  const { requestGps } = companion;
  useEffect(() => { if (emergency) requestGps(); }, [emergency, requestGps]);
  const sosButton = useRef<HTMLButtonElement>(null);
  const [more, setMore] = useState(false);
  const exchange = companion.exchange;
  const lang = exchange?.answer.lang ?? 'en';
  const tour = companion.active?.state === 'ready' ? companion.active.tour : null;
  const timeZone = tour?.timeZone;
  const offline = !online;
  const offlineReady = Boolean(companion.modelCached && (bundled || localMap));
  const missing = Boolean(tourId && !bundled && loadFailed && !activeLive && !useDeviceMap);
  const questionsReady = Boolean(tourId && !missing && companion.origin && companion.origin.kind !== 'example');
  const [asked, setAsked] = useState<{ text: string; spoken: boolean } | null>(null);
  // A spoken question gets a spoken answer.
  const readAloud = useRef(false);
  const onHeard = useCallback(
    (heard: string) => {
      setText('');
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
  // without a tour there is nothing to warn about
  const note = tourId ? companion.notes[0] ?? null : null;
  const noteFocus = note && shownNote === note.text ? note.focus : null;
  const focus =
    noteFocus ?? (exchange && !companion.busy ? (exchange.answer.focus ?? companion.baseFocus) : companion.baseFocus);
  // on the Kesch-Trek the chips the model maps reliably for this stage
  const chips =
    bundled && companion.stages
      ? (CHIPS_BY_STAGE[companion.stages.index + 1] ?? []).map((chip) => ({ label: chip.label, command: chip.command }))
      : CHIPS;
  // On a phone the map credits start folded (the ⓘ opens them), so they do not cover the route.
  const mapcard = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = mapcard.current;
    if (!card) return;
    const folded = new WeakSet<Element>();
    const fold = () => {
      for (const credits of card.querySelectorAll('.maplibregl-ctrl-attrib.maplibregl-compact-show')) {
        if (folded.has(credits)) continue;
        folded.add(credits);
        credits.classList.remove('maplibregl-compact-show');
        credits.removeAttribute('open');
      }
    };
    const observer = new MutationObserver(fold);
    observer.observe(card, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    fold();
    return () => observer.disconnect();
  }, []);
  // On a phone the map lies under everything: a header pill on top and a sheet below (a column beside it when the
  // phone is held sideways or the screen is large). The answer's frame stays clear of what covers the map.
  const compact = useMediaQuery(COMPACT_QUERY);
  const landscape = useMediaQuery('(orientation: landscape)');
  const shape: 'sheet' | 'side' = compact && !landscape ? 'sheet' : 'side';
  // the badges and the planned start stand in the header on a large screen, further down the sheet on a phone
  const headerFacts = !compact;
  // held sideways the column is short: the questions go below the answer, so the answer shows first
  const sideways = shape === 'side' && compact;
  const quickChips = sideways ? 0 : 3;
  const [sheetPosition, setSheetPosition] = useState<SheetPosition>('collapsed');
  const [sheetHeight, setSheetHeight] = useState(0);
  const onSheetHeight = useCallback((height: number) => setSheetHeight(height), []);
  const keyboard = useKeyboardInset();
  const page = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const mapinfo = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ header: 0, headsup: 0, side: 0, collapsed: 156, info: 0 });
  useLayoutEffect(() => {
    const main = page.current;
    const column = top.current;
    if (!main || !column) return;
    const measure = () => {
      const box = main.getBoundingClientRect();
      const header = column.querySelector('.companion-header')?.getBoundingClientRect();
      const headsup = column.querySelector('.companion-headsup')?.getBoundingClientRect();
      const handle = main.querySelector('.sheet-handle') as HTMLElement | null;
      const summary = main.querySelector('.sheet-summary') as HTMLElement | null;
      const sheet = main.querySelector('.sheet') as HTMLElement | null;
      const side = column.getBoundingClientRect();
      const info = mapinfo.current?.getBoundingClientRect();
      const next = {
        header: header ? Math.round(header.bottom - box.top) : 0,
        headsup: headsup && headsup.height ? Math.round(headsup.bottom - box.top) : 0,
        side: shape === 'side' ? Math.round(compact ? box.right - side.left : side.right - box.left) : 0,
        collapsed: handle && summary && sheet
          ? Math.ceil(handle.offsetHeight + summary.offsetHeight + parseFloat(getComputedStyle(sheet).paddingBottom || '0'))
          : 156,
        info: info ? Math.round(info.height) : 0,
      };
      setFrame((last) => (Object.entries(next).every(([key, value]) => last[key as keyof typeof last] === value) ? last : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    observer.observe(column);
    const summary = main.querySelector('.sheet-summary');
    if (summary) observer.observe(summary);
    if (mapinfo.current) observer.observe(mapinfo.current);
    return () => observer.disconnect();
  }, [shape, compact, focus, note?.text]);
  // the sheet's three positions: the mic and three questions; the answer with the input; everything up to the header
  const sheetHeights = useCallback(
    (available: number): Record<SheetPosition, number> => {
      const collapsed = frame.collapsed;
      const detail = Math.max(collapsed + 120, available - Math.max(frame.header, frame.headsup) - 8 - keyboard);
      const metrics = Math.max(collapsed + 96, Math.min(Math.round(available * 0.5), detail - 80));
      return { collapsed, metrics: Math.min(metrics, detail), detail };
    },
    [frame.collapsed, frame.header, frame.headsup, keyboard],
  );
  // the keyboard opens the sheet fully, so the question being typed stays above it
  useEffect(() => {
    if (keyboard > 0 && shape === 'sheet') setSheetPosition('detail');
  }, [keyboard, shape]);
  const sheetCover = shape === 'sheet' ? sheetHeight + keyboard : 0;
  const cover = useMemo(() => {
    const info = frame.info ? frame.info + 16 : 0;
    if (shape === 'sheet') return { top: Math.max(frame.header, frame.headsup) + 8, bottom: sheetCover + info + 8 };
    return compact ? { right: frame.side + 8, bottom: info + 8 } : { left: frame.side + 8, bottom: info + 8 };
  }, [shape, compact, frame, sheetCover]);
  const shownFocus = useMemo(() => {
    const drawn = mapFocus(focus, tour);
    return drawn ? { ...drawn, cover } : drawn;
  }, [focus, tour, cover]);
  const bundledOverlay = useMemo(() => (bundled && tour ? toGeoJson(tour) : undefined), [bundled, tour]);
  // the map shows the device only where the answers follow it, never next to the demo position
  const position = companion.field.location?.position.slice(0, 2) as [number, number] | undefined;
  // the map draws the whole trek (walked stage highlighted) with the peaks stored for it
  const trek = { whole: companion.whole, activeStageId: companion.stages ? tour?.stages[0]?.id : undefined, landmarks: companion.active?.state === 'ready' ? companion.active.extras.landmarks : undefined };
  const totalKm = tour ? tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0) / 1000 : 0;
  const hereKm = focus?.here.km ?? 0;

  // a new answer starts at the top of the sheet, which opens halfway so the map above shows its part of the tour
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!exchange) return;
    const body = scroller.current?.closest('.sheet-body, .companion-side-body');
    body?.scrollTo({ top: 0, behavior: 'smooth' });
    setSheetPosition((current) => (current === 'collapsed' ? 'metrics' : current));
  }, [exchange?.answer]);

  const ask = (sentence: string, chosenCommand?: Command) => {
    if (sentence.trim()) setAsked({ text: sentence.trim(), spoken: false });
    if (sheetPosition === 'collapsed') setSheetPosition('metrics');
    void companion.ask(sentence, chosenCommand);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    ask(text);
    // the field is empty for the next question; what was asked stands above the answer
    setText('');
  };
  const chipButton = (chip: { label: string; command: Command }) => (
    <button
      key={chip.label}
      type="button"
      className="companion-chip"
      disabled={!questionsReady}
      onClick={() => ask(chip.label, chip.command)}
    >
      {chip.label}
    </button>
  );
  const voiceLine = recording
    ? 'Recording – ask your question, then “Stop & send”.'
    : (voice.note ?? null);
  const standingHint =
    offline && !voice.local
      ? OFFLINE_VOICE_NOTE
      : voice.local
        ? 'Offline: voice runs on this phone (English). Typing always works.'
        : 'Speak your question — works offline too.';

  const status = (
    <p className="companion-status">
      {localMap?.descriptor && <><span className="badge">Downloaded</span>{' '}</>}
      {online && !useDeviceMap && companion.origin?.kind === 'online' && <><span className="badge">Live</span>{' '}</>}
      {companion.origin?.kind === 'bundled' && <><span className="badge">Example</span>{' '}</>}
      {/* "offline" only when the tour and the model are on this device (QA-26) */}
      <span className="companion-net">
        {offline ? 'Offline' : offlineReady ? 'Works offline' : 'Save for use offline'}
      </span>
    </p>
  );
  const clockLine = companion.stages && (
    <p className="companion-clock">
      Planned {day(companion.stages.departureAt, companion.stages.timeZone)}, start{' '}
      {time(companion.stages.departureAt, companion.stages.timeZone)}
      {companion.stages.demoClock && <> · Demo clock {time(companion.stages.now(), companion.stages.timeZone)}</>}
    </p>
  );
  const positionLine = (
    <p className="companion-position" role="status">
      {location ? `Location measured ${Math.max(0, Math.round((now.getTime() - Date.parse(location.measuredAt ?? now.toISOString())) / 60_000))} min ago${location.accuracyM === null ? '' : ` · accuracy ±${Math.round(location.accuracyM)} m`}`
        : companion.reading.status === 'denied' ? 'No location permission.'
        : companion.reading.status === 'pending' ? 'Finding location …' : 'Location not available right now.'}
    </p>
  );

  // always in view: the mic and the first three questions
  const summary = (
    <div className="companion-quick">
      <div className="companion-quick-row">
        <button
          type="button"
          className="companion-mic"
          data-phase={voice.phase}
          aria-pressed={recording}
          disabled={!questionsReady || voice.phase === 'requesting' || thinking}
          onClick={() => {
            if (recording && sheetPosition === 'collapsed') setSheetPosition('metrics');
            void (recording ? voice.stop() : voice.start());
          }}
        >
          {recording ? <span className="companion-pulse" aria-hidden="true" /> : <MicIcon size={24} />}
          {micLabel(voice.phase, thinking)}
        </button>
        {/* typing instead: opens the sheet with the question field ready */}
        <button
          type="button"
          className="companion-type"
          aria-label="Type a question"
          disabled={!questionsReady}
          onClick={() => {
            // committed at once, so the field is focusable within the tap and iOS opens the keyboard
            if (shape === 'sheet') flushSync(() => setSheetPosition('detail'));
            document.getElementById('companion-input')?.focus();
          }}
        >
          <KeyboardIcon size={24} />
        </button>
      </div>
      {voiceLine && (
        <p className="companion-hint" role="status" aria-live="polite" data-note="">
          {voiceLine}
        </p>
      )}
      {quickChips > 0 && (
        <div className="companion-chips" role="group" aria-label="Example questions">
          {/* the row keeps its height while the Kesch-Trek's stage is read; its questions then come in place */}
          {!(bundled && !companion.stages) && chips.slice(0, quickChips).map(chipButton)}
        </div>
      )}
    </div>
  );

  // halfway: what was asked and the answer, the input at the bottom; fully open: details, sources and the stages
  const body = (
    <div className="companion-sheet" ref={scroller}>
      {asked && !(exchange && !companion.busy) && (
        <p className="companion-asked" data-testid="companion-asked">
          <strong>{asked.spoken ? 'You said:' : 'You asked:'}</strong> “{asked.text}”
        </p>
      )}

      {thinking && (
        <p className="companion-thinking" role="status" aria-live="polite">
          <span className="companion-pulse" aria-hidden="true" />
          {voice.phase === 'transcribing' ? 'Recognising question …' : 'The model on this phone is reading the question …'}
        </p>
      )}

      {exchange && !companion.busy && (
        <AnswerCard
          answer={exchange.answer}
          ms={exchange.ms}
          model={exchange.understood.source === 'modell'}
          provisional={['downloading', 'loading', 'preparing'].includes(companion.model.state)}
          asked={asked}
          details={more || shape === 'side' || sheetPosition === 'detail'}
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
      {exchange && !companion.busy && <OnlineAssist exchange={exchange} online={online} tour={tour} tourId={tourId} onEmergency={() => setEmergency(true)} />}

      <form className="companion-ask" onSubmit={submit}>
        <div className="companion-typed">
          <label htmlFor="companion-input" className="visually-hidden">
            Question
          </label>
          <input
            id="companion-input"
            className="companion-input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onFocus={() => { if (shape === 'sheet') setSheetPosition('detail'); }}
            placeholder="Or type a question"
            disabled={!questionsReady}
            enterKeyHint="send"
            autoComplete="off"
          />
          <button type="submit" className="companion-send" disabled={!questionsReady || companion.busy || !text.trim()}>
            {companion.busy ? '…' : 'Ask'}
          </button>
        </div>
      </form>

      <CheckIn tourId={tourId} online={online} />
      <TryBanner onStart={companion.loadModel} />
      <ModelNotice companion={companion} online={online} />
      {/* the line stands from the first frame, so the rows below do not jump when the route has loaded */}
      {bundled && (
        <div className="companion-save companion-row">
          <span>
            {mapSaved ? 'Kesch-Trek with map on this device' : 'Save Kesch-Trek with map offline'}
            {mapSaved && (companion.modelCached ? ' · Companion ready offline' : ' · Companion not offline yet')}
          </span>
          {/* a real button as soon as the tour is read; it waits for the device check itself */}
          {companion.whole
            ? <DownloadAction tourId={KESCH_DOCUMENT_ID} snapshot={{ tour: companion.whole }} prepare={online ? async ({ tour }) => ({ tour: await keschWithForecast(tour) }) : undefined} />
            : <span className="companion-save-slot" aria-hidden="true" />}
        </div>
      )}

      <div className="companion-facts">
        {!headerFacts && status}
        {!headerFacts && clockLine}
        {positionLine}
        <DemoPositionChip field={companion.field} />
        <p className="companion-hint">{standingHint}</p>
      </div>

      <button type="button" className="companion-more-toggle" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Less' : 'More'}
      </button>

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
          <p>
            {companion.model.state === 'ready' && <span className="badge companion-on-device">On device</span>}{' '}
            {modelLine(companion.model, companion.modelName, companion.modelBytes)}
          </p>
          {(companion.model.state === 'idle' || companion.model.state === 'error') && (
            <button type="button" className="segment" onClick={companion.loadModel}>
              Load language model
            </button>
          )}
          <p data-testid="voice-store">{voiceStoreLine(voice.store)}</p>
        </section>
      )}
      {/* last in the sheet: on the Kesch-Trek they come once the stage is known, and move nothing above */}
      {chips.length > quickChips && !(bundled && !companion.stages) && (
        <div className="companion-chips companion-chips-more" role="group" aria-label="More example questions">
          {chips.slice(quickChips).map(chipButton)}
        </div>
      )}

      {companion.stages && (
        <section className="companion-stages" aria-label="Stages">
          <h2>Stages</h2>
          <ol>
            {companion.stages.names.map((name, index) => (
              <li key={name}>
                <button
                  type="button"
                  aria-current={index === companion.stages!.index ? 'step' : undefined}
                  onClick={() => companion.stages?.set(index)}
                >
                  <span>Stage {index + 1}</span> {name}
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );

  const vars = {
    '--cmp-top': `${shape === 'sheet' ? frame.header : 0}px`,
    '--cmp-bottom': `${sheetCover}px`,
    '--cmp-kb': `${shape === 'sheet' ? keyboard : 0}px`,
    '--cmp-left': `${shape === 'side' && !compact ? frame.side : 0}px`,
    '--cmp-right': `${shape === 'side' && compact ? frame.side : 0}px`,
  } as CSSProperties;

  return (
    <main
      ref={page}
      className="app companion companion-field"
      data-shape={shape}
      data-side={shape === 'side' ? (compact ? 'right' : 'left') : undefined}
      data-sheet={shape === 'sheet' ? sheetPosition : undefined}
      style={vars}
    >
      <section className="companion-map" aria-label="Tour map">
        <div className="companion-mapcard" ref={mapcard}>
          {useDeviceMap && localMap
            ? <MapPanel key={`${tourId}-${localMap.version}`} {...localMap} online={online} marker={undefined} location={position} focus={shownFocus} directGestures {...trek} />
            : activeLive && currentOverlay
              ? <MapPanel key={`${tourId}-${online}`} tourId={activeLive.id} tour={activeLive} overlay={currentOverlay} online={online} attribution={[]} marker={undefined} location={position} focus={shownFocus} directGestures {...trek} />
              : bundled && tour && bundledOverlay
                ? <MapPanel key={`${tourId}-${tour.id}-${companion.stages?.index ?? 0}`} tourId={tour.id} tour={tour} overlay={bundledOverlay} online={online} attribution={[]} marker={undefined} location={position} focus={shownFocus} directGestures {...trek} />
                : !tourId ? (
                  <div className="companion-map-off companion-map-start" data-testid="companion-start">
                    <p>Choose a tour to start.</p>
                    <a className="button button--primary" href={fieldHash(KESCH_TOUR_ID)}>Open the Kesch-Trek demo</a>
                    <a className="button" href="#/">My tours</a>
                  </div>
                )
                : !library.loading && <p className="companion-map-off">{bundled ? 'Opening route …'
                  : missing ? 'Tour not found. Choose a saved tour above.'
                  : loadFailed || !online ? 'This tour is not available here right now. Download it in My tours before you start.'
                  : 'Opening route …'}</p>}
          {(focus?.daylight || focus?.profile) && (
            <div className="companion-mapinfo" ref={mapinfo}>
              {focus.daylight && <DaylightBar daylight={focus.daylight} />}
              {focus.profile && focus.profile.length > 1 && <Profile points={focus.profile} hereKm={hereKm} />}
            </div>
          )}
          {focus?.exits.length ? <p className="companion-maplegend">– – estimated, not walked</p> : null}
        </div>
      </section>

      <div className="companion-top" ref={top}>
        <header className="panel companion-header">
          <div className="companion-heading">
            <h1 className="visually-hidden">{missing ? 'Tour not found' : tourId ? (companion.origin?.title ?? 'Reading tour …') : 'Choose a tour'}</h1>
            <label className="companion-tour-picker">
              <span className="visually-hidden">Saved tour</span>
              {/* the name on up to two lines; the picker lies over it */}
              <span className="companion-tour-name" aria-hidden="true">
                {!tourId ? 'Choose a tour' : bundled ? KESCH_LABEL : missing ? 'Tour not found' : companion.origin?.title ?? 'Active tour'}
              </span>
              <select value={tourId ?? ''} onChange={(event) => {
                window.location.hash = event.currentTarget.value ? fieldHash(event.currentTarget.value) : '#/unterwegs';
              }} disabled={companion.busy}>
                <option value="">Choose a tour</option>
                {tourId && !bundled && !available.some(({ id }) => id === tourId) && <option value={tourId}>{missing ? 'Tour not found' : companion.origin?.title ?? 'Active tour'}</option>}
                {available.map(({ id, title, pack }) => <option value={id} key={id} disabled={!online && !pack && id !== tourId}>{title}{pack?.entry.active?.manifest.assets.some(({ path }) => path === 'map.json') ? ' · Downloaded' : ''}</option>)}
                <option value={KESCH_TOUR_ID}>{KESCH_LABEL}</option>
              </select>
            </label>
            {headerFacts && status}
            {/* the stage line stands while the Kesch-Trek is read, so the header keeps its height */}
            {bundled && !companion.stages && (
              <p className="companion-stage companion-stage-placeholder" aria-hidden="true">&nbsp;</p>
            )}
            {companion.stages && (
              <label className="companion-stage">
                <span className="visually-hidden">Stage</span>
                <select value={companion.stages.index} onChange={(event) => companion.stages?.set(Number(event.target.value))}>
                  {companion.stages.names.map((name, index) => (
                    <option key={name} value={index}>
                      Stage {index + 1} of {companion.stages!.names.length} · {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {headerFacts && (clockLine ?? (bundled && <p className="companion-clock" aria-hidden="true">&nbsp;</p>))}
          </div>
          <button ref={sosButton} type="button" className="companion-sos" onClick={() => setEmergency(true)} aria-label="SOS, emergency call 112">
            SOS
          </button>
        </header>

        {!note && shape === 'side' && companion.active === null && tourId && <div className="companion-headsup" data-placeholder aria-hidden="true">&nbsp;</div>}
        {note && (
          <button
            type="button"
            className="companion-headsup"
            data-danger={note.danger}
            aria-pressed={shownNote === note.text}
            onClick={() => {
              setShownNote(shownNote === note.text ? null : note.text);
              // the stretch is shown on the map, so the sheet makes room for it
              if (sheetPosition === 'detail') setSheetPosition('collapsed');
            }}
          >
            <span aria-hidden="true">⚠</span> <span className="companion-headsup-text">{note.text}</span>
            {companion.notes.length > 1 && <span className="companion-headsup-more"> +{companion.notes.length - 1}</span>}
          </button>
        )}

        {shape === 'side' && (
          <section className="panel companion-side" aria-label="Questions and answers">
            <div className="companion-side-quick">{summary}</div>
            <div className="companion-side-body">{body}</div>
          </section>
        )}
      </div>

      {shape === 'sheet' && (
        <Sheet
          position={sheetPosition}
          onPositionChange={setSheetPosition}
          onHeight={onSheetHeight}
          heights={sheetHeights}
          label="Questions and answers"
          summary={summary}
        >
          {body}
        </Sheet>
      )}

      {emergency && <EmergencyView info={companion.emergency(lang)} lang={lang} onClose={() => {
        setEmergency(false);
        sosButton.current?.focus();
      }} />}
    </main>
  );
}

/** Height of the on-screen keyboard over the bottom of the page (iOS keeps the layout and shrinks the visible part). */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const hidden = window.innerHeight - viewport.height - viewport.offsetTop;
      setInset(hidden > 80 ? Math.round(hidden) : 0);
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}
