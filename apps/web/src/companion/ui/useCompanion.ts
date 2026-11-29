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
  type CompanionEngine,
  type Exchange,
  type LoadState,
  type TourSource,
} from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCompanionConfig } from '../config.ts';
import { watchLocation, type LocationReading } from '../position.ts';
import { createWllamaEngine } from '../wllama-engine.ts';
import { savedTourSource, type SavedTourOrigin } from './saved-tour.ts';

const config = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

/**
 * One model for the whole visit: leaving Unterwegs and coming back keeps it
 * loaded instead of reading 229 MB again. Screens subscribe to its state.
 */
const shared = {
  engine: null as CompanionEngine | null,
  state: { state: 'idle' } as LoadState,
  cached: null as boolean | null,
  listeners: new Set<() => void>(),
  set(next: Partial<{ state: LoadState; cached: boolean | null }>) {
    if (next.state) shared.state = next.state;
    if (next.cached !== undefined) shared.cached = next.cached;
    for (const listener of shared.listeners) listener();
  },
  get(): CompanionEngine {
    shared.engine ??= createWllamaEngine(config);
    return shared.engine;
  },
  load() {
    void shared
      .get()
      .load((state) => shared.set({ state, ...(state.state === 'ready' ? { cached: true } : {}) }))
      .catch(() => {});
  },
};

/** Stage of a trek walked by day, 0-based: `?stage=2`, else VITE_COMPANION_DEFAULT_STAGE, else the first. */
function readStage(): number {
  const asked = Number(new URLSearchParams(location.search).get('stage') ?? import.meta.env.VITE_COMPANION_DEFAULT_STAGE ?? 1);
  return Number.isInteger(asked) && asked >= 1 ? asked - 1 : 0;
}

export function useCompanion(tourId?: string, live?: Tour) {
  const [origin, setOrigin] = useState<SavedTourOrigin | null>(null);
  const [reading, setReading] = useState<LocationReading>({ location: null, status: 'pending' });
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
  const [stage, setStageState] = useState(readStage);
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const opened = useRef(Date.now());
  const saved = useMemo(() => savedTourSource(setOrigin, tourId, live), [tourId, live]);
  const source = useMemo<TourSource>(
    () => ({
      async active() {
        const whole = await saved.active();
        if (whole.state !== 'ready' || !walkedByDay(whole.tour)) return whole;
        const view = stageView(whole.tour, whole.extras, stageRef.current);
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
  const stageIndex = byDay ? Math.min(stage, byDay.stages.length - 1) : 0;
  /** Bumped when the stage or tour changes, so an answer still running for the old one is dropped. */
  const view = useRef(0);
  const setStage = useCallback((next: number) => {
    view.current += 1;
    setStageState(next);
    setExchange(null);
    setManualKm(null);
  }, []);

  // Another tour starts without the last answer and the hand-set position.
  useEffect(() => {
    view.current += 1;
    setExchange(null);
    setManualKm(null);
    setActive(null);
    setFull(null);
  }, [tourId]);

  useEffect(() => watchLocation(setReading), []);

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

  const situation = useCallback(
    () => ({
      now: now(),
      location: reading.location,
      ...(reading.status ? { locationStatus: reading.status } : {}),
      ...(manualKm !== null ? { manualKm } : {}),
    }),
    [reading, manualKm, now],
  );

  // Moving "you are here" by hand answers the last question again from there, without the model.
  useEffect(() => {
    setExchange((last) => {
      if (!last || last.tour.state !== 'ready') return last;
      const { tour, savedAt, extras } = last.tour;
      const again = answer(last.understood.command, tour, { ...situation(), lang: last.answer.lang, savedAt }, extras);
      return { ...last, answer: again };
    });
  }, [manualKm]);

  /** What the saved tour holds on or just ahead, without a question. */
  const notes = useMemo((): HeadsUp[] => {
    if (active?.state !== 'ready') return [];
    const lang = exchange?.answer.lang ?? 'de';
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
    manualKm,
    setManualKm,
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
