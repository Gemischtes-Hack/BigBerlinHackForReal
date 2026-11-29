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

const km = (m: number): string => `${(m / 1000).toFixed(1)} km`;
const checked = (status: string): string => (status === 'geprüft' ? 'checked' : status === 'nicht geprüft' ? 'not checked' : status);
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
      .then((list: unknown) => (Array.isArray(list) ? setPresets(list as { id: string; label: string }[]) : Promise.reject(new Error('unexpected response'))))
      .catch(() => setError('Could not load regions.'));
  }, []);
  useEffect(() => {
    setData(null);
    setError(null);
    fetch(`${API}/regional/${preset}?source=${source}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData, (e: Error) => setError(`Regional data not loaded (${e.message}).`));
  }, [preset, source]);

  return (
    <main className="regional">
      <header>
        <h1>Regions</h1>
        <p className="regional-lead">What can be checked along a route: avalanche bulletin, glaciers and nearby huts.</p>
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
            <span>Source</span>
            <select value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="auto">live, else recording</option>
              <option value="live">live only</option>
              <option value="recorded">recording</option>
            </select>
          </label>
        </div>
      </header>
      {error !== null && <p role="alert">{error}</p>}
      {data === null && error === null && <p className="regional-loading" aria-live="polite">Fetching data …</p>}
      {data !== null && (
        <>
          <p className="regional-meta">
            {data.preset.synthetic && <strong>Sample line, not for navigation. </strong>}
            {data.source === 'recorded' ? `Recorded ${data.recordedAt ?? '?'}` : `Fetched live ${data.checkedAtLocal}`}
            {data.fallbackReason !== null && ` – ${data.fallbackReason}`}
          </p>

          <section aria-labelledby="h-av">
            <h2 id="h-av">Avalanche bulletin</h2>
            <ul className="regional-providers">
              {data.avalanche.providers.map((p) => (
                <li key={p.providerName}>{p.providerName}: {p.status === 'ok' ? `${p.regionCount} regions around the route` : `unreachable (${p.detail ?? ''})`}</li>
              ))}
            </ul>
            <ol>
              {data.avalanche.coverage.map((c) => (
                <li key={`${c.stageId}-${c.fromM}`} className={c.status === 'geprüft' ? (c.maxLevel !== null && c.maxLevel >= 3 ? 'hazard' : 'ok') : 'unchecked'}>
                  <span className="badge">{c.status === 'geprüft' ? `Level ${c.maxLevel ?? '?'}` : 'not checked'}</span> {span(c)} – {c.text}
                  {c.sourceUrl !== null && <small> Source: {c.sourceUrl}</small>}
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="h-gl">
            <h2 id="h-gl">Glaciers along the route</h2>
            <p className="regional-layer">{data.glaciers.provider}: {checked(data.glaciers.status)} · {data.glaciers.detail}</p>
            {data.glaciers.status === 'geprüft' && data.glaciers.intervals.length === 0 && <p>No mapped glacier on the line.</p>}
            <ol>
              {data.glaciers.intervals.map((g) => (
                <li key={`${g.osmId}-${g.fromM}`} className="caution">
                  <span className="badge">Glacier</span> {span(g)} – {g.text} <a href={g.sourceUrl}>OSM</a>
                </li>
              ))}
            </ol>
          </section>

          <section aria-labelledby="h-hut">
            <h2 id="h-hut">Huts within {km(data.huts.radiusM)} of the route</h2>
            <p className="regional-layer">{data.huts.provider}: {checked(data.huts.status)}</p>
            {data.huts.status === 'geprüft' && data.huts.cards.length === 0 && <p>No hut mapped nearby.</p>}
            <ul className="regional-huts">
              {data.huts.cards.map((h) => (
                <li key={h.osmId}>
                  <h3>{h.name}{h.elevationM !== null && ` (${h.elevationM} m)`}</h3>
                  <p>At {h.stageId}, {km(h.alongM)} · detour at least {km(h.detourM)} ({h.detourBasis})</p>
                  <p>Opening: {h.opening.status === 'unbekannt' ? <strong>unknown</strong> : `${h.opening.value} (${h.opening.source}, not confirmed)`}</p>
                  {(h.contact.phone !== null || h.contact.email !== null) && <p>Contact: {[h.contact.phone, h.contact.email].filter(Boolean).join(' · ')}</p>}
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
