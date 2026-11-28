import { parseTour, toGeoJson } from '@wander/contracts';
import { PACK_PATHS, readMapDescriptor } from '../pack-documents.ts';
import { openTour, readPackJson } from '../client.ts';

export async function loadCompanionMap(tourId: string) {
  const row = await openTour(tourId);
  const active = row?.entry.active;
  if (!active || row?.health.state !== 'complete') return undefined;
  const rawDescriptor = await readPackJson(tourId, PACK_PATHS.map);
  const parsed = parseTour(await readPackJson(tourId, PACK_PATHS.tour));
  if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return undefined;
  return {
    tourId, tour: parsed.tour, version: active.manifest.packVersion, overlay: toGeoJson(parsed.tour),
    descriptor: rawDescriptor === undefined ? undefined : readMapDescriptor(rawDescriptor),
    attribution: [...new Set(active.manifest.assets.flatMap((asset) => asset.permissions.map((source) => source.attribution)))],
  };
}
