// Press to speak in the companion: the question is recorded until "Stop & send",
// transcribed and asked; the answer to a spoken question is read aloud.
// Typed input never depends on any of it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { MicrophoneDenied, startRecording, type Recording } from '../../voice/recorder.ts';
import { VOICE_SAMPLE_RATE } from '../../voice/VoiceInput.tsx';
import { gradiumSpeak, gradiumTranscribe } from '../../voice/companion-speech.ts';
import { PlaybackFailed, playBlob, stopPlayback, unlockAudio } from '../../voice/player.ts';

export type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing' | 'speaking';

export const OFFLINE_VOICE_NOTE = 'Sprechen braucht gerade Netz. Tippe die Frage, das geht immer.';
export const MUTED_NOTE = 'Silent switch on? Sound may be muted.';

export function useVoice(onHeard: (text: string) => void, online: boolean) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [note, setNote] = useState<string | null>(null);
  const recording = useRef<Recording | null>(null);

  useEffect(() => () => recording.current?.cancel(), []);

  const start = useCallback(async () => {
    setNote(null);
    stopPlayback();
    if (!online) {
      setNote(OFFLINE_VOICE_NOTE);
      return;
    }
    unlockAudio();
    setPhase('requesting');
    try {
      recording.current = await startRecording(VOICE_SAMPLE_RATE);
      setPhase('recording');
    } catch (error) {
      setPhase('idle');
      setNote(
        error instanceof MicrophoneDenied
          ? 'Kein Zugriff auf das Mikrofon. Tippe die Frage ins Feld.'
          : 'Aufnahme nicht möglich. Tippe die Frage ins Feld.',
      );
    }
  }, [online]);

  const stop = useCallback(async () => {
    const active = recording.current;
    recording.current = null;
    if (!active) return;
    unlockAudio();
    // stop() releases the microphone, so iOS plays the answer at full volume
    const pcm = active.stop();
    setPhase('transcribing');
    try {
      const heard = (await gradiumTranscribe(pcm)).trim();
      setPhase('idle');
      if (heard) onHeard(heard);
      else setNote('Nichts erkannt. Sprich noch einmal oder tippe die Frage.');
    } catch {
      setPhase('idle');
      setNote('Spracherkennung gerade nicht verfügbar. Tippe die Frage ins Feld.');
    }
  }, [onHeard]);

  const speak = useCallback(
    async (text: string, lang: 'de' | 'en') => {
      if (!online || !text.trim()) return;
      setPhase('speaking');
      try {
        await playBlob(await gradiumSpeak(text, lang));
      } catch (error) {
        setNote(error instanceof PlaybackFailed ? MUTED_NOTE : 'Vorlesen gerade nicht möglich.');
      } finally {
        setPhase('idle');
      }
    },
    [online],
  );

  return { phase, note, start, stop, speak, unlockAudio, canSpeak: online };
}
