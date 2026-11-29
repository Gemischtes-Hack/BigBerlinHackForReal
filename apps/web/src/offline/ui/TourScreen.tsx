import { fieldHash } from './saved-tours.ts';
import type { TourSupplyResults, TripSummary } from '@wander/supplies';
import type { SeasonalOutlook } from '@wander/forecast';
import { SeasonalCard } from '../../forecast/SeasonalCard.tsx';
import { TripSupplies } from '../../supplies/TripSupplies.tsx';
import { BriefingPanel } from '../../briefing/BriefingPanel.tsx';
import type { Briefings } from '../../briefing/client.ts';
import { useState } from 'react';

import { hazardPassage, isEvidenceAvailable, parseTour, toGeoJson } from '@wander/contracts';
import type { Evidence, Stage, Tour, TourFeatureCollection, TourParseResult } from '@wander/contracts';
import { ageMs, attributions, freshnessOf, storedValuesUsable } from '@wander/offline';

import { ActionIcon } from '../SaveOffline.tsx';
import { openTour, readPackJson } from '../client.ts';
import { PACK_PATHS, readBulletin, readMapDescriptor } from '../pack-documents.ts';
import type { MapDescriptor, PackBulletin } from '../pack-documents.ts';
import { locate } from '../tour-distance.ts';
import { REASON_TEXT } from './Library.tsx';
import { MapPanel } from './LazyMapPanel.tsx';
import { Profile } from './Profile.tsx';
import { PoiSection } from './PoiSection.tsx';
import { formatAge, formatBytes, formatClock, formatInstant, formatKm, formatMetres, formatNumber, zoneAbbreviation } from './format.ts';
import { EVIDENCE_KIND_DE, EVIDENCE_PRODUCT_DE, HAZARD_CATEGORY_DE, evidenceStanding } from './labels.ts';
import { useNow, useOfflineValue, useOnline } from './useOffline.ts';

/** Source, model, product and every timestamp of one source, with its status judged against the device clock. */
function EvidenceLine({ evidence, timeZone, now, testId }: { evidence: Evidence; timeZone: string; now: Date; testId?: string }) {
  const standing = evidenceStanding(evidence, now);
  const checked = (
    <>
      <time dateTime={evidence.checkedAt}>{formatInstant(evidence.checkedAt, timeZone)}</time> ({formatAge(ageMs(evidence.checkedAt, now))})
    </>
  );
  return (
    <div className="evidence__meta" data-testid={testId} data-status={standing.status}>
      <p className="meta">
        <span className={`tag ${standing.label === 'checked' ? 'tag--ok' : 'tag--caution'}`}>{standing.label}</span> Source: {evidence.provider.name}
        {evidence.model ? ` · model ${evidence.model.name}` : ''} · {EVIDENCE_PRODUCT_DE[evidence.product]}
        {evidence.synthetic ? ' · made-up sample data' : ''}
      </p>
      {isEvidenceAvailable(evidence) ? (
        <p className="meta">
          Issued {formatInstant(evidence.issuedAt, timeZone)}. Valid {formatInstant(evidence.valid.from, timeZone)}
          {evidence.valid.until ? ` to ${formatInstant(evidence.valid.until, timeZone)}` : ', no expiry'}. Fetched {checked}.
        </p>
      ) : (
        <p className="meta">Fetch attempt {checked}.</p>
      )}
      {evidence.detail ? <p className="meta">{evidence.detail}</p> : null}
    </div>
  );
}

function range(values: number[], unit: string): string {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return low === high ? `${formatNumber(low)} ${unit}` : `${formatNumber(low)} to ${formatNumber(high)} ${unit}`;
}

/** Weather stored along one stage, per source. Samples without values stay visible as a gap. */
function StageWeather({ stage, tour, now }: { stage: Stage; tour: Tour; now: Date }) {
  const sourceIds = [...new Set(stage.profile.map((sample) => sample.weather.evidenceId))];
  return (
    <div className="evidence" data-testid={`weather-${stage.id}`}>
      {sourceIds.map((id) => {
        const evidence = tour.evidence.find((entry) => entry.id === id);
        const samples = stage.profile.filter((sample) => sample.weather.evidenceId === id);
        const values = samples.flatMap((sample) => (sample.weather.values ? [sample.weather.values] : []));
        const gusts = values.flatMap((value) => (value.windGustKmh === null ? [] : [value.windGustKmh]));
        const freezing = values.flatMap((value) => (value.freezingLevelM === null ? [] : [value.freezingLevelM]));
        return (
          <div key={id} className="evidence__source">
            {values.length === 0 ? (
              <p>
                <span className="tag tag--caution">not checked</span> Weather: no values are saved for this stage.
              </p>
            ) : (
              <p>
                Weather: {range(values.map((value) => value.temperatureC), '°C')} · wind up to {formatNumber(Math.max(...values.map((value) => value.windSpeedKmh)))} km/h
                {gusts.length > 0 ? `, gusts up to ${formatNumber(Math.max(...gusts))} km/h` : ''} · precipitation up to{' '}
                {formatNumber(Math.max(...values.map((value) => value.precipitationMmPerH)))} mm/h
                {freezing.length > 0 ? ` · freezing level ${range(freezing, 'm')}` : ''}
                {values.length < samples.length ? '. Values are missing for part of the stage.' : ''}
              </p>
            )}
            {evidence ? <EvidenceLine evidence={evidence} timeZone={tour.timeZone} now={now} /> : null}
          </div>
        );
      })}
    </div>
  );
}

function StageCard({ stage, index, tour, now }: { stage: Stage; index: number; tour: Tour; now: Date }) {
  const zone = zoneAbbreviation(stage.departureAt, tour.timeZone);
  return (
    <li className="card" data-testid={`stage-${stage.id}`}>
      <h3>
        Stage {index + 1}: {stage.name}
      </h3>
      <p className="meta">
        {formatKm(stage.distanceM)} · ↑ {formatMetres(stage.ascentM)} · ↓ {formatMetres(stage.descentM)} · {formatClock(stage.departureAt, tour.timeZone)} to{' '}
        {formatClock(stage.arrivalAt, tour.timeZone)} {zone}
      </p>
      {tour.hazards
        .filter((hazard) => hazard.stageId === stage.id)
        .map((hazard) => {
          const passage = hazardPassage(tour, hazard);
          return (
            <div key={hazard.id} className={`notice notice--${hazard.severity}`} data-testid={`hazard-${hazard.id}`}>
              <p>
                <span aria-hidden="true">⚠ </span>
                <strong>{hazard.title}</strong> ({HAZARD_CATEGORY_DE[hazard.category]}), {formatKm(hazard.fromM)} to {formatKm(hazard.toM)} into the stage.
              </p>
              {hazard.detail ? <p>{hazard.detail}</p> : null}
              <p className="meta">
                Planned passage {formatClock(passage.enterAt, tour.timeZone)} to {formatClock(passage.exitAt, tour.timeZone)} {zone}:{' '}
                {passage.active ? 'The hazard applies then.' : 'Per saved data, the hazard no longer applies then.'}
              </p>
            </div>
          );
        })}
      {tour.unassessed
        .filter((entry) => entry.stageId === stage.id)
        .map((entry) => (
          <p key={`${entry.evidenceId}-${entry.fromM}-${entry.categories.join(",")}`} className="notice notice--caution" data-testid={`unassessed-${stage.id}`}>
            <strong>Not checked:</strong> {entry.categories.map((category) => HAZARD_CATEGORY_DE[category]).join(', ')}. {entry.reason}
          </p>
        ))}
      <StageWeather stage={stage} tour={tour} now={now} />
    </li>
  );
}

function Bulletin({ bulletin, timeZone, now }: { bulletin: PackBulletin | undefined; timeZone: string; now: Date }) {
  if (!bulletin || bulletin.status !== 'ok' || !bulletin.valid) {
    return (
      <div className="card" data-status={bulletin?.status ?? 'not_checked'}>
        <p>
          <span className="tag tag--caution">not checked</span>{' '}
          {bulletin?.status === 'unsupported_region' ? 'The source issues no bulletin for this region.' : 'No avalanche bulletin is saved with this tour.'}
        </p>
        {bulletin?.detail ? <p className="meta">{bulletin.detail}</p> : null}
        {bulletin ? <p className="meta">Fetch attempt {formatInstant(bulletin.checkedAt, timeZone)}.</p> : null}
      </div>
    );
  }
  const stale = freshnessOf({ validFrom: bulletin.valid.from, validTo: bulletin.valid.until }, now) === 'stale';
  return (
    <div className="card" data-status={stale ? 'stale' : 'ok'}>
      <p>
        {bulletin.dangerLevel !== null ? <strong>Danger level {bulletin.dangerLevel}. </strong> : null}
        {bulletin.headline} ({bulletin.region})
      </p>
      <p className="meta">A regional bulletin is one input for your own judgement on the ground.</p>
      <p className="meta">
        <span className={`tag ${stale ? 'tag--caution' : 'tag--ok'}`}>{stale ? 'out of date' : 'checked'}</span> Source: {bulletin.provider.name}
        {bulletin.synthetic ? ' · made-up sample data' : ''}
      </p>
      <p className="meta">
        Issued {formatInstant(bulletin.issuedAt ?? undefined, timeZone)}. Valid {formatInstant(bulletin.valid.from, timeZone)} to{' '}
        {formatInstant(bulletin.valid.until, timeZone)}. Fetched <time dateTime={bulletin.checkedAt}>{formatInstant(bulletin.checkedAt, timeZone)}</time> (
        {formatAge(ageMs(bulletin.checkedAt, now))}).
      </p>
      {bulletin.detail ? <p className="meta">{bulletin.detail}</p> : null}
    </div>
  );
}

interface PackDocuments {
  parsed: TourParseResult;
  overlay: TourFeatureCollection | undefined;
  descriptor: MapDescriptor | undefined;
  bulletin: PackBulletin | undefined;
  supplies: { results: TourSupplyResults; trip: TripSummary } | undefined;
  seasonal: SeasonalOutlook | undefined;
  briefings: Briefings | undefined;
  /** Pack documents that are present but unreadable. */
  problems: string[];
}

async function readDocuments(tourId: string): Promise<PackDocuments> {
  const parsed = parseTour(await readPackJson(tourId, PACK_PATHS.tour));
  const problems: string[] = [];
  const optional = async <T,>(path: string, read: (input: unknown) => T): Promise<T | undefined> => {
    try {
      const raw = await readPackJson(tourId, path);
      return raw === undefined ? undefined : read(raw);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  };
  return {
    parsed,
    overlay: await optional(PACK_PATHS.route, (raw) => raw as TourFeatureCollection),
    descriptor: await optional(PACK_PATHS.map, readMapDescriptor),
    bulletin: await optional(PACK_PATHS.bulletin, readBulletin),
    supplies: await optional(PACK_PATHS.supplies, (raw) => raw as NonNullable<PackDocuments['supplies']>),
    seasonal: await optional(PACK_PATHS.seasonal, (raw) => raw as SeasonalOutlook),
    briefings: await optional(PACK_PATHS.briefing, (raw) => (raw as { briefings?: Briefings }).briefings),
    problems,
  };
}

/** One stored forecast point per stage and model (the one nearest mid-stage); the companion reads all of them. */
function stageSamples(tour: Tour): NonNullable<Tour['weatherSnapshots']> {
  const best = new Map<string, NonNullable<Tour['weatherSnapshots']>[number]>();
  for (const sample of tour.weatherSnapshots ?? []) {
    const mid = (tour.stages.find(({ id }) => id === sample.stageId)?.distanceM ?? 0) / 2;
    const key = `${sample.stageId}-${sample.evidenceId}`;
    const kept = best.get(key);
    if (!kept || Math.abs(sample.distanceM - mid) < Math.abs(kept.distanceM - mid)) best.set(key, sample);
  }
  return [...best.values()];
}

export function TourScreen({ tourId, fromMap = false }: { tourId: string; fromMap?: boolean }) {
  const online = useOnline();
  const now = useNow();
  const row = useOfflineValue(() => openTour(tourId), [tourId]);
  const packVersion = row.value?.entry.active?.manifest.packVersion;
  // Depends on the pack version: when an update is activated, the documents are read again.
  const documents = useOfflineValue(async () => (packVersion === undefined ? undefined : readDocuments(tourId)), [tourId, packVersion]);
  const [distanceM, setDistanceM] = useState(0);

  if (row.loading && !row.value) return <main className="page" aria-busy="true" />;
  const entry = row.value?.entry;
  const active = entry?.active;
  if (!entry || !active) {
    return (
      <main className="page">
        <p className="notice" role="status" data-testid="tour-missing">
          This tour is not saved on this device.
        </p>
        <a className="button" href="#/">
          To library
        </a>
      </main>
    );
  }

  const loaded = documents.value;
  const parsed = loaded?.parsed;
  const readable = parsed && (parsed.outcome === 'complete' || parsed.outcome === 'partial') ? parsed : undefined;
  const tour = readable?.tour;
  const transfer = entry.transfer;
  const sources = attributions(active.manifest);

  return (
    <main className="page page--tour" data-testid="tour" data-version={active.manifest.packVersion} data-evidence={parsed?.outcome ?? ''}>
      <header className="offline-tour-heading">
        <a className="back" href="#/">← My tours</a>
        <h2>{tour?.title ?? entry.title}</h2>
        <p className="meta" data-testid="tour-copy">
          <span className="tag tag--ok">Saved copy</span> <span className="tag">{online ? 'Device online' : 'Device offline'}</span> Data from{' '}
          <time dateTime={active.manifest.createdAt}>{formatInstant(active.manifest.createdAt)}</time> ({formatAge(ageMs(active.manifest.createdAt, now))})
        </p>
        <div className="actions">
          {readable && row.value?.health.state === 'complete' && <a className="button button--primary" href={fieldHash(tourId)}><ActionIcon kind="start" /> Start tour</a>}
          {fromMap && online && <a className="tour-offline-link" href={`#karte/${encodeURIComponent(tourId)}`}><ActionIcon kind="map" /> View live map</a>}
        </div>
      </header>

      {transfer?.state === 'failed' ? (
        <p className="notice notice--caution" role="status" data-testid="tour-transfer-incomplete">
          <strong>An update did not finish.</strong> {REASON_TEXT[transfer.reason ?? 'network']} You are seeing the complete version from{' '}
          {formatInstant(active.installedAt)}.
        </p>
      ) : null}
      {row.value?.health.state === 'damaged' ? (
        <p className="notice notice--hazard" role="alert">
          {row.value.health.missing.length} files of this tour are missing on the device. Parts of the view may stay empty.
        </p>
      ) : null}
      {documents.error ? (
        <p className="notice notice--hazard" role="alert" data-testid="tour-unreadable">
          The saved tour cannot be read: {documents.error}
        </p>
      ) : null}
      {parsed?.outcome === 'incompatible' ? (
        <p className="notice notice--hazard" role="alert" data-testid="tour-unreadable">
          {parsed.incompatibility.explanation}
        </p>
      ) : null}
      {parsed?.outcome === 'invalid' ? (
        <p className="notice notice--hazard" role="alert" data-testid="tour-unreadable">
          The saved tour does not match the tour format ({parsed.issues.length} issues, first: {parsed.issues[0]?.path} {parsed.issues[0]?.message}).
        </p>
      ) : null}
      {loaded?.problems.map((problem) => (
        <p key={problem} className="notice notice--caution" role="status">
          {problem}
        </p>
      ))}

      {tour && loaded && readable ? (
        <>
          {tour.synthetic ? (
            <p className="notice" data-testid="synthetic-notice">
              Synthetic example. Line, elevations, weather and huts are made up. Do not use for navigation.
            </p>
          ) : null}
          {readable.notices.map((notice) => (
            <p key={notice.code} className="notice" role="status">
              {notice.explanation}
            </p>
          ))}
          {loaded.descriptor ? (
            <>
              <MapPanel
                key={active.manifest.packVersion}
                tourId={tourId}
                tour={tour}
                overlay={loaded.overlay ?? toGeoJson(tour)}
                descriptor={loaded.descriptor}
                attribution={sources.map((source) => source.attribution)}
                marker={locate(tour, distanceM).position}
              />
              {loaded.descriptor.notice ? <p className="meta">{loaded.descriptor.notice}</p> : null}
            </>
          ) : (
            <p className="notice notice--caution" data-testid="map-absent">
              This saved tour has no offline map yet. Open it in the live map when you have signal and start the download.
            </p>
          )}

          {readable.outcome === 'partial' ? (
            <details className="offline-tour-gaps notice notice--caution" data-testid="gaps">
              <summary>Not everything could be checked</summary>
              <ul>
                {readable.gaps.map((gap) => (
                  <li key={gap.evidenceId}>
                    {EVIDENCE_KIND_DE[gap.kind]}, {gap.model?.name ?? gap.provider.name}: {gap.label}. {gap.detail}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          <section aria-labelledby="profile-heading">
            <h3 id="profile-heading">Elevation profile</h3>
            <Profile tour={tour} distanceM={distanceM} onDistance={setDistanceM} />
          </section>

          <section aria-labelledby="briefing-heading" data-testid="offline-briefing">
            <h3 id="briefing-heading">Briefing</h3>
            <BriefingPanel key={active.manifest.packVersion} tourId={tourId} tour={tour} stored={loaded.briefings} />
          </section>

          {loaded.seasonal && <SeasonalCard data={loaded.seasonal} />}
          {loaded.supplies && <TripSupplies key={active.manifest.packVersion} trip={loaded.supplies.trip} snapshot={loaded.supplies.results} />}
          <PoiSection tour={tour} onDistance={setDistanceM} />

          <section aria-labelledby="stages-heading">
            <h3 id="stages-heading">Stages and weather</h3>
            <p className="meta">All times in the route’s time zone ({tour.timeZone}).</p>
            <ol className="cards">
              {stageSamples(tour).map((sample) => {
                const source = tour.evidence.find(({ id }) => id === sample.evidenceId);
                const stage = tour.stages.find(({ id }) => id === sample.stageId);
                if (source && !storedValuesUsable(source, now)) {
                  return <p className="card" key={`${sample.stageId}-${sample.evidenceId}`}>
                    <strong>{stage?.name} · {source.model?.name ?? source.provider.name}</strong>{' '}
                    fetched {formatInstant(source.checkedAt, tour.timeZone)}. Values may only be stored for one hour. Update online.
                  </p>;
                }
                return <p className="card" key={`${sample.stageId}-${sample.evidenceId}`}>
                  <strong>{stage?.name} · weather sample</strong>{' '}
                  at km {formatNumber(sample.distanceM / 1000)} · {formatInstant(sample.at, tour.timeZone)} ·{' '}
                  {formatNumber(sample.temperatureC)} °C · {sample.windType === 'mean' ? 'mean wind' : source?.product === 'ensemble' ? 'gusts (ensemble median)' : 'gusts (single run)'} {formatNumber(sample.windKmh)} km/h
                  {sample.precipitationMmPerH !== null && ` · precipitation ${formatNumber(sample.precipitationMmPerH)} mm/h`}
                  {source && <><br />{source.model?.name ?? source.provider.name} · {evidenceStanding(source, now).label}</>}
                </p>;
              })}
              {tour.stages.map((stage, index) => (
                <StageCard key={stage.id} stage={stage} index={index} tour={tour} now={now} />
              ))}
            </ol>
          </section>

          <section aria-labelledby="bulletin-heading" data-testid="bulletin">
            <h3 id="bulletin-heading">Avalanche bulletin</h3>
            <Bulletin bulletin={loaded.bulletin} timeZone={tour.timeZone} now={now} />
          </section>

          <section aria-labelledby="daylight-heading" data-testid="daylight">
            <h3 id="daylight-heading">Daylight</h3>
            <div className="card">
              {tour.daylight.length === 0 ? (
                <p>
                  <span className="tag tag--caution">not checked</span> No daylight data is saved for this tour.
                </p>
              ) : (
                tour.daylight.map((day) => (
                  <p key={day.date}>
                    Sunrise {formatClock(day.sunriseAt, tour.timeZone)}, sunset {formatClock(day.sunsetAt, tour.timeZone)}{' '}
                    {zoneAbbreviation(day.sunriseAt, tour.timeZone)} on {day.date.split('-').reverse().join('/')}.
                  </p>
                ))
              )}
            </div>
          </section>

          <section aria-labelledby="kit-heading" data-testid="kit-food">
            <h3 id="kit-heading">Gear and food</h3>
            <ul className="card plain">
              {tour.kit.map((item) => (
                <li key={item.id}>
                  {item.label} ({item.necessity === 'required' ? 'required' : 'recommended'}){item.note ? `: ${item.note}` : ''}
                </li>
              ))}
              {tour.food.map((item) => (
                <li key={item.id}>
                  {item.label}
                  {item.type === 'carry'
                    ? item.amount
                      ? `: bring ${formatNumber(item.amount.value)} ${item.amount.unit === 'piece' ? '×' : item.amount.unit}`
                      : ': bring'
                    : `: ${item.availability === 'available' ? 'available' : item.availability === 'unavailable' ? 'not available' : 'unknown'}`}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="evidence-heading" data-testid="evidence">
            <h3 id="evidence-heading">Tour sources and their status</h3>
            <ul className="cards">
              {tour.evidence.map((evidence) => (
                <li key={evidence.id} className="card">
                  <p>
                    <strong>{EVIDENCE_KIND_DE[evidence.kind]}</strong>
                  </p>
                  <EvidenceLine evidence={evidence} timeZone={tour.timeZone} now={now} testId={`evidence-${evidence.id}`} />
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}

      <section aria-labelledby="sources-heading" data-testid="sources">
        <p className="meta">
          Saved <time dateTime={active.installedAt}>{formatInstant(active.installedAt)}</time> · {formatBytes(active.manifest.totalBytes)} · pack version {active.manifest.packVersion}
        </p>
        <h3 id="sources-heading">Offline rights of the saved data</h3>
        <ul className="sources">
          {sources.map((source) => (
            <li key={`${source.providerId}-${source.attribution}`}>
              {source.attribution} ({source.providerName}). Licence: {source.license}. Offline use permitted.
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
