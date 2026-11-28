import {
  answer,
  createCompanion,
  type ActiveTour,
  type AnswerFocus,
  type CompanionEngine,
  type Exchange,
  type LoadState,
} from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCompanionConfig } from '../config.ts';
import { watchLocation, type LocationReading } from '../position.ts';
import { createWllamaEngine } from '../wllama-engine.ts';
import { readTourChoice, savedTourSource, writeTourChoice, type SavedTourOrigin, type TourChoice } from './saved-tour.ts';

const config = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

export function useCompanion() {
  const [origin, setOrigin] = useState<SavedTourOrigin | null>(null);
  const [reading, setReading] = useState<LocationReading>({ location: null, status: 'pending' });
  const [model, setModel] = useState<LoadState>({ state: 'idle' });
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [busy, setBusy] = useState(false);
  const engine = useRef<CompanionEngine | null>(null);

  const [choice, setChoiceState] = useState<TourChoice>(readTourChoice);
  const [active, setActive] = useState<ActiveTour | null>(null);
  /** Demo: "you are here" set by hand along the route, in km; null follows GPS or the plan. */
  const [manualKm, setManualKm] = useState<number | null>(null);
  const source = useMemo(() => savedTourSource(setOrigin, choice), [choice]);
  const companion = useMemo(
    () =>
      createCompanion({
        source,
        engine: () => engine.current,
        timeoutMs: config.timeoutMs,
      }),
    [source],
  );

  // Name the tour right away instead of after the first question.
  useEffect(() => {
    let live = true;
    void source.active().then((tour) => live && setActive(tour));
    return () => {
      live = false;
    };
  }, [source]);

  const setChoice = useCallback((next: TourChoice) => {
    writeTourChoice(next);
    setChoiceState(next);
    setExchange(null);
    setManualKm(null);
    setActive(null);
  }, []);

  useEffect(() => watchLocation(setReading), []);

  // The model loads as soon as the screen opens: from device storage, or
  // downloaded once while online. Offline without a stored model the rules answer.
  useEffect(() => {
    const created = createWllamaEngine(config);
    engine.current = created;
    void created.isCached().then((cached) => {
      if (cached || navigator.onLine) created.load(setModel).catch(() => {});
    });
    return () => void created.dispose();
  }, []);

  const loadModel = useCallback(() => {
    engine.current?.load(setModel).catch(() => {});
  }, []);

  const situation = useCallback(
    () => ({
      now: new Date().toISOString(),
      location: reading.location,
      ...(reading.status ? { locationStatus: reading.status } : {}),
      ...(manualKm !== null ? { manualKm } : {}),
    }),
    [reading, manualKm],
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

  /** Before any question: the route and where the answers would count from. */
  const baseFocus = useMemo((): AnswerFocus | null => {
    if (active?.state !== 'ready') return null;
    const { tour, savedAt, extras } = active;
    return answer({ befehl: 'position', was: 'ort' }, tour, { ...situation(), lang: 'en', savedAt }, extras).focus ?? null;
  }, [active, situation]);

  const ask = useCallback(
    async (sentence: string) => {
      if (!sentence.trim() || busy) return;
      setBusy(true);
      try {
        setExchange(await companion.ask(sentence.trim(), situation()));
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
    exchange,
    busy,
    ask,
    loadModel,
    emergency: (lang: 'de' | 'en') => companion.emergency({ ...situation(), lang }),
    active,
    baseFocus,
    choice,
    setChoice,
    manualKm,
    setManualKm,
  };
}
