import { parseTour, type Tour } from '@wander/contracts';
import type { BriefingLang, BriefingSource, BulletinSummary, TourBriefing } from '@wander/briefing';
import { useEffect, useRef, useState } from 'react';
import { readPackJson } from '../offline/client.ts';
import { PACK_PATHS } from '../offline/pack-documents.ts';
import { isAccountRoute, openAccountTour } from '../planning/client.ts';
import { LoadingIndicator } from '../ui/Notifications.tsx';
import { SuppliesDialog } from '../supplies/SuppliesDialog.tsx';
import { useOnline } from '../offline/ui/useOffline.ts';
import { accountBriefings, deviceBriefings, newestBriefings, prepareSpeech, readAloud, requestBriefing, speechFor, type Briefings } from './client.ts';
import '../supplies/supplies.css';
import './briefing.css';

const KIND: Record<BriefingSource['kind'], string> = {
  route: 'Route', terrain: 'Gelände', weather: 'Wetter', daylight: 'Tageslicht', avalanche_bulletin: 'Lawinenbulletin', place: 'Orte',
};
const STATUS: Record<BriefingSource['status'], { label: string; tone: 'ok' | 'caution' }> = {
  ok: { label: 'geprüft', tone: 'ok' }, stale: { label: 'veraltet', tone: 'caution' },
  unavailable: { label: 'nicht geprüft', tone: 'caution' }, unsupported_region: { label: 'nicht geprüft', tone: 'caution' }, not_checked: { label: 'nicht geprüft', tone: 'caution' },
};

const stamp = (instant: string, timeZone: string) => new Date(instant).toLocaleString('de-DE', { timeZone, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Sources({ briefing }: { briefing: TourBriefing }) {
  const tz = briefing.timeZone;
  return (
    <section className="briefing-sources" aria-label="Quellen des Briefings" data-testid="briefing-sources">
      <h3>Quellen und Stand</h3>
      <ul>
        {briefing.sources.map((source) => {
          const status = STATUS[source.status];
          return (
            <li key={source.id}>
              <p><strong>{KIND[source.kind]} · {source.model ?? source.provider}</strong>{source.model ? ` · ${source.provider}` : ''}{source.synthetic ? ' · Beispieldaten' : ''}</p>
              <p className="briefing-meta">
                <span className={`briefing-tag briefing-tag--${status.tone}`}>{status.label}</span>
                {source.issuedAt && <> ausgegeben <time dateTime={source.issuedAt}>{stamp(source.issuedAt, tz)}</time> ·</>}
                {' '}abgerufen <time dateTime={source.checkedAt}>{stamp(source.checkedAt, tz)}</time>
                {source.validUntil && <> · gültig bis <time dateTime={source.validUntil}>{stamp(source.validUntil, tz)}</time></>}
                {source.url && <> · <a href={source.url} target="_blank" rel="noreferrer">Quelle</a></>}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The briefing of one tour: generated online from the tour the screen holds,
 * otherwise the newest copy stored on the device, in the pack or with the account.
 */
export function BriefingPanel({ tourId, tour, bulletin, stored }: {
  tourId: string;
  tour?: Tour | undefined;
  bulletin?: BulletinSummary | undefined;
  /** Briefings saved in a downloaded pack. */
  stored?: Briefings | undefined;
}) {
  const online = useOnline();
  const [lang, setLang] = useState<BriefingLang>('de');
  const [briefings, setBriefings] = useState<Briefings>(() => newestBriefings(stored, deviceBriefings(tourId)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [speaking, setSpeaking] = useState<string>();
  const [firstAudioMs, setFirstAudioMs] = useState<number>();
  const [checkedAccount, setCheckedAccount] = useState(!isAccountRoute(tourId));
  const playback = useRef<AbortController | null>(null);
  const attempted = useRef(new Set<BriefingLang>());

  useEffect(() => () => playback.current?.abort(), []);
  useEffect(() => {
    if (!online || !isAccountRoute(tourId)) { setCheckedAccount(true); return; }
    const controller = new AbortController();
    void accountBriefings(tourId, AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]))
      .then((remote) => { if (!controller.signal.aborted) setBriefings((current) => newestBriefings(current, remote)); })
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setCheckedAccount(true); });
    return () => controller.abort();
  }, [tourId, online]);

  const briefing = briefings[lang];
  const canCreate = Boolean(online && tour);
  const generate = async () => {
    if (!tour || busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await requestBriefing(tour, lang, {
        bulletin, signal: AbortSignal.timeout(60_000),
        // the template shows at once; the rephrased text replaces it
        onDraft: (draft) => setBriefings((current) => ({ ...current, [draft.lang]: draft })),
      });
      setBriefings((current) => ({ ...current, [created.lang]: created }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Das Briefing konnte nicht erstellt werden.');
    } finally {
      setBusy(false);
    }
  };
  // Opening the briefing creates one when none exists yet for this language.
  useEffect(() => {
    if (briefing || !canCreate || !checkedAccount || attempted.current.has(lang)) return;
    attempted.current.add(lang);
    void generate();
  }, [lang, briefing, canCreate, checkedAccount]);

  // While the text is read, the server prepares its first sentence for „Vorlesen“.
  const firstSentence = busy ? undefined : briefing?.sentences[0]?.text;
  useEffect(() => {
    if (online && briefing && firstSentence) prepareSpeech(briefing);
  }, [firstSentence, online]);

  const speech = speechFor(lang, online);
  const toggleSpeech = () => {
    if (!briefing) return;
    if (playback.current) {
      playback.current.abort();
      playback.current = null;
      setSpeaking(undefined);
      return;
    }
    const controller = (playback.current = new AbortController());
    setSpeaking('Wird geladen …');
    setFirstAudioMs(undefined);
    setError('');
    void readAloud(briefing, online, controller.signal, ({ part, total, firstAudioMs: heardAfter }) => {
      if (heardAfter !== undefined) setFirstAudioMs(heardAfter);
      setSpeaking(total > 1 ? `Liest vor · Satz ${part} von ${total}` : 'Liest vor');
    })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Vorlesen nicht möglich.'); })
      .finally(() => {
        if (playback.current === controller) playback.current = null;
        setSpeaking(undefined);
      });
  };

  return (
    <div className="briefing" data-testid="briefing" data-first-audio-ms={firstAudioMs}>
      <div className="segmented segmented-full briefing-lang" role="group" aria-label="Sprache des Briefings">
        {(['de', 'en'] as const).map((code) => (
          <button key={code} type="button" className="segment" data-state={lang === code ? 'on' : 'off'} aria-pressed={lang === code}
            onClick={() => { playback.current?.abort(); setLang(code); setError(''); }}>
            {code === 'de' ? 'Deutsch' : 'English'}
          </button>
        ))}
      </div>

      {busy && <p role="status" className="briefing-status"><LoadingIndicator /> {briefing ? 'Gemini formuliert die Fakten um. Bis dahin steht hier die feste Vorlage.' : 'Briefing wird aus den gespeicherten Daten erstellt …'}</p>}
      {error && <p role="alert" className="briefing-error">{error}</p>}
      {!briefing && !busy && !canCreate && (
        <p className="briefing-status" data-testid="briefing-empty">
          {online ? 'Das Briefing braucht die geprüfte Tour. Sie wird noch geladen.' : 'Auf diesem Gerät ist für diese Sprache kein Briefing gespeichert. Erstelle es mit Verbindung, bevor du die Tour herunterlädst.'}
        </p>
      )}

      {briefing && (
        <>
          <div className="briefing-text" lang={briefing.lang} data-testid="briefing-text">
            {briefing.sentences.map((sentence, index) => <p key={index}>{sentence.text}</p>)}
            <p className="briefing-closing">{briefing.closing}</p>
          </div>
          <div className="briefing-actions">
            <button type="button" className="supplies-open briefing-play" onClick={toggleSpeech} disabled={!speech} aria-pressed={Boolean(speaking)}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {speaking ? <path d="M7 6h3v12H7zM14 6h3v12h-3z" /> : <path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 010 7M18.5 5.5a9 9 0 010 13" />}
              </svg>
              <span>{speaking ? 'Stopp' : 'Vorlesen'}</span>
            </button>
            {canCreate && <button type="button" className="segment briefing-refresh" onClick={() => void generate()} disabled={busy}>Neu erstellen</button>}
          </div>
          {speech && <p className="briefing-meta" data-testid="briefing-voice-source">{speech === 'gradium' ? `Voice · Gradium${lang === 'en' ? ' (English voice)' : ''}` : 'Voice · Phonon on device'}</p>}
          {speaking && <p role="status" className="briefing-meta">{speaking}</p>}
          {!speech && <p className="briefing-meta" data-testid="briefing-speech-offline">Vorlesen braucht eine Verbindung{lang === 'en' ? ' oder die Offline-Stimme des Begleiters' : ''}. Der Text ist auf dem Gerät gespeichert.</p>}
          <p className="briefing-meta" data-testid="briefing-provenance">
            Erstellt <time dateTime={briefing.generatedAt}>{stamp(briefing.generatedAt, briefing.timeZone)}</time> · Datenstand der Tour{' '}
            <time dateTime={briefing.dataAsOf}>{stamp(briefing.dataAsOf, briefing.timeZone)}</time> ·{' '}
            {briefing.method === 'gemini'
              ? `Formuliert von ${briefing.model ?? 'Gemini'}, jede Zahl gegen die gespeicherten Fakten geprüft`
              : 'Feste Vorlage aus den gespeicherten Fakten'}
          </p>
          {tour && Date.parse(tour.generatedAt) > Date.parse(briefing.dataAsOf) && (
            <p className="briefing-meta" data-testid="briefing-older">Die Tourdaten sind neuer als dieses Briefing. „Neu erstellen“ übernimmt den aktuellen Stand.</p>
          )}
          {!busy && briefing.fallbackReason && briefing.fallbackReason !== 'Gemini nicht konfiguriert' && (
            <details className="briefing-meta"><summary>Warum die Vorlage?</summary>{briefing.fallbackReason}</details>
          )}
          <Sources briefing={briefing} />
        </>
      )}
    </div>
  );
}

const BRIEFING_ICON = <path d="M5 4h14v12H9l-4 4zM9 9h6M9 12h4" />;

/** „Briefing“ beside „Ausrüstung & Essen“ in the map and in Meine Touren. */
export function BriefingButton({ tourId, title, tour, bulletin, stored, className = 'supplies-open' }: {
  tourId: string; title: string; tour?: Tour | undefined; bulletin?: BulletinSummary | undefined; stored?: Briefings | undefined; className?: string;
}) {
  return (
    <SuppliesDialog className={className} label="Briefing" heading="Briefing vor dem Start" icon={BRIEFING_ICON}
      description={`${title} · nur aus den gespeicherten Daten`}>
      <BriefingPanel key={tour?.generatedAt ?? tourId} tourId={tourId} tour={tour} bulletin={bulletin} stored={stored} />
    </SuppliesDialog>
  );
}

/** For Meine Touren: the downloaded tour when present, else the account tour when online. */
function SavedTourBriefing({ tourId }: { tourId: string }) {
  const online = useOnline();
  const [state, setState] = useState<{ tour?: Tour; stored?: Briefings } | 'loading'>('loading');
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const packed = parseTour(await readPackJson(tourId, PACK_PATHS.tour).catch(() => undefined));
      const stored = ((await readPackJson(tourId, PACK_PATHS.briefing).catch(() => undefined)) as { briefings?: Briefings } | undefined)?.briefings;
      if (packed.outcome === 'complete' || packed.outcome === 'partial') return { tour: packed.tour, ...(stored ? { stored } : {}) };
      if (online && isAccountRoute(tourId)) {
        const { tour } = await openAccountTour(tourId, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])).catch(() => ({ tour: undefined }));
        return tour ? { tour } : {};
      }
      return stored ? { stored } : {};
    })().then((result) => { if (!controller.signal.aborted) setState(result); });
    return () => controller.abort();
  }, [tourId, online]);
  if (state === 'loading') return <p role="status" className="briefing-status"><LoadingIndicator /> Tour wird geladen …</p>;
  return <BriefingPanel tourId={tourId} tour={state.tour} stored={state.stored} />;
}

export function SavedTourBriefingButton({ tourId, title }: { tourId: string; title: string }) {
  return (
    <SuppliesDialog className="button" label="Briefing" heading="Briefing vor dem Start" icon={BRIEFING_ICON} description={`${title} · nur aus den gespeicherten Daten`}>
      <SavedTourBriefing tourId={tourId} />
    </SuppliesDialog>
  );
}
