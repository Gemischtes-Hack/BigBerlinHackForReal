import type { ReactElement, SVGProps } from 'react';
import type { Poi, PoiKind } from '@wander/contracts';
import './poi.css';

/**
 * Places along the route: one small line icon per kind, a German label and
 * the facts the source states. Used by the map workspace, the planner map
 * legend and the offline tour screen, so a place reads the same everywhere.
 */

export const POI_LABEL: Record<PoiKind, string> = {
  hut: 'Hütte',
  shelter: 'Unterstand',
  water: 'Wasserstelle',
  spring: 'Quelle',
  peak: 'Gipfel',
  viewpoint: 'Aussichtspunkt',
  saddle: 'Sattel',
  toilet: 'Toilette',
  transport: 'Haltestelle',
  restaurant: 'Einkehr',
  campsite: 'Zeltplatz',
  parking: 'Parkplatz',
  shop: 'Laden',
  emergency_phone: 'Notruftelefon',
};

/** Lower comes first when markers would overlap on the map. */
export const POI_PRIORITY: Record<PoiKind, number> = {
  emergency_phone: 0,
  hut: 1,
  water: 2,
  spring: 3,
  shelter: 4,
  peak: 5,
  saddle: 6,
  transport: 7,
  restaurant: 8,
  viewpoint: 9,
  campsite: 10,
  toilet: 11,
  shop: 12,
  parking: 13,
};

const line = { stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none' } as const;

const PATHS: Record<PoiKind, ReactElement> = {
  hut: (
    <>
      <path d="M2.8 9.6 10 3.4l7.2 6.2" {...line} />
      <path d="M4.6 8.2V16.6h10.8V8.2" {...line} />
      <path d="M8.4 16.6v-4.2h3.2v4.2" {...line} />
    </>
  ),
  shelter: (
    <>
      <path d="M2.2 10.4 10 4.2l7.8 6.2" {...line} />
      <path d="M5 8.4v8.2M15 8.4v8.2M3.2 16.6h13.6" {...line} />
    </>
  ),
  water: <path d="M10 2.8c3 3.6 4.8 6.3 4.8 8.6a4.8 4.8 0 0 1-9.6 0c0-2.3 1.8-5 4.8-8.6Z" {...line} />,
  spring: (
    <>
      <path d="M10 2.6c2.2 2.6 3.4 4.5 3.4 6.1a3.4 3.4 0 0 1-6.8 0c0-1.6 1.2-3.5 3.4-6.1Z" {...line} />
      <path d="M2.6 16c1.5-1.1 3-1.1 4.4 0s3 1.1 4.4 0 3-1.1 4.4 0" {...line} />
    </>
  ),
  peak: (
    <>
      <path d="M1.8 16.6 7.8 5.4l3.4 6 2-3.2 5 8.4Z" {...line} />
      <path d="M6.3 8.2 7.8 9.4 9.2 8" {...line} />
    </>
  ),
  viewpoint: (
    <>
      <path d="M1.8 10s3-5.2 8.2-5.2 8.2 5.2 8.2 5.2-3 5.2-8.2 5.2S1.8 10 1.8 10Z" {...line} />
      <circle cx="10" cy="10" r="2.4" {...line} />
    </>
  ),
  saddle: (
    <>
      <path d="M1.8 6.4c3.4 0 4.6 5.6 8.2 5.6s4.8-5.6 8.2-5.6" {...line} />
      <path d="M3.6 16.2h12.8" {...line} />
    </>
  ),
  toilet: (
    <text x="10" y="13.9" textAnchor="middle" fontSize="9.2" fontWeight="700" fill="currentColor" fontFamily="inherit">
      WC
    </text>
  ),
  transport: (
    <>
      <rect x="4.2" y="2.8" width="11.6" height="12" rx="2.4" {...line} />
      <path d="M4.2 9.6h11.6M7 17.4l1-2.6M13 17.4l-1-2.6" {...line} />
      <circle cx="7.4" cy="12.2" r=".9" fill="currentColor" />
      <circle cx="12.6" cy="12.2" r=".9" fill="currentColor" />
    </>
  ),
  restaurant: (
    <>
      <path d="M5 2.8v4.6a2 2 0 0 0 2 2v7.8M9 2.8v4.6a2 2 0 0 1-2 2M7 2.8v4" {...line} />
      <path d="M14.6 17.2V2.8c-1.8 1.2-2.6 4-2.6 6.6 0 1.3.9 2 2.6 2" {...line} />
    </>
  ),
  campsite: (
    <>
      <path d="M2.4 16.8 10 3.6l7.6 13.2Z" {...line} />
      <path d="M10 16.8 7.6 12.4h4.8Z" {...line} />
    </>
  ),
  parking: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="3" {...line} />
      <path d="M8 14.2V6h2.8a2.5 2.5 0 0 1 0 5H8" {...line} />
    </>
  ),
  shop: (
    <>
      <path d="M4.4 7.2h11.2l-1 9.6H5.4Z" {...line} />
      <path d="M7.4 7.2V6a2.6 2.6 0 0 1 5.2 0v1.2" {...line} />
    </>
  ),
  emergency_phone: (
    <path
      d="M5.2 2.8h2.6l1.4 3.6-1.8 1.1a9 9 0 0 0 5 5l1.1-1.8 3.6 1.4v2.6a1.9 1.9 0 0 1-2 1.9A13.6 13.6 0 0 1 3.3 4.8a1.9 1.9 0 0 1 1.9-2Z"
      {...line}
    />
  ),
};

export function PoiIcon({ kind, size = 16, ...rest }: SVGProps<SVGSVGElement> & { kind: PoiKind; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...rest}>
      {PATHS[kind]}
    </svg>
  );
}

/** Name as the map gives it, else the kind. */
export const poiTitle = (poi: Pick<Poi, 'name' | 'kind'>): string => poi.name ?? POI_LABEL[poi.kind];

const kmFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** "km 2,4" along the stage. */
export const poiKm = (distanceM: number): string => `km ${kmFormat.format(distanceM / 1000)}`;

/** Straight-line distance from the route, honest about being a lower bound for the walk. */
export function offRouteText(offRouteM: number): string {
  if (offRouteM < 30) return 'direkt am Weg';
  return `${whole.format(Math.round(offRouteM / 10) * 10)} m neben der Route (Luftlinie)`;
}

/** Facts for a callout or list row. Only what the source states; gaps are named, not filled. */
export function poiFacts(poi: Poi): string[] {
  const facts: string[] = [];
  if (poi.name !== null) facts.push(POI_LABEL[poi.kind]);
  if (poi.elevationM !== null) facts.push(`${whole.format(poi.elevationM)} m`);
  const details = poi.details ?? {};
  if (poi.kind === 'water' || poi.kind === 'spring') {
    facts.push(details.drinkable === true ? 'Trinkwasser laut Karte' : details.drinkable === false ? 'kein Trinkwasser laut Karte' : 'Trinkbarkeit unbekannt');
  }
  if (details.openingHours) facts.push(`Öffnungszeiten laut Karte: ${details.openingHours}`);
  else if (poi.kind === 'hut' || poi.kind === 'restaurant') facts.push('Öffnungszeiten nicht geprüft');
  if (details.seasonal === true) facts.push('nur saisonal geöffnet');
  if (details.phone) facts.push(`Tel. ${details.phone}`);
  return facts;
}

/** A website the source gives, only as http(s). */
export function poiWebsite(poi: Poi): string | null {
  const website = poi.details?.website;
  if (!website) return null;
  const url = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  try {
    return new URL(url).protocol.startsWith('http') ? url : null;
  } catch {
    return null;
  }
}

export function PoiMarker({ poi, selected, compact, onClick }: { poi: Poi; selected: boolean; compact: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      className="poi-marker"
      data-kind={poi.kind}
      data-compact={compact || undefined}
      data-testid={`poi-marker-${poi.id}`}
      aria-pressed={selected}
      aria-label={`${poiTitle(poi)}${poi.name ? `, ${POI_LABEL[poi.kind]}` : ''}, ${poiKm(poi.distanceM)}`}
      title={poiTitle(poi)}
      onClick={onClick}
    >
      <PoiIcon kind={poi.kind} size={compact ? 13 : 15} />
    </button>
  );
}

/** What the map says about one place, in the callout. */
export function PoiReadout({ poi }: { poi: Poi }) {
  const website = poiWebsite(poi);
  return (
    <div className="poi-readout" data-testid="poi-readout">
      <p className="poi-readout-title">
        <PoiIcon kind={poi.kind} size={18} />
        <strong>{poiTitle(poi)}</strong>
      </p>
      <p className="poi-readout-where">
        {poiKm(poi.distanceM)} · {offRouteText(poi.offRouteM)}
      </p>
      {poiFacts(poi).map((fact) => (
        <p key={fact} className="poi-readout-fact">
          {fact}
        </p>
      ))}
      {website && (
        <p className="poi-readout-fact">
          <a href={website} target="_blank" rel="noreferrer noopener">
            Website
          </a>
        </p>
      )}
      <p className="poi-readout-source">Quelle: OpenStreetMap, nicht vor Ort geprüft</p>
    </div>
  );
}
