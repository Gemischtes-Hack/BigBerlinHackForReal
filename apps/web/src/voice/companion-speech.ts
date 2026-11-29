// Gradium speech-to-text and text-to-speech through apps/api; the key stays on the server.
const API_BASE: string = import.meta.env.VITE_API_BASE ?? '/api';

/** The demo is spoken in English; the companion understands both languages. */
const STT_LANGUAGE: string = import.meta.env.VITE_COMPANION_STT_LANGUAGE ?? 'en';

export async function gradiumTranscribe(pcm: Uint8Array, sampleRate: number): Promise<string> {
  const query = `sampleRate=${sampleRate}&language=${encodeURIComponent(STT_LANGUAGE)}`;
  const response = await fetch(`${API_BASE}/voice/transcribe?${query}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream' },
    body: pcm as Uint8Array<ArrayBuffer>,
  });
  if (!response.ok) throw new Error(`Speech recognition answered ${response.status}`);
  return ((await response.json()) as { text?: string }).text ?? '';
}

export async function gradiumSpeak(text: string, lang: 'de' | 'en' = 'en'): Promise<Blob> {
  const response = await fetch(`${API_BASE}/voice/speak`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, lang }),
  });
  if (!response.ok) throw new Error(`Speech output answered ${response.status}`);
  return response.blob();
}
