import { useEffect, useRef, useState } from 'react';
import { MicrophoneDenied, startRecording, type Recording } from './recorder.ts';

/** Gradium STT expects 24 kHz mono 16-bit PCM; the API proxy forwards it unchanged. */
export const VOICE_SAMPLE_RATE = 24_000;
const API_BASE: string = import.meta.env.VITE_API_BASE ?? '/api';

type Phase =
  | { kind: 'idle' }
  | { kind: 'requesting' }
  | { kind: 'recording' }
  | { kind: 'transcribing' }
  | { kind: 'fallback'; reason: 'microphone' | 'provider' | 'empty'; detail?: string };

export interface VoiceInputProps {
  /** Receives the confirmed (possibly corrected or typed) planning request. */
  onTranscript: (text: string) => void;
  /** Injectable for tests and for other lanes. */
  transcribe?: (pcm: Uint8Array) => Promise<string>;
}

export async function transcribeViaApi(pcm: Uint8Array): Promise<string> {
  const response = await fetch(`${API_BASE}/voice/transcribe?sampleRate=${VOICE_SAMPLE_RATE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: pcm as Uint8Array<ArrayBuffer>,
  });
  if (!response.ok) throw new Error(`Spracherkennung antwortet mit ${response.status}`);
  const body = (await response.json()) as { text?: string };
  return body.text ?? '';
}

const FALLBACK_TEXT = {
  microphone: 'Kein Zugriff auf das Mikrofon. Tippe deinen Tourwunsch ins Feld.',
  provider: 'Die Spracherkennung ist gerade nicht verfügbar. Tippe deinen Tourwunsch ins Feld.',
  empty: 'Es wurde nichts erkannt. Sprich noch einmal oder tippe deinen Tourwunsch.',
} as const;

export function VoiceInput({ onTranscript, transcribe = transcribeViaApi }: VoiceInputProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [text, setText] = useState('');
  const recording = useRef<Recording | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => recording.current?.cancel(), []);

  const start = async () => {
    setPhase({ kind: 'requesting' });
    try {
      recording.current = await startRecording(VOICE_SAMPLE_RATE);
      setPhase({ kind: 'recording' });
    } catch (error) {
      setPhase({ kind: 'fallback', reason: error instanceof MicrophoneDenied ? 'microphone' : 'provider' });
      textRef.current?.focus();
    }
  };

  const stop = async () => {
    const active = recording.current;
    recording.current = null;
    if (!active) return;
    const pcm = active.stop();
    setPhase({ kind: 'transcribing' });
    try {
      const heard = (await transcribe(pcm)).trim();
      if (!heard) {
        setPhase({ kind: 'fallback', reason: 'empty' });
      } else {
        setText((previous) => (previous ? `${previous} ${heard}` : heard));
        setPhase({ kind: 'idle' });
      }
    } catch (error) {
      setPhase({ kind: 'fallback', reason: 'provider', detail: error instanceof Error ? error.message : undefined });
    }
    textRef.current?.focus();
  };

  const cancel = () => {
    recording.current?.cancel();
    recording.current = null;
    setPhase({ kind: 'idle' });
  };

  const isRecording = phase.kind === 'recording';
  const busy = phase.kind === 'requesting' || phase.kind === 'transcribing';
  const status =
    phase.kind === 'requesting'
      ? 'Mikrofon wird angefragt …'
      : phase.kind === 'recording'
        ? 'Aufnahme läuft. Zum Beenden erneut tippen.'
        : phase.kind === 'transcribing'
          ? 'Wird erkannt …'
          : phase.kind === 'fallback'
            ? FALLBACK_TEXT[phase.reason]
            : 'Tippe auf „Sprechen“ oder schreibe deinen Wunsch.';

  return (
    <form
      className="voice-input panel"
      data-phase={phase.kind}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim()) onTranscript(text.trim());
      }}
    >
      <label htmlFor="voice-transcript">Tourwunsch</label>
      <textarea
        id="voice-transcript"
        ref={textRef}
        rows={3}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="z. B. Tagestour von Zermatt zum Schwarzsee, mittelschwer"
        disabled={isRecording || busy}
      />
      <p className="voice-status" role="status" aria-live="polite" data-testid="voice-status">
        {isRecording && <span className="voice-dot" aria-hidden="true" />}
        {status}
      </p>
      <div className="voice-actions">
        <button
          type="button"
          aria-pressed={isRecording}
          disabled={busy}
          onClick={() => void (isRecording ? stop() : start())}
        >
          {isRecording ? 'Aufnahme beenden' : 'Sprechen'}
        </button>
        {(isRecording || phase.kind === 'requesting') && (
          <button type="button" onClick={cancel}>
            Abbrechen
          </button>
        )}
        <button type="submit" disabled={!text.trim() || isRecording || busy}>
          Route planen
        </button>
      </div>
    </form>
  );
}
