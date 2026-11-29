// The companion's offline parts on the Diagnose screen: which model, whether it
// and the offline voice are stored on this device, and when that was checked.
// Loaded only with the Diagnose screen, so the model code stays out of the app's start.
import { useEffect, useState } from 'react';
import { browserModelStore } from '../model-store.ts';
import { formatInstant } from '../../offline/ui/format.ts';
import { voiceStoreState, type VoiceStore } from '../../voice/offline/offline.ts';
import { companionConfig, readyAt, shared } from './offline-ready.ts';

/** In MB as the download notice says it (229 MB), not MiB. */
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

interface Checked {
  modelBytes: number;
  voice: VoiceStore;
  at: string;
}

async function check(): Promise<Checked> {
  const [modelBytes, voice] = await Promise.all([
    browserModelStore.size(companionConfig.model.url).catch(() => 0),
    voiceStoreState().catch((): VoiceStore => ({ state: 'unknown' })),
  ]);
  return { modelBytes, voice, at: new Date().toISOString() };
}

const loadState = (): string => {
  switch (shared.state.state) {
    case 'ready':
      return 'geladen, antwortet auf diesem Gerät';
    case 'downloading':
      return 'wird gespeichert';
    case 'loading':
    case 'preparing':
      return 'wird geladen';
    case 'error':
      return `Fehler: ${shared.state.message}`;
    default:
      return 'nicht geladen';
  }
};

function voiceLine(voice: VoiceStore): string {
  switch (voice.state) {
    case 'ready':
      return 'gespeichert (whisper tiny.en, Phonon)';
    case 'missing':
      return `nicht vollständig gespeichert (${voice.missing} Dateien fehlen)`;
    case 'storing':
      return `wird gespeichert: ${voice.done} von ${voice.total} Dateien`;
    default:
      return 'keine Angabe des Browsers';
  }
}

export default function CompanionStatus() {
  const [checked, setChecked] = useState<Checked | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let current = true;
    void check().then((result) => current && setChecked(result));
    return () => {
      current = false;
    };
  }, [tick]);
  const model = companionConfig.model;
  const file = model.url.split('/').pop() ?? model.url;
  const prepared = readyAt();
  return (
    <section aria-labelledby="diag-companion">
      <h3 id="diag-companion">Begleiter</h3>
      <dl className="facts" data-testid="diag-companion">
        <dt>Sprachmodell</dt>
        <dd>
          {model.name} · {file}
        </dd>
        <dt>Auf dem Gerät</dt>
        <dd data-testid="diag-model">
          {!checked ? 'wird geprüft …' : checked.modelBytes > 0 ? `gespeichert, ${mb(checked.modelBytes)}` : `nicht gespeichert (${mb(model.bytes)})`}
        </dd>
        <dt>In diesem Tab</dt>
        <dd>{loadState()}</dd>
        <dt>Sprache ohne Netz</dt>
        <dd data-testid="diag-voice">{checked ? voiceLine(checked.voice) : 'wird geprüft …'}</dd>
        <dt>Offline bereit gemacht</dt>
        <dd>{prepared ? formatInstant(prepared) : 'noch nicht auf diesem Gerät'}</dd>
        <dt>Zuletzt geprüft</dt>
        <dd>
          {checked ? formatInstant(checked.at) : '–'}{' '}
          <button type="button" className="button button--quiet" onClick={() => setTick((value) => value + 1)}>
            Erneut prüfen
          </button>
        </dd>
      </dl>
    </section>
  );
}
