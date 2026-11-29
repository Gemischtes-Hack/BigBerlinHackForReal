import { localTime, type Tour } from '@wander/contracts';
import {
  answer,
  createCompanion,
  headsUp,
  type HeadsUp,
  plannedAt,
  stageView,
  walkedByDay,
  type ActiveTour,
  type AnswerFocus,
  type Command,
  type Exchange,
  type LoadState,
  type TourSource,
  withNamedPlace,
} from '@wander/offline/companion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { companionConfig, shared } from './offline-ready.ts';
import { watchLocation, type LocationReading } from '../position.ts';
import { fieldPosition } from '../field-position.ts';
import { paceFromProfile, rememberPace, storedPace } from '../pace.ts';
import { loadProfile, PROFILE_SAVED } from '../../supplies/client.ts';
import { KESCH_TOUR_ID, savedTourSource, type SavedTourOrigin } from './saved-tour.ts';
import { chosenStage, defaultStage } from '../stage-choice.ts';
import { storedTourSettings, TOUR_SETTINGS_CHANGED } from '../../tour/settings.ts';
import { isAccountRoute, updateTourSettings } from '../../planning/client.ts';
import { useStartNotice } from '../../ui/Notifications.tsx';

const config = companionConfig;

/** Stage picked for this tour, 0-based, or null to open today's stage (see `chosenStage`). */
function readStage(tourId: string | undefined): number | null {
  return chosenStage({
    asked: new URLSearchParams(location.search).get('stage'),
    demoDefault: import.meta.env.VITE_COMPANION_DEFAULT_STAGE,
    demo: tourId === KESCH_TOUR_ID,
    saved: tourId ? storedTourSettings(tourId)?.stage : null,
  });
}

export function useCompanion(tourId?: string, live?: Tour, revision?: string) {
  const [origin, setOrigin] = useState<SavedTourOrigin | null>(null);
  const [reading, setReading] = useState<LocationReading>({ location: null, status: 'unavailable' });
  /** The GPS is asked only on a tap (real GPS, SOS) or when the permission was already given: no prompt on load. */
  const [gpsOn, setGpsOn] = useState(false);
  const [model, setModel] = useState<LoadState>(shared.state);
  /** Whether the GGUF is on the device; null until checked. Without it nothing downloads unasked. */
  const [modelCached, setModelCached] = useState<boolean | null>(shared.cached);
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [busy, setBusy] = useState(false);

  const [active, setActive] = useState<ActiveTour | null>(null);
  /** Demo: "you are here" set by hand along the route, in km; null follows GPS or the plan. */
  const [manualKm, setManualKm] = useState<number | null>(null);
  /** The whole saved tour; `active` is the stage being walked when the tour spans several days. */
  const [full, setFull] = useState<ActiveTour | null>(null);
  /** The stage picked here, in the address or saved with the tour; null opens today's stage. */
  const [stage, setStageState] = useState(() => readStage(tourId));
  const stageRef = useRef(stage);
  stageRef.current = stage;
  /** Set once the hiker picks a stage here; a choice arriving from another device then no longer moves it. */
  const picked = useRef(false);
  const opened = useRef(Date.now());
  // a new revision re-reads the saved tour
  const saved = useMemo(() => savedTourSource(setOrigin, tourId, live), [tourId, live, revision]);
  const source = useMemo<TourSource>(
    () => ({
      async active() {
        const whole = await saved.active();
        if (whole.state !== 'ready' || !walkedByDay(whole.tour)) return whole;
        const view = stageView(whole.tour, whole.extras, stageRef.current ?? defaultStage(whole.tour));
        return { ...whole, tour: view.tour, extras: view.extras };
      },
    }),
    [saved],
  );
  const companion = useMemo(
    () =>
      createCompanion({
        source,
        engine: () => shared.engine,
        lang: 'en',
        timeoutMs: config.timeoutMs,
      }),
    [source],
  );

  // Name the tour right away instead of after the first question.
  useEffect(() => {
    let current = true;
    void saved.active().then((tour) => current && setFull(tour)).catch(() => undefined);
    void source.active().then((tour) => current && setActive(tour)).catch(() => undefined);
    return () => {
      current = false;
    };
  }, [saved, source, stage]);

  const byDay = full?.state === 'ready' && walkedByDay(full.tour) ? full.tour : null;
  const stageIndex = byDay ? Math.min(stage ?? defaultStage(byDay), byDay.stages.length - 1) : 0;
  /** Bumped when the stage or tour changes, so an answer still running for the old one is dropped. */
  const view = useRef(0);
  const startNotice = useStartNotice();
  const setStage = useCallback((next: number) => {
    view.current += 1;
    picked.current = true;
    setStageState(next);
    setExchange(null);
    setManualKm(null);
    // the stage belongs to the account tour, so the other device opens it too
    if (tourId && isAccountRoute(tourId)) {
      void updateTourSettings(tourId, { stage: next + 1 }).catch(() =>
        startNotice('Saving stage …')('Stage not saved to your account. It stays chosen on this device for now.', 'error'));
    }
  }, [tourId, startNotice]);

  // Another tour starts without the last answer and the hand-set position, on its own stage.
  useEffect(() => {
    view.current += 1;
    picked.current = false;
    setStageState(readStage(tourId));
    setExchange(null);
    setManualKm(null);
    setActive(null);
    setFull(null);
  }, [tourId]);

  // The stage saved with the tour may arrive after the screen opened (read online with the tour).
  useEffect(() => {
    const changed = (event: Event) => {
      if (picked.current || (event as CustomEvent<{ tourId: string }>).detail?.tourId !== tourId) return;
      const next = readStage(tourId);
      if (next === stageRef.current) return;
      view.current += 1;
      setStageState(next);
      setExchange(null);
    };
    window.addEventListener(TOUR_SETTINGS_CHANGED, changed);
    return () => window.removeEventListener(TOUR_SETTINGS_CHANGED, changed);
  }, [tourId]);

  useEffect(() => {
    if (gpsOn) return;
    let current = true;
    void navigator.permissions?.query({ name: 'geolocation' }).then((state) => {
      if (current && state.state === 'granted') setGpsOn(true);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [gpsOn]);
  useEffect(() => (gpsOn ? watchLocation(setReading) : undefined), [gpsOn]);

  // the pace the profile states (with children, leisurely); kept for use without network
  const [pace, setPace] = useState(storedPace);
  useEffect(() => {
    let current = true;
    const read = () =>
      void loadProfile()
        .then((document) => {
          if (!current) return;
          const next = paceFromProfile(document.profile);
          rememberPace(next);
          setPace(next);
        })
        .catch(() => undefined);
    read();
    window.addEventListener(PROFILE_SAVED, read);
    return () => {
      current = false;
      window.removeEventListener(PROFILE_SAVED, read);
    };
  }, []);

  // The model loads as soon as the screen opens: from device storage, or
  // downloaded once while online. Offline without a stored model the rules answer.
  useEffect(() => {
    const update = () => {
      setModel(shared.state);
      setModelCached(shared.cached);
    };
    shared.listeners.add(update);
    update();
    const engine = shared.get();
    if (shared.state.state === 'idle' && shared.cached === null) {
      void engine.isCached().then((cached) => {
        shared.set({ cached });
        // a stored model loads at once; the 229 MB download waits for the hiker's tap
        if (cached) shared.load();
      });
    }
    return () => void shared.listeners.delete(update);
  }, []);

  const loadModel = useCallback(() => shared.load(), []);

  /**
   * A trek walked by day keeps its stage's planned day: on that day the real
   * clock, otherwise a demo clock that starts at the stage's departure when the
   * screen opened, or the planned time at a hand-set position.
   */
  const now = useCallback((): string => {
    const real = new Date().toISOString();
    if (!byDay) return real;
    const departure = byDay.stages[stageIndex]!.departureAt;
    if (localTime(real, byDay.timeZone).date === localTime(departure, byDay.timeZone).date) return real;
    if (manualKm !== null) return plannedAt(byDay, stageIndex, manualKm * 1000);
    return new Date(Date.parse(departure) + (Date.now() - opened.current)).toISOString();
  }, [byDay, stageIndex, manualKm]);

  /** Far from the route the answers use the demo position along the stage, unless the hiker asks for the real GPS. */
  const [realGps, setRealGpsState] = useState(false);
  const setRealGps = useCallback((next: boolean) => {
    if (next) setGpsOn(true);
    setRealGpsState(next);
  }, []);
  const requestGps = useCallback(() => setGpsOn(true), []);
  const routeLines = useMemo(
    () => (tourId && active?.state === 'ready' ? active.tour.stages.map((entry) => entry.geometry.coordinates) : null),
    [tourId, active],
  );
  const field = useMemo(() => fieldPosition(reading, routeLines, realGps), [reading, routeLines, realGps]);
  const demoAwayM = field.demo?.reason === 'far' ? Math.round(field.demo.awayM / 1000) * 1000 : null;

  const situation = useCallback(
    () => ({
      now: now(),
      // the fix's age and the 112 view always go by the real clock and the real fix
      wallClock: new Date().toISOString(),
      location: field.location,
      deviceLocation: reading.location,
      ...(reading.status ? { locationStatus: reading.status } : {}),
      ...(demoAwayM !== null ? { demoPosition: { awayM: demoAwayM } } : {}),
      ...(manualKm !== null ? { manualKm } : {}),
      ...(pace ? { pace } : {}),
    }),
    [reading, field.location, demoAwayM, manualKm, now, pace],
  );

  // Moving "you are here" by hand, or the profile's pace arriving, answers the last question again, without the model;
  // a place the question named stays its target.
  useEffect(() => {
    setExchange((last) => {
      if (!last || last.tour.state !== 'ready' || last.understood.command.befehl === 'notfall') return last;
      const { tour, savedAt, extras } = last.tour;
      const named = withNamedPlace(last.understood.command, last.sentence, extras);
      const again = answer(
        named.command,
        tour,
        {
          ...situation(),
          lang: last.answer.lang,
          savedAt,
          question: last.sentence,
          ...(named.target ? { target: named.target } : {}),
          ...(named.later ? { targetLater: true } : {}),
          ...(named.stage ? { targetStage: named.stage } : {}),
        },
        extras,
      );
      return { ...last, answer: again };
    });
  }, [manualKm, pace, realGps, field.demo?.reason]);

  /** What the saved tour holds on or just ahead, without a question. */
  const notes = useMemo((): HeadsUp[] => {
    if (active?.state !== 'ready') return [];
    const lang = exchange?.answer.lang ?? 'en';
    return headsUp(active.tour, { ...situation(), lang, savedAt: active.savedAt }, active.extras);
  }, [active, situation, exchange?.answer.lang]);

  /** Before any question: the route and where the answers would count from. */
  const baseFocus = useMemo((): AnswerFocus | null => {
    if (active?.state !== 'ready') return null;
    const { tour, savedAt, extras } = active;
    return answer({ befehl: 'position', was: 'ort' }, tour, { ...situation(), lang: 'en', savedAt }, extras).focus ?? null;
  }, [active, situation]);

  const ask = useCallback(
    async (sentence: string, chosenCommand?: Command) => {
      if (!sentence.trim() || busy) return;
      setBusy(true);
      const asked = view.current;
      try {
        const result = await companion.ask(sentence.trim(), situation(), chosenCommand);
        if (view.current === asked) setExchange(result);
      } finally {
        setBusy(false);
      }
    },
    [busy, companion, situation],
  );

  return {
    origin,
    reading,
    model,
    modelName: config.model.name,
    modelBytes: config.model.bytes,
    modelCached,
    exchange,
    busy,
    ask,
    loadModel,
    emergency: (lang: 'de' | 'en') => companion.emergency({ ...situation(), lang }),
    active,
    baseFocus,
    notes,
    tourId,
    /** The whole saved tour (all stages), for saving it with its map. */
    whole: full?.state === 'ready' ? full.tour : null,
    manualKm,
    setManualKm,
    /** Where the answers count from: the device, or the demo position and why. */
    field: { ...field, realGps, setRealGps },
    /** Starts the GPS (asks the permission once), e.g. when the SOS view opens. */
    requestGps,
    /** Set for a trek walked by day: its stages, the one being walked and whether the clock is a demo clock. */
    stages: byDay
      ? {
          names: byDay.stages.map((entry) => `${entry.from.name} → ${entry.to.name}`),
          index: stageIndex,
          set: setStage,
          departureAt: byDay.stages[stageIndex]!.departureAt,
          timeZone: byDay.timeZone,
          demoClock: localTime(new Date().toISOString(), byDay.timeZone).date !== localTime(byDay.stages[stageIndex]!.departureAt, byDay.timeZone).date,
          now,
        }
      : null,
  };
}
