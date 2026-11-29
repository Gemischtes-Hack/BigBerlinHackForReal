// Press to speak in the companion: the question is recorded until "Stop & send",
// transcribed and asked; the answer to a spoken question is read aloud.
// Online, Gradium hears and speaks through apps/api. Offline, whisper.cpp and
// Phonon run on the phone once their files are stored, one at a time next to
// the companion model: whisper from the tap until the transcript, Phonon from
// then until the next tap. Typed input never depends on any of it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { MicrophoneDenied, startRecording, type Recording } from '../../voice/recorder.ts';
import { gradiumSpeak, gradiumTranscribe } from '../../voice/companion-speech.ts';
import { storeVoiceFiles, voiceStoreState, type VoiceStore } from '../../voice/offline/offline.ts';
import { loadPhonon, speakLocally, stopPhonon, unloadPhonon, unlockContext } from '../../voice/offline/phonon.ts';
import { PlaybackFailed, playBlob, stopPlayback, unlockAudio } from '../../voice/player.ts';
import { loadWhisper, transcribeLocally, unloadWhisper, WHISPER_RATE } from '../../voice/offline/whisper.ts';

export type VoicePhase = 'idle' | 'requesting' | 'recording' | 'transcribing' | 'speaking';

export const OFFLINE_VOICE_NOTE = 'Offline voice needs a connection once to save it. Type the question; that always works.';
export const MUTED_NOTE = 'No sound? Check the silent switch on the iPhone.';

/** Recorded at 16 kHz: whisper needs it and Gradium takes it, so a failed upload can still be heard locally. */
const RATE = WHISPER_RATE;

interface AudioSession {
  type: string;
}

/** Safari: "playback" lets Web Audio play with the silent switch on; recording needs the default back. */
function audioSession(type: 'auto' | 'playback'): void {
  const session = (navigator as Navigator & { audioSession?: AudioSession }).audioSession;
  if (session) session.type = type;
}

export function useVoice(onHeard: (text: string) => void, options: { online: boolean; store: boolean }) {
  const { online } = options;
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [store, setStore] = useState<VoiceStore>({ state: 'unknown' });
  const recording = useRef<Recording | null>(null);
  const local = !online && store.state === 'ready';

  useEffect(
    () => () => {
      recording.current?.cancel();
      unloadWhisper();
      unloadPhonon();
    },
    [],
  );

  // While online, store the offline voice files once (after the companion model, not alongside it).
  useEffect(() => {
    let live = true;
    void voiceStoreState().then((state) => {
      if (!live) return;
      setStore(state);
      if (state.state !== 'ready' && online && options.store) void storeVoiceFiles((next) => live && setStore(next));
    });
    return () => {
      live = false;
    };
  }, [online, options.store]);

  const start = useCallback(async () => {
    setNote(null);
    stopPlayback();
    stopPhonon();
    if (!online && !local) {
      setNote(OFFLINE_VOICE_NOTE);
      return;
    }
    unlockAudio();
    unlockContext();
    audioSession('auto');
    setPhase('requesting');
    if (local) {
      // whisper starts while the question is spoken; Phonon makes room for it
      unloadPhonon();
      void loadWhisper().catch(() => {});
    }
    try {
      recording.current = await startRecording(RATE);
      setPhase('recording');
    } catch (error) {
      setPhase('idle');
      setNote(
        error instanceof MicrophoneDenied
          ? 'No access to the microphone. Type the question in the box.'
          : 'Cannot record. Type the question in the box.',
      );
    }
  }, [online, local]);

  // iOS reclaims memory from pages in the background; a hidden page keeps only the companion model
  useEffect(() => {
    const release = () => {
      if (document.visibilityState !== 'hidden') return;
      unloadWhisper();
      unloadPhonon();
    };
    document.addEventListener('visibilitychange', release);
    return () => document.removeEventListener('visibilitychange', release);
  }, []);

  const heardLocally = async (pcm: Uint8Array): Promise<string> => {
    unloadPhonon();
    try {
      return await transcribeLocally(pcm);
    } finally {
      unloadWhisper();
      // Phonon loads while the companion thinks
      void loadPhonon().catch(() => {});
    }
  };

  const stop = useCallback(async () => {
    const active = recording.current;
    recording.current = null;
    if (!active) return;
    unlockAudio();
    unlockContext();
    // stop() releases the microphone, so iOS plays the answer at full volume
    const pcm = active.stop();
    setPhase('transcribing');
    try {
      let heard: string;
      if (local) heard = await heardLocally(pcm);
      else
        try {
          heard = await gradiumTranscribe(pcm, RATE);
        } catch (error) {
          if (store.state !== 'ready') throw error;
          heard = await heardLocally(pcm);
        }
      heard = heard.trim();
      setPhase('idle');
      if (heard) onHeard(heard);
      else setNote('Nothing heard. Speak again or type the question.');
    } catch {
      setPhase('idle');
      setNote('Speech recognition not available right now. Type the question in the box.');
    }
  }, [onHeard, local, store.state]);

  const speak = useCallback(
    async (text: string, lang: 'de' | 'en' = 'en') => {
      if (!text.trim()) return;
      // the offline voice is English; a German answer stays on screen
      const onDevice = !online && store.state === 'ready' && lang === 'en';
      if (!online && !onDevice) return;
      setPhase('speaking');
      try {
        if (onDevice) {
          audioSession('playback');
          if (!(await speakLocally(text))) setNote(MUTED_NOTE);
        } else await playBlob(await gradiumSpeak(text, lang));
      } catch (error) {
        setNote(error instanceof PlaybackFailed ? MUTED_NOTE : 'Cannot read aloud right now.');
      } finally {
        setPhase('idle');
      }
    },
    [online, store.state],
  );

  const unlock = useCallback(() => {
    unlockAudio();
    unlockContext();
  }, []);

  return { phase, note, store, local, start, stop, speak, unlockAudio: unlock, canSpeak: online || store.state === 'ready' };
}
