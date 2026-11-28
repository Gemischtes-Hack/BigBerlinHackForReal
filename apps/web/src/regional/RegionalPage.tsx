import { useEffect, useState } from 'react';
import './regional.css';

/** Server-side API; only public map and bulletin data passes through it. */
const API = '/api';

interface Coverage {
  stageId: string;
  fromM: number;
  toM: number;
  status: 'geprüft' | 'nicht geprüft';
  providerName: string | null;
  regionName: string | null;
  maxLevel: number | null;
  validLocal: string | null;
  sourceUrl: string | null;
  text: string;
}
interface Glacier { stageId: string; fromM: number; toM: number; osmId: string; name: string | null; lengthM: number; sourceUrl: string; text: string }
interface Hut {
  osmId: string;
  name: string;
  stageId: string;
  alongM: number;
  distanceM: number;
  detourM: number;
  detourBasis: string;
  elevationM: number | null;
  opening: { status: 'unbekannt' } | { status: 'laut Quelle'; value: string; source: string };
  contact: { phone: string | null; email: string | null };
  links: { label: string; url: string }[];
}
interface Layer { status: 'geprüft' | 'nicht geprüft'; provider: string; detail: string }
interface Regional {
  source: 'live' | 'recorded';
  recordedAt: string | null;
  fallbackReason: string | null;
  preset: { id: string; label: string; synthetic: boolean; timeZone: string };
  checkedAtLocal: string;
  avalanche: { providers: { providerName: string; status: string; detail: string | null; regionCount: number }[]; coverage: Coverage[] };
  glaciers: Layer & { intervals: Glacier[] };
  huts: Layer & { radiusM: number; cards: Hut[] };
}

const km = (m: number): string => `${(m / 1000).toFixed(1).replace('.', ',')} km`;
const span = (i: { stageId: string; fromM: number; toM: number }): string => `${i.stageId}, km ${km(i.fromM).replace(' km', '')}–${km(i.toM)}`;

export function RegionalPage() {
  const [presets, setPresets] = useState<{ id: string; label: string }[]>([]);
  const [preset, setPreset] = useState('stubai');
  const [source, setSource] = useState<'auto' | 'live' | 'recorded'>('auto');
  const [data, setData] = useState<Regional | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API}/regional/presets`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((list: unknown) => (Array.isArray(list) ? setPresets(list as { id: string; label: string }[]) : Promise.reject(new Error('unerwartete Antwort'))))
      .catch(() => setError('Regionen konnten nicht geladen werden.'));
  }, []);
  useEffect(() => {
    setData(null);
    setError(null);
    fetch(`${API}/regional/${preset}?source=${source}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData, (e: Error) => setError(`Regionale Daten nicht geladen (${e.message}).`));
  }, [preset, source]);

  return (
    <main className="regional">
      <header>
        <h1>Regionen</h1>
        <p className="regional-lead">Was sich entlang einer Route prüfen lässt: Lawinenbulletin, Gletscher und Hütten in der Nähe.</p>
        <div className="regional-controls">
          <label>
            <span>Route</span>
            <select value={preset} onChange={(e) => setPreset(e.target.value)}>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Quelle</span>
            <select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="auto">live, sonst Aufzeichnung</option>
              <option value="live">nur live</option>
              <option value="recorded">Aufzeichnung</option>
            </select>
          </label>
        </div>
      </header>
      {error !== null && <p role="alert">{error}</p>}
      {data === null && error === null && <p className="regional-loading" aria-live="polite">Daten werden abgefragt …</p>}
      {data !== null && (
        <>
          <p className="regional-meta">
            {data.preset.synthetic && <strong>Beispiellinie, nicht zur Navigation. </strong>}
            {data.source === 'recorded' ? `Aufzeichnung vom ${data.recordedAt ?? '?'}` : `Live abgefragt ${data.checkedAtLocal}`}
            {data.fallbackReason !== null && ` – ${data.fallbackReason}`}
          </p>

          <section aria-labelledby="h-av">
            <h2 id="h-av">Lawinenbulletin</h2>
            <ul className="regional-providers">
              {data.avalanche.providers.map((p) => (
                <li key={p.providerName}>{p.providerName}: {p.status === 'ok' ? `${p.regionCount} Regionen im Umfeld der Route` : `nicht erreichbar (${p.detail ?? ''})`}</li>
              ))}
            </ul>
            <ol>
              {data.avalanche.coverage.map((c) => (
                <li key={`${c.stageId}-${c.fromM}`} className={c.status === 'geprüft' ? (c.maxLevel !== null && c.maxLevel >= 3 ? 'hazard' : 'ok') : 'unchecked'}>
                  <span className="badge">{c.status === 'geprüft' ? `Stufe ${c.maxLevel ?? '?'}` : 'nicht geprüft'}</span> {span(c)} – {c.text}
                  {c.sourceUrl !== null && <small> Quelle: {c.sourceUrl}</small>}
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="h-gl">
            <h2 id="h-gl">Gletscher entlang der Route</h2>
            <p className="regional-layer">{data.glaciers.provider}: {data.glaciers.status} · {data.glaciers.detail}</p>
            {data.glaciers.status === 'geprüft' && data.glaciers.intervals.length === 0 && <p>Keine kartierte Gletscherfläche auf der Linie.</p>}
            <ol>
              {data.glaciers.intervals.map((g) => (
                <li key={`${g.osmId}-${g.fromM}`} className="caution">
                  <span className="badge">Gletscher</span> {span(g)} – {g.text} <a href={g.sourceUrl}>OSM</a>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="h-hut">
            <h2 id="h-hut">Hütten bis {km(data.huts.radiusM)} von der Route</h2>
            <p className="regional-layer">{data.huts.provider}: {data.huts.status}</p>
            {data.huts.status === 'geprüft' && data.huts.cards.length === 0 && <p>Keine Hütte im Umkreis kartiert.</p>}
            <ul className="regional-huts">
              {data.huts.cards.map((h) => (
                <li key={h.osmId}>
                  <h3>{h.name}{h.elevationM !== null && ` (${h.elevationM} m)`}</h3>
                  <p>Bei {h.stageId}, {km(h.alongM)} · Umweg mind. {km(h.detourM)} ({h.detourBasis})</p>
                  <p>Öffnung: {h.opening.status === 'unbekannt' ? <strong>unbekannt</strong> : `${h.opening.value} (${h.opening.source}, nicht bestätigt)`}</p>
                  {(h.contact.phone !== null || h.contact.email !== null) && <p>Kontakt: {[h.contact.phone, h.contact.email].filter(Boolean).join(' · ')}</p>}
                  <p>{h.links.map((l) => <a key={l.url} href={l.url} rel="noreferrer" target="_blank">{l.label} </a>)}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
