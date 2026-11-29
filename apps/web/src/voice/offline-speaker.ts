// Speech without a connection. The companion's offline voice (Phonon, English)
// registers itself here when a build carries it; without one, text stays text.

export interface OfflineSpeaker {
  /** Languages the on-device voice can read. */
  langs: readonly ('de' | 'en')[];
  /** Resolves true once the text was spoken, false when the voice could not start. */
  speak(text: string): Promise<boolean>;
  stop(): void;
}

let registered: OfflineSpeaker | null = null;

export function registerOfflineSpeaker(speaker: OfflineSpeaker | null): void {
  registered = speaker;
}

export function offlineSpeaker(lang: 'de' | 'en' = 'en'): OfflineSpeaker | null {
  return registered?.langs.includes(lang) ? registered : null;
}
