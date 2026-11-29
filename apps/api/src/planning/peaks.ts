import type { Position } from '@wander/contracts';
import { bboxOf, distanceToLineM } from '@wander/regional';
import type { Fetch } from './providers.ts';

/**
 * Named summits in view of a route, for the companion's "which peak is that":
 * OpenStreetMap natural=peak with a name, up to 6 km from any stage. Asked
 * once when the tour is planned or saved and stored with it as `landmarks`
 * (the shape @wander/offline reads), so the answer works offline later.
 * A failure leaves the list out; the peaks among the places stay.
 */

export const VIEW_PEAKS_M = 6000;
/** More than this many would only crowd the map and the answer. */
const MAX_PEAKS = 250;

export interface StoredLandmark {
  id: string;
  kind: 'peak';
  label: string;
  position: [number, number];
  elevationM: number | null;
  evidenceId: string;
}

/** One bbox around all stages, padded by the view distance; peaks are few, so a large box is cheap. */
export function peaksQuery(lines: readonly Position[][], padM = VIEW_PEAKS_M): string {
  const [w, s, e, n] = bboxOf(lines.flat(), padM);
  const box = [s, w, n, e].map((value) => value.toFixed(5)).join(',');
  return `[out:json][timeout:20];node["natural"="peak"]["name"](${box});out tags qt;`;
}

/** OSM "ele" as written: "3418", "3418 m", "3 418,5". */
function elevation(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const value = Number.parseFloat(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(value) ? Math.round(value) : null;
}

/** Named peaks within `maxM` of a line, highest first, one per name. */
export function peaksNear(body: unknown, lines: readonly Position[][], evidenceId: string, maxM = VIEW_PEAKS_M): StoredLandmark[] {
  const elements = (body as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) return [];
  const found: StoredLandmark[] = [];
  for (const element of elements as { type?: string; id?: number; lat?: number; lon?: number; tags?: Record<string, string> }[]) {
    const name = element.tags?.['name']?.trim();
    if (element.type !== 'node' || !name || typeof element.lat !== 'number' || typeof element.lon !== 'number') continue;
    const position: [number, number] = [element.lon, element.lat];
    if (!lines.some((line) => line.length > 0 && distanceToLineM(position, line) <= maxM)) continue;
    found.push({ id: `peak-osm-${element.id}`, kind: 'peak', label: name, position, elevationM: elevation(element.tags?.['ele']), evidenceId });
  }
  const seen = new Set<string>();
  return found
    .sort((a, b) => (b.elevationM ?? 0) - (a.elevationM ?? 0))
    .filter((peak) => !seen.has(peak.label) && Boolean(seen.add(peak.label)))
    .slice(0, MAX_PEAKS);
}

/** Asks the servers in turn within the budget; null when none answered. */
export async function fetchViewPeaks(
  deps: { fetch: Fetch; timeoutMs: number },
  endpoints: readonly string[],
  lines: readonly Position[][],
  evidenceId: string,
): Promise<StoredLandmark[] | null> {
  if (!lines.some((line) => line.length > 0)) return null;
  const query = peaksQuery(lines);
  const budget = AbortSignal.timeout(deps.timeoutMs);
  for (const endpoint of endpoints) {
    if (budget.aborted) break;
    try {
      const response = await deps.fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': 'wander-hackathon-planner/0.1 (peaks)', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
        signal: budget,
      });
      if (!response.ok) continue;
      return peaksNear(await response.json(), lines, evidenceId);
    } catch {
      // next server
    }
  }
  return null;
}
