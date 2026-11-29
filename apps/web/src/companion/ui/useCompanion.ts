import type { Tour } from '@wander/contracts';
import { createCompanion, type CompanionEngine, type Exchange, type LoadState } from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readCompanionConfig } from '../config.ts';
import { watchLocation, type LocationReading } from '../position.ts';
import { createWllamaEngine } from '../wllama-engine.ts';
import { savedTourSource, type SavedTourOrigin } from './saved-tour.ts';

const config = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

export function useCompanion(tourId?: string, live?: Tour) {
  const [origin, setOrigin] = useState<SavedTourOrigin | null>(null);
  const [reading, setReading] = useState<LocationReading>({ location: null, status: 'pending' });
  const [model, setModel] = useState<LoadState>({ state: 'idle' });
  const [exchange, setExchange] = useState<Exchange | null>(null);
  const [busy, setBusy] = useState(false);
  const engine = useRef<CompanionEngine | null>(null);

  const source = useMemo(() => savedTourSource(setOrigin, tourId, live), [tourId, live]);
  useEffect(() => { setExchange(null); }, [tourId]);
  useEffect(() => { void source.active().catch(() => undefined); }, [source]);
  const companion = useMemo(
    () =>
      createCompanion({
        source,
        engine: () => engine.current,
        timeoutMs: config.timeoutMs,
      }),
    [source],
  );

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
    }),
    [reading],
  );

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
  };
}
