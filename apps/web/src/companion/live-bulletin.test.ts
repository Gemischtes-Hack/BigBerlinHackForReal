import { readFileSync } from 'node:fs';
import { answer, plannedAt, readStored, stageView } from '@wander/offline/companion';
import { describe, expect, it } from 'vitest';
import { keschForCompanion, type KeschDocument } from './kesch.ts';
import { routeRegionIds, withLiveBulletin, type LiveBulletins } from './live-bulletin.ts';

const raw = JSON.parse(
  readFileSync(new URL('../../public/examples/kesch-trek.tour.json', import.meta.url), 'utf8'),
) as KeschDocument;

const bulletin = (regionId: string, regionName: string, level: string, validUntil = '2026-11-30T16:00:00Z') => ({
  regionId,
  regionName,
  bulletinId: `b-${regionId}`,
  publicationTime: '2026-11-29T16:00:00Z',
  validFrom: '2026-11-29T16:00:00Z',
  validUntil,
  dangerRatings: [{ mainValue: level, validTimePeriod: 'all_day', customData: { CH: { subdivision: 'plus' } } }],
  problems: [{ type: 'wind_slab', rating: level, elevation: { lowerBound: '2200' }, aspects: ['N'], comment: 'Neuer Triebschnee.' }],
});
const live = (bulletins: LiveBulletins['bulletins']): LiveBulletins => ({
  providerName: 'WSL-Institut für Schnee- und Lawinenforschung SLF',
  sourceUrl: 'https://aws.slf.ch/api/bulletin/caaml/de/geojson',
  checkedAt: '2026-11-29T17:05:00Z',
  bulletins,
});

describe('live SLF bulletin for the Kesch-Trek', () => {
  it('asks for the four warning regions the route crosses', () => {
    expect(routeRegionIds(raw)).toEqual(['CH-7123', 'CH-5123', 'CH-7113', 'CH-5231']);
  });

  it('the companion answers with the newer bulletin, its issue time and when it was fetched', () => {
    const doc = withLiveBulletin(raw, live([bulletin('CH-7123', 'Sur Tasna', 'moderate'), bulletin('CH-5123', 'Davos', 'high')]));
    const stored = readStored({ document: keschForCompanion(doc), savedAt: raw.generatedAt });
    if (stored.state !== 'ready') throw new Error('does not read');
    const view = stageView(stored.tour, stored.extras, 1);
    const situation = { now: plannedAt(stored.tour, 1, 2000), location: null, lang: 'en' as const, manualKm: 2, savedAt: raw.generatedAt };
    const reply = answer({ befehl: 'wetter', wann: 'lawinen' }, view.tour, situation, view.extras);
    const text = [reply.title, ...reply.lines, ...(reply.gaps ?? [])].join('\n');
    expect(text).toMatch(/level 4 high/);
    expect(text).toMatch(/issued 29\/11|issued 29\.11/);
    expect(text).not.toMatch(/expired/);
    const evidence = (doc as unknown as { evidence: { id: string; checkedAt: string; issuedAt: string }[] }).evidence.find((e) => e.id === 'ev-slf');
    expect(evidence).toMatchObject({ checkedAt: '2026-11-29T17:05:00Z', issuedAt: '2026-11-29T16:00:00Z' });
  });

  it('keeps the stored bulletin when nothing newer came (offline, failure, older answer)', () => {
    expect(withLiveBulletin(raw, null)).toBe(raw);
    expect(withLiveBulletin(raw, live([]))).toBe(raw);
    expect(withLiveBulletin(raw, live([bulletin('CH-7123', 'Sur Tasna', 'low', '2026-11-20T16:00:00Z')]))).toBe(raw);
    expect(withLiveBulletin(raw, live([bulletin('CH-9999', 'Elsewhere', 'high')]))).toBe(raw);
  });
});
