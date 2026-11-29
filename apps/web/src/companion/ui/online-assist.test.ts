import { afterEach, describe, expect, it, vi } from 'vitest';
import { askOnline, offersOnline } from './online-assist.ts';

describe('online assist (Gemini)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is offered only for questions the device could not place, never for judgement or emergencies', () => {
    expect(offersOnline({ befehl: 'unklar', grund: 'ausserhalb' }, false, 'Who built the hut?')).toBe(true);
    expect(offersOnline({ befehl: 'unklar', grund: 'unverstaendlich' }, false, 'blorp')).toBe(true);
    expect(offersOnline({ befehl: 'unklar', grund: 'beurteilung' }, false, 'Is the ridge safe?')).toBe(false);
    expect(offersOnline({ befehl: 'unklar', grund: 'ausserhalb' }, true, 'Who built the hut?')).toBe(false);
    expect(offersOnline({ befehl: 'unklar', grund: 'ausserhalb' }, false, 'My friend fell and is bleeding')).toBe(false);
  });

  it('opens the emergency path without calling the server', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await askOnline({ question: 'Help, my friend fell and is bleeding', lang: 'en' })).toEqual({ emergency: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns the labelled online answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ answer: 'Built in 1912.', model: 'gemini-3.8-flash', checkedAt: '2026-11-29T10:00:00.000Z' })));
    expect(await askOnline({ question: 'When was the hut built?', lang: 'en' })).toMatchObject({ answer: 'Built in 1912.', model: 'gemini-3.8-flash' });
  });
});
