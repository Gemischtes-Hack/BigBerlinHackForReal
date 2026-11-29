// field-companion: the floating ask on the map
import { MapAsk } from './companion/ui/MapAsk.tsx';
import type { RouteBulletinSummary } from '@wander/regional';
import { FORECAST_HORIZON_DAYS, type SeasonalOutlook } from '@wander/forecast';
import { SeasonalCard } from './forecast/SeasonalCard.tsx';
import { MAX_DEPARTURE_SHIFT_MIN, type Tour, type TourSettings } from '@wander/contracts';
import { fieldHash } from './offline/ui/saved-tours.ts';
import { isAccountRoute, openAccountTour, saveAccountTour, updateTourSettings } from './planning/client.ts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Tour as ContractTour } from '@wander/contracts';
import { applyVerdict, fetchStart, forecastTourView } from './forecast/overlay.ts';
import { openTour } from './offline/client.ts';
import { OfflineApp } from './offline/ui/OfflineApp.tsx';
import { ActionIcon, DownloadAction, DownloadedMapBadge, SaveTourButton } from './offline/SaveOffline.tsx';
import { LoadingIndicator, useStartNotice } from './ui/Notifications.tsx';
import { SuppliesButton } from './supplies/SuppliesDialog.tsx';
import { BriefingButton } from './briefing/BriefingPanel.tsx';
import { ShareButton } from './share/SharePanel.tsx';
import { tripFromTour } from './supplies/trip.ts';
import { ForecastPanel, type ForecastState } from './panels/ForecastPanel.tsx';
import { MapView } from './map/MapView.tsx';
import type { Insets } from './map/surface.ts';
import { DisplayControls } from './panels/DisplayControls.tsx';
import { ElevationProfile } from './panels/ElevationProfile.tsx';
import { Sheet, type SheetPosition } from './panels/Sheet.tsx';
import { EvidenceNote, HazardList, Metrics, StageSwitcher, TourHeader } from './panels/StagePanels.tsx';
import { PoiList } from './panels/PoiList.tsx';
import { SelectionProvider, useSelection } from './state/SelectionProvider.tsx';
import { rememberActiveTour, rememberFieldTour, rememberPlannedTour, rememberPlannedTrip, latestPlannedTour, plannedTour, plannedTrip } from './tour/planned.ts';
import { isExampleName, loadExampleTour, readTour, type TourProblem } from './tour/source.ts';
import { COMPACT_QUERY, useMediaQuery, usePreferences } from './ui/hooks.ts';
import { canUseWebGL } from './map/webgl.ts';
import { MAP_CREDITS } from './map/credits.ts';

const EDGE_WIDE = 24;
const EDGE_COMPACT = 12;
const GAP = 12;
const ZOOM_CONTROL_WIDTH = 52;
const TOOLBAR_HEIGHT = 52;

interface Box {
  width: number;
  height: number;
  /** Distance from the top of the viewport to the lower edge. */
  bottom: number;
}

function useBox(ref: RefObject<HTMLElement | null>, active: boolean): Box {
  const [box, setBox] = useState<Box>({ width: 0, height: 0, bottom: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !active) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height), bottom: Math.round(rect.bottom - (element.offsetParent?.getBoundingClientRect().top ?? 0)) };
      setBox((previous) =>
        previous.width === next.width && previous.height === next.height && previous.bottom === next.bottom ? previous : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref, active]);
  return box;
}

/** `ask` (field companion) may fold the phone sheet so its answer has map to show. */
function Workspace({ forecast, action, status, ask }: { forecast: ReactNode; action?: ReactNode; status?: ReactNode; ask?: (sheet: { fold(): void }) => ReactNode }) {
  const preferences = usePreferences();
  const compact = useMediaQuery(COMPACT_QUERY);
  const { dispatch } = useSelection();
  const [sheetPosition, setSheetPosition] = useState<SheetPosition>('metrics');
  const [sheetHeight, setSheetHeight] = useState(0);
  const [webgl] = useState(canUseWebGL);

  const topRef = useRef<HTMLDivElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const top = useBox(topRef, true);
  const inspector = useBox(inspectorRef, !compact);
  const profile = useBox(profileRef, !compact);

  // The space the panels leave free. The map fits the route into it and keeps
  // attribution and controls out from under the panels.
  const toolbarTop = top.bottom + GAP;
  const insets = useMemo<Insets>(
    () =>
      compact
        ? // The zoom buttons sit at the right edge of the free space; keep the route beside them.
          { top: toolbarTop + TOOLBAR_HEIGHT, right: EDGE_COMPACT + (webgl ? ZOOM_CONTROL_WIDTH : 0), bottom: sheetHeight, left: EDGE_COMPACT }
        : {
            top: Math.max(EDGE_WIDE + TOOLBAR_HEIGHT, toolbarTop),
            right: EDGE_WIDE + (webgl ? ZOOM_CONTROL_WIDTH : 0),
            bottom: profile.height + EDGE_WIDE + GAP,
            left: inspector.width + EDGE_WIDE + GAP,
          },
    [compact, webgl, toolbarTop, sheetHeight, profile.height, inspector.width],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) dispatch({ type: 'clear' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch]);

  const onSheetHeight = useCallback((height: number) => setSheetHeight(height), []);

  const insetStyle = {
    '--map-toolbar-top': `${toolbarTop}px`,
    '--inspector-top': `${toolbarTop}px`,
    '--inset-top': `${insets.top}px`,
    '--inset-right': `${insets.right}px`,
    '--inset-bottom': `${insets.bottom}px`,
    '--inset-left': `${insets.left}px`,
  } as React.CSSProperties;

  return (
    <div className="app" data-layout={compact ? 'compact' : 'wide'} style={insetStyle}>
      <MapView insets={insets} theme={preferences.theme} basemap={preferences.basemap}
        layerControl={webgl ? <DisplayControls preferences={preferences} mapHasLayers compact={compact} /> : undefined} />

      <div className="top-bar" ref={topRef}>
        <TourHeader action={action} status={status} compact={compact} />
      </div>

      {compact ? (
        <Sheet position={sheetPosition} onPositionChange={setSheetPosition} onHeight={onSheetHeight} summary={<StageSwitcher />}>
          {forecast}
          <Metrics />
          <ElevationProfile chartHeight={72} />
          <HazardList />
          <PoiList />
          <EvidenceNote mapSources={webgl ? MAP_CREDITS : null} />
        </Sheet>
      ) : (
        <>
          <aside className="inspector panel" ref={inspectorRef} aria-label="Stage">
            <StageSwitcher />
            {forecast}
            <Metrics />
            <HazardList />
            <PoiList />
            <EvidenceNote mapSources={webgl ? MAP_CREDITS : null} />
          </aside>
          <div className="profile-card panel" ref={profileRef}>
            <ElevationProfile chartHeight={96} />
          </div>
        </>
      )}
      {ask?.({ fold: () => setSheetPosition('collapsed') })}
    </div>
  );
}

/** Shown instead of the workspace when a tour document cannot be read. */
function TourProblemScreen({ problem }: { problem: TourProblem }) {
  usePreferences();
  return (
    <main className="problem" data-testid="tour-problem" data-kind={problem.kind}>
      <div className="panel problem-card" role="alert">
        <h1>This tour cannot be opened</h1>
        <p>{problem.explanation}</p>
        <ul>
          {problem.details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      </div>
    </main>
  );
}

/** Asks the API for the start verdict at the shifted departure; keeps the last answer while the next one loads. */
function useStartForecast(enabled: boolean, shiftMin: number, tour?: ContractTour): ForecastState {
  const [state, setState] = useState<ForecastState>({ status: 'loading', data: null });
  const source = useRef(tour);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const sameRoute = source.current === tour;
    source.current = tour;
    setState((previous) => ({ status: 'loading', data: sameRoute ? previous.data : null }));
    const timer = window.setTimeout(() => {
      fetchStart(shiftMin, controller.signal, tour)
        .then((data) => { if (!controller.signal.aborted) setState({ status: 'ready', data }); })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setState({
            status: 'unavailable',
            data: null,
            reason: `Forecast service unreachable (${String(error)}). ${tour ? 'The map shows the route without weather.' : 'The map shows the sample data.'}`,
          });
        });
    }, 150);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [enabled, shiftMin, tour]);
  return source.current === tour ? state : { status: 'loading', data: null };
}

/**
 * The map workspace. `tourId` opens a planned tour from this browser; without
 * it the last planned tour opens, else the shared example (`?example=…` picks
 * another fixture, `?forecast=1` adds the start check to the example).
 */
/** The bundled Kesch-Trek's id on the trail (`#/unterwegs/kesch`). */
const BUNDLED_KESCH = 'kesch';

export function App({ tourId }: { tourId?: string | undefined }) {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const cached = useMemo(() => (tourId ? plannedTour(tourId) : params.get('example') === null ? latestPlannedTour() : undefined), [tourId, params]);
  const [remote, setRemote] = useState<Tour | undefined>();
  const [routeError, setRouteError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const planned = remote ?? cached;
  /** Start moved on the map, in minutes from the start the loaded tour has. */
  const [shiftMin, setShiftMin] = useState(0);
  /** The account's start shift and stage; the loaded tour already starts at the shifted time. */
  const [settings, setSettings] = useState<TourSettings>();
  const plannedRef = useRef(planned);
  plannedRef.current = planned;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** The start shift the account holds, as far as this page knows. */
  const accountShift = useRef<number | null>(null);
  // Read again when the page comes back into view, so a change made on another device shows up.
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    if (!tourId || !isAccountRoute(tourId)) return;
    const back = () => { if (document.visibilityState === 'visible' && navigator.onLine) setVisits((count) => count + 1); };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [tourId]);
  useEffect(() => { if (tourId) rememberActiveTour(tourId); }, [tourId]);
  // the share sheet and the tab use the shown tour's name
  useEffect(() => {
    if (!planned?.title) return;
    document.title = `Wander · ${planned.title}`;
    return () => { document.title = 'Wander'; };
  }, [planned?.title]);
  // the bundled Kesch-Trek (`#karte/kesch`) opens from the app shell's copy, as on the trail
  useEffect(() => {
    if (tourId !== BUNDLED_KESCH) return;
    const controller = new AbortController();
    void fetch('/examples/kesch-trek.tour.json', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const tour = (await response.json()) as Tour;
        if (!controller.signal.aborted) setRemote(tour);
      })
      .catch((error: Error) => { if (!controller.signal.aborted) setRouteError(error.message); });
    return () => controller.abort();
  }, [tourId]);
  useEffect(() => {
    if (!tourId || !isAccountRoute(tourId)) return;
    const controller = new AbortController();
    void openAccountTour(tourId, controller.signal).then(({ tour, trip, savedAt, settings: stored }) => {
      if (controller.signal.aborted) return;
      setSaved(Boolean(savedAt));
      rememberPlannedTrip(tour.id, trip);
      const known = settingsRef.current;
      const current = plannedRef.current;
      const moved = !current || tour.stages.some((stage, index) => stage.departureAt !== current.stages[index]?.departureAt);
      if (known?.updatedAt === stored.updatedAt && current) return;
      setSettings(stored);
      accountShift.current = stored.departureShiftMin;
      if (moved) {
        rememberPlannedTour(tour);
        setRemote(tour);
        setShiftMin(0);
      }
    }).catch(async (error: Error) => {
      if (plannedRef.current && visits > 0) return;
      const pack = await openTour(tourId).catch(() => undefined);
      if (controller.signal.aborted) return;
      if (pack?.entry.active) setOfflineFallback(true);
      else setRouteError(error.message);
    });
    return () => controller.abort();
  }, [tourId, cached, visits]);
  const [enriched, setEnriched] = useState<Tour>();
  const [regional, setRegional] = useState<RouteBulletinSummary>();
  const [checkingTerrain, setCheckingTerrain] = useState(false);
  const [terrainComplete, setTerrainComplete] = useState(false);
  useEffect(() => {
    if (!planned || !isAccountRoute(planned.id)) return;
    const controller = new AbortController();
    setCheckingTerrain(true);
    setTerrainComplete(false);
    const post = (path: string) => fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tour: planned }),
      signal: controller.signal,
    }).then(async (response) => { if (response.ok) return response.json() as Promise<unknown>; });
    void post('/api/planning/enrich').then((body) => {
      if (!controller.signal.aborted && body) setEnriched((body as { tour: Tour }).tour);
    }).catch(() => undefined).finally(() => {
      if (!controller.signal.aborted) { setCheckingTerrain(false); setTerrainComplete(true); }
    });
    void post('/api/forecast/region').then((body) => {
      if (!controller.signal.aborted && body) setRegional(body as RouteBulletinSummary);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [planned]);
  const assessedRoute = enriched?.id === planned?.id ? enriched : planned;
  const loaded = useMemo(() => {
    if (assessedRoute) return readTour(assessedRoute);
    if (tourId) {
      return {
        ok: false as const,
        problem: { kind: 'invalid' as const, explanation: 'This planned tour is no longer in this browser. Plan it again or open it from “My tours”.', details: [] },
      };
    }
    const name = params.get('example');
    return loadExampleTour(isExampleName(name) ? name : 'shared');
  }, [assessedRoute, tourId, params]);
  const withForecast = planned !== undefined || (params.get('forecast') === '1' && params.get('example') === null);
  const forecast = useStartForecast(withForecast && !checkingTerrain && (!planned || !isAccountRoute(planned.id) || terrainComplete), shiftMin, assessedRoute);
  const startNotice = useStartNotice();
  const accountId = planned && isAccountRoute(planned.id) ? planned.id : undefined;
  const baseShift = settings?.departureShiftMin ?? 0;
  // A moved start belongs to the account: sent once the slider rests, put back with a message when it fails.
  useEffect(() => {
    if (!accountId || !settings) return;
    const total = Math.max(-MAX_DEPARTURE_SHIFT_MIN, Math.min(MAX_DEPARTURE_SHIFT_MIN, baseShift + shiftMin));
    if (total === accountShift.current) return;
    const timer = window.setTimeout(() => {
      const before = accountShift.current ?? baseShift;
      accountShift.current = total;
      void updateTourSettings(accountId, { departureShiftMin: total }).then((next) => {
        // the loaded tour keeps its own shift; only the version moves on
        if (accountShift.current === total) setSettings((previous) => previous && { ...next, departureShiftMin: previous.departureShiftMin });
      }).catch(() => {
        if (accountShift.current !== total) return;
        accountShift.current = before;
        setShiftMin(before - baseShift);
        startNotice('Saving start time …')('Start time not saved to your account. Check the connection and try again.', 'error');
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [accountId, settings, baseShift, shiftMin, startNotice]);
  const farOut = Boolean(planned && Date.parse(planned.stages[0]!.departureAt) > Date.now() + FORECAST_HORIZON_DAYS * 86_400_000);
  const [seasonal, setSeasonal] = useState<SeasonalOutlook>();
  const [seasonalRequested, setSeasonalRequested] = useState(false);
  const [seasonalError, setSeasonalError] = useState(false);
  useEffect(() => {
    if (!planned || (!farOut && !seasonalRequested)) return;
    const controller = new AbortController();
    setSeasonalError(false);
    void fetch('/api/forecast/seasonal', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tour: planned }),
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error('Seasonal values currently unavailable');
      return await response.json() as SeasonalOutlook;
    }).then((data) => {
      if (!controller.signal.aborted) setSeasonal(data);
    }).catch(() => { if (!controller.signal.aborted) setSeasonalError(true); });
    return () => controller.abort();
  }, [planned, farOut, seasonalRequested]);
  const forecastTour = useMemo(() => (forecast.data ? forecastTourView(forecast.data.verdict, assessedRoute) : null), [forecast.data, assessedRoute]);
  // What gets saved: the planned tour with the forecast it was checked against.
  const toSave = useMemo(() => (assessedRoute && forecast.data ? applyVerdict(assessedRoute, forecast.data.verdict) : assessedRoute), [assessedRoute, forecast.data]);
  if (offlineFallback && tourId) return <OfflineApp mapTourId={tourId} />;
  if (tourId && (isAccountRoute(tourId) || tourId === BUNDLED_KESCH) && !planned && !routeError) return <p role="status"><LoadingIndicator /> Loading tour …</p>;
  if (!loaded.ok) return <TourProblemScreen problem={routeError ? { ...loaded.problem, explanation: routeError } : loaded.problem} />;
  return (
    <SelectionProvider tour={forecastTour ?? loaded.tour}>
      <Workspace
        status={toSave && <DownloadedMapBadge tourId={toSave.id} />}
        ask={(sheet) => <MapAsk tour={toSave ?? undefined} onOpen={sheet.fold} />}
        forecast={withForecast ? <>
          <ForecastPanel state={forecast} shiftMin={shiftMin} onShift={setShiftMin} farOut={farOut} />
          {checkingTerrain && <p role="status"><LoadingIndicator /> Checking terrain and places along the route …</p>}
          {regional && regional.status !== 'unsupported_region' && <details className="forecast-details">
            <summary>{regional.stages.length ? 'Regional avalanche bulletin' : 'Regional avalanche bulletin not checked'}</summary>
            {regional.status === 'unavailable' && <p>The regional avalanche service is unreachable right now.</p>}
            {regional.status === 'not_checked' && <p>No matching regional bulletin for these stages and times.</p>}
            {regional.stages.length > 0 && <ul>{regional.stages.map((stage) =>
              <li key={stage.id}>Stage {(planned?.stages.findIndex((candidate) => candidate.id === stage.id) ?? -1) + 1}: regional level {stage.maxLevel}/5, valid until {new Date(stage.validUntil).toLocaleString('en-GB', { timeZone: planned?.timeZone, hourCycle: 'h23' })}. Local slopes may differ.</li>)}</ul>}
            <a href={regional.sourceUrl}>{regional.providerName}</a>
          </details>}
          {seasonal ? <SeasonalCard data={seasonal} /> : planned && (farOut || seasonalRequested) ? (
            <p role="status">{seasonalError ? 'Seasonal values are currently unavailable.' : <><LoadingIndicator /> Loading seasonal values …</>}</p>
          ) : planned && forecast.data?.verdict.reasons.some(({ code }) => code === 'no_reaching_ensemble') ? (
            <button type="button" className="segment" onClick={() => setSeasonalRequested(true)}>Show historical seasonal values</button>
          ) : null}
        </> : null}
        action={
          toSave ? (
            <div className="tour-actions">
              <SuppliesButton routeId={isAccountRoute(toSave.id) ? toSave.id : undefined} trip={tripFromTour(toSave, plannedTrip(toSave.id))} />
              <BriefingButton tourId={toSave.id} title={toSave.title} tour={forecast.status === 'loading' || checkingTerrain ? undefined : toSave} bulletin={regional} />
              {isAccountRoute(toSave.id) && <ShareButton tour={toSave} />}
              {isAccountRoute(toSave.id) && <SaveTourButton saved={saved} onSave={async () => {
                await saveAccountTour(toSave.id);
                setSaved(true);
                setRouteError(undefined);
              }} />}
              <button className="save-offline tour-start" type="button" onClick={() => {
                rememberFieldTour(toSave);
                location.hash = fieldHash(toSave.id);
              }}><ActionIcon kind="start" /> Start tour</button>
              {routeError && <span role="alert">{routeError}</span>}
              <DownloadAction tourId={toSave.id} snapshot={{ tour: toSave, seasonal }} accountChangedAt={settings?.updatedAt}
                ready={forecast.status !== 'loading' && !checkingTerrain && (!(farOut || seasonalRequested) || Boolean(seasonal || seasonalError))} />
            </div>
          ) : null
        }
      />
    </SelectionProvider>
  );
}
