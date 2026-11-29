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
      return 'loaded, answers on this device';
    case 'downloading':
      return 'saving';
    case 'loading':
    case 'preparing':
      return 'loading';
    case 'error':
      return `Error: ${shared.state.message}`;
    default:
      return 'not loaded';
  }
};

function voiceLine(voice: VoiceStore): string {
  switch (voice.state) {
    case 'ready':
      return 'saved (whisper tiny.en, Phonon)';
    case 'missing':
      return `not fully saved (${voice.missing} files missing)`;
    case 'storing':
      return `saving: ${voice.done} of ${voice.total} files`;
    default:
      return 'not reported by the browser';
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
      <h3 id="diag-companion">Companion</h3>
      <dl className="facts" data-testid="diag-companion">
        <dt>Language model</dt>
        <dd>
          {model.name} · {file}
        </dd>
        <dt>On this device</dt>
        <dd data-testid="diag-model">
          {!checked ? 'checking …' : checked.modelBytes > 0 ? `saved, ${mb(checked.modelBytes)}` : `not saved (${mb(model.bytes)})`}
        </dd>
        <dt>In this tab</dt>
        <dd>{loadState()}</dd>
        <dt>Offline voice</dt>
        <dd data-testid="diag-voice">{checked ? voiceLine(checked.voice) : 'checking …'}</dd>
        <dt>Made ready offline</dt>
        <dd>{prepared ? formatInstant(prepared) : 'not yet on this device'}</dd>
        <dt>Last checked</dt>
        <dd>
          {checked ? formatInstant(checked.at) : '–'}{' '}
          <button type="button" className="button button--quiet" onClick={() => setTick((value) => value + 1)}>
            Check again
          </button>
        </dd>
      </dl>
    </section>
  );
}
