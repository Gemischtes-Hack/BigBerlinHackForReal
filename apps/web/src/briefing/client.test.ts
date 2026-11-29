import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleTour } from '@wander/contracts/fixtures';
import { assembleBriefing, prepareBriefing, templateSentences, type BriefingLang, type TourBriefing } from '@wander/briefing';
import { deviceBriefings, newestBriefings, rememberBriefing, requestBriefing } from './client.ts';

const briefing = (lang: BriefingLang, generatedAt: string): TourBriefing => {
  const prepared = prepareBriefing(exampleTour, { lang, now: '2026-10-10T05:00:00Z' });
  return assembleBriefing(exampleTour, prepared, { generatedAt, sentences: templateSentences(prepared.facts), method: 'template', model: null, fallbackReason: null });
};

class MemoryStorage {
  private items = new Map<string, string>();
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
}

describe('briefing on the device', () => {
  beforeEach(() => vi.stubGlobal('localStorage', new MemoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the latest text per language for a tour', () => {
    rememberBriefing(briefing('de', '2026-10-10T05:00:00Z'));
    rememberBriefing(briefing('en', '2026-10-10T05:01:00Z'));
    rememberBriefing(briefing('de', '2026-10-10T05:02:00Z'));
    const stored = deviceBriefings(exampleTour.id);
    expect(stored.de?.generatedAt).toBe('2026-10-10T05:02:00Z');
    expect(stored.en?.lang).toBe('en');
    expect(deviceBriefings('another-tour')).toEqual({});
  });

  it('ignores unreadable copies and picks the newest of several', () => {
    localStorage.setItem(`wander.briefing.v1.${exampleTour.id}`, '{"de":{"schema":"other"}}');
    expect(deviceBriefings(exampleTour.id)).toEqual({});
    const older = briefing('de', '2026-10-10T05:00:00Z');
    const newer = briefing('de', '2026-10-10T06:00:00Z');
    expect(newestBriefings({ de: newer }, undefined, { de: older }).de).toBe(newer);
  });

  it('asks the API with the tour and remembers the answer', async () => {
    const answer = briefing('en', '2026-10-10T07:00:00Z');
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(JSON.parse(String(init?.body))).toMatchObject({ lang: 'en', tour: { id: exampleTour.id } });
      return Response.json({ briefing: answer, stored: false });
    });
    vi.stubGlobal('fetch', fetch);
    expect((await requestBriefing(exampleTour, 'en')).text).toBe(answer.text);
    expect(fetch.mock.calls[0]![0]).toBe('/api/briefing');
    expect(deviceBriefings(exampleTour.id).en?.generatedAt).toBe('2026-10-10T07:00:00Z');
  });

  it('shows the template draft before the rephrased briefing arrives', async () => {
    const draft = briefing('de', '2026-10-10T07:00:00Z');
    const final = { ...briefing('de', '2026-10-10T07:00:00Z'), method: 'gemini' as const };
    const body = `${JSON.stringify({ type: 'draft', briefing: draft })}\n${JSON.stringify({ type: 'result', briefing: final, stored: false })}\n`;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { headers: { 'content-type': 'application/x-ndjson' } })));
    const drafts: string[] = [];
    const result = await requestBriefing(exampleTour, 'de', { onDraft: (entry) => drafts.push(entry.method) });
    expect(drafts).toEqual(['template']);
    expect(result.method).toBe('gemini');
    expect(deviceBriefings(exampleTour.id).de?.method).toBe('gemini');
  });
});
