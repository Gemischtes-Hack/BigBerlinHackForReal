// Plays spoken answers. iOS lets audio start only inside a tap, so unlock()
// runs in the tap and the answer, ready seconds later, plays on the same element.

export class PlaybackFailed extends Error {}

/** A silent WAV, played inside the tap. */
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

let element: HTMLAudioElement | null = null;

export function unlockAudio(): void {
  element ??= new Audio();
  element.src = SILENCE;
  void element.play().catch(() => {});
}

/** Resolves when the clip has played to the end. */
export async function playBlob(blob: Blob): Promise<void> {
  const player = (element ??= new Audio());
  const url = URL.createObjectURL(blob);
  try {
    player.src = url;
    const ended = new Promise<void>((resolve, reject) => {
      player.onended = () => resolve();
      player.onerror = () => reject(new PlaybackFailed('audio error'));
    });
    await player.play().catch((error: unknown) => {
      throw new PlaybackFailed(error instanceof Error ? error.message : 'play refused');
    });
    await ended;
  } finally {
    player.onended = null;
    player.onerror = null;
    URL.revokeObjectURL(url);
  }
}

export function stopPlayback(): void {
  element?.pause();
}

/** A short soft tone: the question was heard and the phone is thinking. */
export function thinkingChime(): void {
  try {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.25);
    tone.connect(gain).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.3);
    tone.onended = () => void context.close();
  } catch {
    // no audio: the visible state is enough
  }
}
