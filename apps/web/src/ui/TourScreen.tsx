import { useState } from 'react';

import { ageMs, attributions, freshnessOf, packBytes } from '@wander/offline';
import type { Freshness } from '@wander/offline';

import { openTour, readPackJson } from '../offline/client.ts';
import { parseMapDescriptor, parseTour } from '../offline/provisional-tour.ts';
import type { Evidence, ProvisionalTour, Stage } from '../offline/provisional-tour.ts';
import { positionAt } from '../offline/tour-geometry.ts';
import { REASON_TEXT } from './Library.tsx';
import { MapPanel } from './MapPanel.tsx';
import { Profile } from './Profile.tsx';
import { formatAge, formatBytes, formatClock, formatInstant, formatKm, formatMetres, zoneAbbreviation } from './format.ts';
import { useNow, useOfflineValue, useOnline } from './useOffline.ts';

const FRESHNESS_TEXT: Record<Freshness, string> = {
  current: 'gültig',
  stale: 'veraltet',
  upcoming: 'noch nicht gültig',
  unknown: 'Gültigkeit unbekannt',
};

/** Source, model and every timestamp of one piece of evidence, with its validity judged against the device clock. */
function EvidenceMeta({ evidence, timeZone, now }: { evidence: Evidence; timeZone: string; now: Date }) {
  const freshness = freshnessOf(evidence, now);
  return (
    <div className="evidence__meta" data-testid={`evidence-${evidence.id}`} data-status={evidence.status} data-freshness={freshness}>
      <p className="meta">
        Quelle: {evidence.provider}
        {evidence.model ? ` · Modell ${evidence.model}` : ''}
      </p>
      {evidence.status === 'ok' ? (
        <p className="meta">
          <span className={`tag ${freshness === 'current' ? 'tag--ok' : 'tag--caution'}`}>{FRESHNESS_TEXT[freshness]}</span>{' '}
          {evidence.validFrom || evidence.validTo ? `Gültig ${formatInstant(evidence.validFrom, timeZone)} bis ${formatInstant(evidence.validTo, timeZone)}. ` : ''}
          {evidence.issuedAt ? `Ausgegeben ${formatInstant(evidence.issuedAt, timeZone)}. ` : ''}
          Abgerufen <time dateTime={evidence.retrievedAt}>{formatInstant(evidence.retrievedAt, timeZone)}</time> ({formatAge(ageMs(evidence.retrievedAt, now))}).
        </p>
      ) : (
        <p className="meta">
          Abrufversuch <time dateTime={evidence.retrievedAt}>{formatInstant(evidence.retrievedAt, timeZone)}</time> ({formatAge(ageMs(evidence.retrievedAt, now))}).
        </p>
      )}
    </div>
  );
}

function Weather({ evidence, timeZone, now }: { evidence: Evidence | undefined; timeZone: string; now: Date }) {
  if (!evidence) {
    return <p className="evidence">Wetter: nicht geprüft. Für diese Etappe wurde kein Wetter gespeichert.</p>;
  }
  if (evidence.status !== 'ok') {
    return (
      <div className="evidence">
        <p>
          <span className="tag tag--caution">nicht geprüft</span>{' '}
          {evidence.status === 'unsupported-region'
            ? 'Wetter: Die Quelle deckt diese Region nicht ab.'
            : 'Wetter: nicht verfügbar. Die Quelle hat beim Speichern nicht geantwortet.'}
        </p>
        <EvidenceMeta evidence={evidence} timeZone={timeZone} now={now} />
      </div>
    );
  }
  const v = evidence.values ?? {};
  const parts = [
    v.temperatureC !== undefined ? `${v.temperatureC} °C` : undefined,
    v.windKmh !== undefined ? `Wind ${v.windKmh} km/h${v.gustKmh !== undefined ? `, Böen ${v.gustKmh} km/h` : ''}` : undefined,
    v.precipitationMm !== undefined ? `Niederschlag ${v.precipitationMm} mm` : undefined,
    v.freezingLevelM !== undefined ? `Nullgradgrenze ${formatMetres(v.freezingLevelM)}` : undefined,
  ].filter(Boolean);
  return (
    <div className="evidence">
      <p>
        Wetter: {evidence.summary ? `${evidence.summary}. ` : ''}
        {parts.join(' · ')}
      </p>
      <EvidenceMeta evidence={evidence} timeZone={timeZone} now={now} />
    </div>
  );
}

function StageCard({ stage, index, tour, now }: { stage: Stage; index: number; tour: ProvisionalTour; now: Date }) {
  const weather = tour.evidence.find((item) => item.kind === 'weather' && item.stageId === stage.id);
  return (
    <li className="card" data-testid={`stage-${stage.id}`}>
      <h3>
        Etappe {index + 1}: {stage.name}
      </h3>
      <p className="meta">
        {formatKm(stage.distanceM)} · ↑ {formatMetres(stage.ascentM)} · ↓ {formatMetres(stage.descentM)} · {formatClock(stage.startsAt, tour.timeZone)} bis{' '}
        {formatClock(stage.endsAt, tour.timeZone)} {zoneAbbreviation(stage.startsAt, tour.timeZone)}
      </p>
      {stage.hazards.map((hazard) => (
        <p key={hazard.id} className={`notice notice--${hazard.severity}`} data-testid={`hazard-${hazard.id}`}>
          <span aria-hidden="true">⚠ </span>
          <strong>{hazard.label}</strong> zwischen {formatKm(hazard.fromM)} und {formatKm(hazard.toM)} der Etappe, erwartet{' '}
          {formatClock(hazard.from, tour.timeZone)} bis {formatClock(hazard.to, tour.timeZone)} {zoneAbbreviation(hazard.from, tour.timeZone)}.
        </p>
      ))}
      <Weather evidence={weather} timeZone={tour.timeZone} now={now} />
    </li>
  );
}

interface LoadedTour {
  tour: ProvisionalTour;
  descriptor: ReturnType<typeof parseMapDescriptor> | undefined;
}

export function TourScreen({ tourId }: { tourId: string }) {
  const online = useOnline();
  const now = useNow();
  const row = useOfflineValue(() => openTour(tourId), [tourId]);
  const version = row.value?.entry.active?.manifest.version;
  // Keyed by version: when an update is activated, the documents are read again.
  const documents = useOfflineValue<LoadedTour | undefined>(async () => {
    if (!version) return undefined;
    const tour = parseTour(await readPackJson(tourId, 'tour.json'));
    let descriptor: LoadedTour['descriptor'];
    try {
      descriptor = parseMapDescriptor(await readPackJson(tourId, 'map.json'));
    } catch {
      descriptor = undefined;
    }
    return { tour, descriptor };
  }, [tourId, version]);
  const [distanceM, setDistanceM] = useState(0);

  if (row.loading && !row.value) return <main className="page" aria-busy="true" />;
  const entry = row.value?.entry;
  const active = entry?.active;
  if (!entry || !active) {
    return (
      <main className="page">
        <p className="notice" role="status" data-testid="tour-missing">
          Diese Tour ist auf diesem Gerät nicht gespeichert.
        </p>
        <a className="button" href="#/">
          Zur Bibliothek
        </a>
      </main>
    );
  }

  const loaded = documents.value;
  const transfer = entry.transfer;
  const sources = attributions(active.manifest);
  const bulletin = loaded?.tour.evidence.find((item) => item.kind === 'avalanche-bulletin');
  const daylight = loaded?.tour.evidence.find((item) => item.kind === 'daylight');
  const marker = loaded ? positionAt(loaded.tour, distanceM).lonLat : undefined;

  return (
    <main className="page page--tour" data-testid="tour" data-version={active.manifest.version}>
      <a className="back" href="#/">
        ← Bibliothek
      </a>
      <h2>{active.manifest.title}</h2>
      <p className="meta" data-testid="tour-copy">
        <span className="tag tag--ok">Gespeicherte Kopie</span> <span className="tag">{online ? 'Gerät online' : 'Gerät offline'}</span> Gespeichert{' '}
        <time dateTime={active.installedAt}>{formatInstant(active.installedAt)}</time> · Datenstand{' '}
        <time dateTime={active.manifest.createdAt}>{formatInstant(active.manifest.createdAt)}</time> ({formatAge(ageMs(active.manifest.createdAt, now))}) ·{' '}
        {formatBytes(packBytes(active.manifest))} · Version {active.manifest.version}
      </p>

      {transfer?.state === 'failed' ? (
        <p className="notice notice--caution" role="status" data-testid="tour-transfer-incomplete">
          <strong>Eine Aktualisierung blieb unvollständig.</strong> {REASON_TEXT[transfer.reason ?? 'network']} Sie sehen die vollständige Version vom{' '}
          {formatInstant(active.installedAt)}.
        </p>
      ) : null}
      {row.value?.health.state === 'damaged' ? (
        <p className="notice notice--hazard" role="alert">
          {row.value.health.missing.length} Dateien dieser Tour fehlen auf dem Gerät. Teile der Ansicht können leer bleiben.
        </p>
      ) : null}
      {documents.error ? (
        <p className="notice notice--hazard" role="alert" data-testid="tour-unreadable">
          {documents.error}
        </p>
      ) : null}

      {loaded ? (
        <>
          {loaded.tour.synthetic ? (
            <p className="notice" data-testid="synthetic-notice">
              {loaded.tour.notice ?? 'Synthetisches Beispiel. Nicht zur Navigation verwenden.'}
            </p>
          ) : null}

          {loaded.descriptor ? (
            <MapPanel
              key={active.manifest.version}
              tourId={tourId}
              tour={loaded.tour}
              descriptor={loaded.descriptor}
              attribution={sources.map((source) => source.attribution)}
              marker={marker}
            />
          ) : (
            <p className="notice notice--caution">Dieses Paket enthält keine Karte.</p>
          )}

          <section aria-labelledby="profile-heading">
            <h3 id="profile-heading">Höhenprofil</h3>
            <Profile tour={loaded.tour} distanceM={distanceM} onDistance={setDistanceM} />
          </section>

          <section aria-labelledby="stages-heading">
            <h3 id="stages-heading">Etappen und Wetter</h3>
            <p className="meta">Alle Zeiten in der Zeitzone der Route ({loaded.tour.timeZone}).</p>
            <ol className="cards">
              {loaded.tour.stages.map((stage, index) => (
                <StageCard key={stage.id} stage={stage} index={index} tour={loaded.tour} now={now} />
              ))}
            </ol>
          </section>

          <section aria-labelledby="bulletin-heading" data-testid="bulletin">
            <h3 id="bulletin-heading">Lawinenbulletin</h3>
            {bulletin?.status === 'ok' ? (
              <div className="card">
                <p>
                  {bulletin.values?.dangerLevel !== undefined ? <strong>Gefahrenstufe {bulletin.values.dangerLevel}. </strong> : null}
                  {bulletin.summary}
                </p>
                <p className="meta">Ein regionales Bulletin ist eine Eingabe für die eigene Beurteilung im Gelände.</p>
                <EvidenceMeta evidence={bulletin} timeZone={loaded.tour.timeZone} now={now} />
              </div>
            ) : (
              <div className="card">
                <p>
                  <span className="tag tag--caution">nicht geprüft</span>{' '}
                  {bulletin?.status === 'unsupported-region' ? 'Für diese Region gibt es kein Bulletin der Quelle.' : 'Kein Bulletin gespeichert.'}
                </p>
                {bulletin ? <EvidenceMeta evidence={bulletin} timeZone={loaded.tour.timeZone} now={now} /> : null}
              </div>
            )}
          </section>

          {daylight?.status === 'ok' && daylight.values?.sunrise && daylight.values.sunset ? (
            <section aria-labelledby="daylight-heading" data-testid="daylight">
              <h3 id="daylight-heading">Tageslicht</h3>
              <div className="card">
                <p>
                  Sonnenaufgang {formatClock(daylight.values.sunrise, loaded.tour.timeZone)}, Sonnenuntergang {formatClock(daylight.values.sunset, loaded.tour.timeZone)}{' '}
                  {zoneAbbreviation(daylight.values.sunrise, loaded.tour.timeZone)} am Tourtag.
                </p>
                <EvidenceMeta evidence={daylight} timeZone={loaded.tour.timeZone} now={now} />
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      <section aria-labelledby="sources-heading" data-testid="sources">
        <h3 id="sources-heading">Quellen und Offline-Rechte</h3>
        <ul className="sources">
          {sources.map((source) => (
            <li key={source.provider}>
              {source.attribution}. Lizenz {source.license},{' '}
              {source.offlineUse === 'redistributable' ? 'Weitergabe und Offline-Nutzung erlaubt' : 'Zwischenspeichern auf dem Gerät erlaubt'}.
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
