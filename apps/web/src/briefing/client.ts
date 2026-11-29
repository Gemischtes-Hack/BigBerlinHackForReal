import type { Tour } from '@wander/contracts';
import { isTourBriefing, speechChunks, type BriefingLang, type BulletinSummary, type TourBriefing } from '@wander/briefing';
import { isAccountRoute } from '../planning/client.ts';
import { playBlob, stopPlayback, unlockAudio } from '../voice/player.ts';
import { offlineSpeaker } from '../voice/offline-speaker.ts';
import { hasAudioContext, PcmStreamPlayer } from '../voice/pcm-stream.ts';

/** Same-origin API; Gemini and Gradium keys stay in apps/api. */
const API = '/api';
export type Briefings = Partial<Record<BriefingLang, TourBriefing>>;

const deviceKey = (tourId: string) => `wander.briefing.v1.${tourId}`;

/** The latest briefings this device has seen for a tour, text only. */
export function deviceBriefings(tourId: string): Briefings {
  try {
    const raw = JSON.parse(localStorage.getItem(deviceKey(tourId)) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter(([, value]) => isTourBriefing(value))) as Briefings;
  } catch {
    return {};
  }
}

export function rememberBriefing(briefing: TourBriefing): void {
  try {
    localStorage.setItem(deviceKey(briefing.tourId), JSON.stringify({ ...deviceBriefings(briefing.tourId), [briefing.lang]: briefing }));
  } catch {
    // storage full or blocked: the briefing still shows in this session
  }
}

/** Newest per language from any number of copies (device, pack, account). */
export function newestBriefings(...sets: (Briefings | undefined)[]): Briefings {
  const result: Briefings = {};
  for (const set of sets) {
    for (const briefing of Object.values(set ?? {})) {
      if (!isTourBriefing(briefing)) continue;
      const current = result[briefing.lang];
      if (!current || Date.parse(briefing.generatedAt) > Date.parse(current.generatedAt)) result[briefing.lang] = briefing;
    }
  }
  return result;
}

/**
 * Asks the API for a briefing. The template arrives first (`onDraft`) so the
 * text shows at once; the rephrased briefing follows when Gemini answers.
 */
export async function requestBriefing(tour: Tour, lang: BriefingLang, options: { bulletin?: BulletinSummary | undefined; signal?: AbortSignal; onDraft?: (draft: TourBriefing) => void } = {}): Promise<TourBriefing> {
  let response: Response;
  try {
    response = await fetch(`${API}/briefing`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
      body: JSON.stringify({ tour, lang, ...(isAccountRoute(tour.id) ? { routeId: tour.id } : {}), ...(options.bulletin ? { bulletin: options.bulletin } : {}) }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('Keine Verbindung zum Server. Das Briefing braucht für die Erstellung Netz.');
  }
  if (!response.ok) throw new Error(response.status === 422 ? 'Die Tour lässt sich nicht lesen.' : `Der Server antwortet mit Fehler ${response.status}.`);
  let briefing: TourBriefing | undefined;
  if (response.headers.get('content-type')?.includes('ndjson') && response.body) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (value) buffer += value;
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = JSON.parse(buffer.slice(0, end)) as { type: 'draft' | 'result'; briefing: TourBriefing };
        buffer = buffer.slice(end + 1);
        if (line.type === 'draft') options.onDraft?.(line.briefing);
        else briefing = line.briefing;
      }
      if (done) break;
    }
  } else briefing = ((await response.json()) as { briefing: TourBriefing }).briefing;
  if (!briefing) throw new Error('Die Antwort kam unvollständig an. Bitte erneut versuchen.');
  rememberBriefing(briefing);
  return briefing;
}

/** Briefings stored with an account tour; empty when the server cannot be reached. */
export async function accountBriefings(tourId: string, signal?: AbortSignal): Promise<Briefings> {
  if (!isAccountRoute(tourId)) return {};
  const response = await fetch(`${API}/tours/${encodeURIComponent(tourId)}/briefing`, { credentials: 'same-origin', cache: 'no-store', signal: signal ?? AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error(`Briefings nicht verfügbar (${response.status})`);
  return ((await response.json()) as { briefings: Briefings }).briefings;
}

export async function speakChunk(text: string, lang: BriefingLang, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(`${API}/voice/speak`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, lang }),
    signal,
  });
  if (!response.ok) throw new Error(response.status === 503 ? 'Die Sprachausgabe ist nicht eingerichtet.' : 'Die Sprachausgabe ist gerade nicht erreichbar.');
  return response.blob();
}

async function speechStream(text: string, lang: BriefingLang, signal: AbortSignal): Promise<Response> {
  const response = await fetch(`${API}/voice/speak/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, lang }),
    signal,
  });
  if (!response.ok) throw new Error(response.status === 503 ? 'Die Sprachausgabe ist nicht eingerichtet.' : 'Die Sprachausgabe ist gerade nicht erreichbar.');
  return response;
}

/** Asks the server to prepare the first sentence while the text is on screen; best effort. */
export function prepareSpeech(briefing: TourBriefing): void {
  const first = briefing.sentences[0]?.text;
  if (!first) return;
  void fetch(`${API}/voice/speak/prepare`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: first, lang: briefing.lang }),
  }).catch(() => undefined);
}

export type Speech = 'gradium' | 'device' | null;

export interface ReadProgress {
  /** Sentence being queued, 1-based. */
  part: number;
  total: number;
  /** Milliseconds from the tap to the first audio on the device; set once. */
  firstAudioMs?: number;
}

const streamPlayer = new PcmStreamPlayer();

/** How this device can read the text right now. */
export function speechFor(lang: BriefingLang, online: boolean): Speech {
  if (online) return 'gradium';
  return offlineSpeaker(lang) ? 'device' : null;
}

/**
 * Reads the briefing aloud: online with Gradium in sentence chunks (the next
 * chunk loads while one plays), offline with the device voice when present.
 * Call inside the tap so iOS allows audio.
 */
export async function readAloud(briefing: TourBriefing, online: boolean, signal: AbortSignal, onProgress?: (progress: ReadProgress) => void): Promise<void> {
  const tapped = performance.now();
  const speech = speechFor(briefing.lang, online);
  if (speech === 'device') {
    const speaker = offlineSpeaker(briefing.lang)!;
    signal.addEventListener('abort', () => speaker.stop(), { once: true });
    if (!await speaker.speak(briefing.text)) throw new Error('Die Stimme auf dem Gerät konnte nicht starten.');
    return;
  }
  if (speech === null) throw new Error('Vorlesen braucht eine Verbindung. Der Text bleibt auf dem Gerät lesbar.');
  // Sentence by sentence as PCM streams: playback starts with the first audio message,
  // the next sentence loads while the queue plays. The first sentence of a new briefing is prepared on the server.
  if (hasAudioContext()) {
    let player: PcmStreamPlayer | null = streamPlayer;
    try {
      player.unlock();
    } catch {
      player = null;
    }
    if (player) {
      const active = player;
      signal.addEventListener('abort', () => active.stop(), { once: true });
      const texts = [...briefing.sentences.map((sentence) => sentence.text), briefing.closing];
      let heard = false;
      for (const [index, text] of texts.entries()) {
        if (signal.aborted) return;
        onProgress?.({ part: index + 1, total: texts.length });
        await active.queue(await speechStream(text, briefing.lang, signal), signal, () => {
          if (heard) return;
          heard = true;
          onProgress?.({ part: index + 1, total: texts.length, firstAudioMs: Math.round(performance.now() - tapped) });
        });
      }
      if (!signal.aborted) await active.ended;
      return;
    }
  }
  unlockAudio();
  signal.addEventListener('abort', () => stopPlayback(), { once: true });
  // The first sentence goes alone so speech starts after one short request.
  const [first, ...rest] = briefing.sentences.map((sentence) => sentence.text);
  const chunks = first && first.length <= 600 ? [first, ...speechChunks([...rest, briefing.closing].join(' '), 600)] : speechChunks(briefing.text, 600);
  const load = (index: number) => {
    const clip = speakChunk(chunks[index]!, briefing.lang, signal);
    clip.catch(() => undefined); // a prefetch cut short by Stopp is not an error
    return clip;
  };
  let next = load(0);
  for (let index = 0; index < chunks.length; index += 1) {
    const clip = await next;
    if (index + 1 < chunks.length) next = load(index + 1);
    if (signal.aborted) return;
    onProgress?.({ part: index + 1, total: chunks.length, ...(index === 0 ? { firstAudioMs: Math.round(performance.now() - tapped) } : {}) });
    await playBlob(clip);
  }
}
