import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { MapView } from './map/MapView.tsx';
import type { Insets } from './map/surface.ts';
import { DisplayControls } from './panels/DisplayControls.tsx';
import { ElevationProfile } from './panels/ElevationProfile.tsx';
import { Sheet, type SheetPosition } from './panels/Sheet.tsx';
import { EvidenceNote, HazardList, Metrics, StageSwitcher, TourHeader } from './panels/StagePanels.tsx';
import { SelectionProvider, useSelection } from './state/SelectionProvider.tsx';
import { isExampleName, loadExampleTour, type TourProblem } from './tour/source.ts';
import { COMPACT_QUERY, useMediaQuery, usePreferences } from './ui/hooks.ts';
import { canUseWebGL } from './map/webgl.ts';
import { MAP_CREDITS } from './map/credits.ts';

const EDGE_WIDE = 24;
const EDGE_COMPACT = 12;
const GAP = 12;
const ZOOM_CONTROL_WIDTH = 52;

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
      const next = { width: Math.round(rect.width), height: Math.round(rect.height), bottom: Math.round(rect.bottom) };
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

function Workspace() {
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
  const insets = useMemo<Insets>(
    () =>
      compact
        ? // The zoom buttons sit at the right edge of the free space; keep the route beside them.
          { top: top.bottom + GAP, right: EDGE_COMPACT + (webgl ? ZOOM_CONTROL_WIDTH : 0), bottom: sheetHeight, left: EDGE_COMPACT }
        : {
            top: top.bottom + GAP,
            right: EDGE_WIDE,
            bottom: profile.height + EDGE_WIDE + GAP,
            left: inspector.width + EDGE_WIDE + GAP,
          },
    [compact, webgl, top.bottom, sheetHeight, profile.height, inspector.width],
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
    '--inset-top': `${insets.top}px`,
    '--inset-right': `${insets.right}px`,
    '--inset-bottom': `${insets.bottom}px`,
    '--inset-left': `${insets.left}px`,
  } as React.CSSProperties;

  return (
    <div className="app" data-layout={compact ? 'compact' : 'wide'} style={insetStyle}>
      <MapView insets={insets} theme={preferences.theme} basemap={preferences.basemap} />

      <div className="top-bar" ref={topRef}>
        <TourHeader />
        <DisplayControls preferences={preferences} mapHasLayers={webgl} compact={compact} />
      </div>

      {compact ? (
        <Sheet position={sheetPosition} onPositionChange={setSheetPosition} onHeight={onSheetHeight} summary={<StageSwitcher />}>
          <Metrics />
          <ElevationProfile chartHeight={72} />
          <HazardList />
          <EvidenceNote mapSources={webgl ? MAP_CREDITS : null} />
        </Sheet>
      ) : (
        <>
          <aside className="inspector panel" ref={inspectorRef} aria-label="Etappe">
            <StageSwitcher />
            <Metrics />
            <HazardList />
            <EvidenceNote mapSources={webgl ? MAP_CREDITS : null} />
          </aside>
          <div className="profile-card panel" ref={profileRef}>
            <ElevationProfile chartHeight={96} />
          </div>
        </>
      )}
    </div>
  );
}

/** Shown instead of the workspace when a tour document cannot be read. */
function TourProblemScreen({ problem }: { problem: TourProblem }) {
  usePreferences();
  return (
    <main className="problem" data-testid="tour-problem" data-kind={problem.kind}>
      <div className="panel problem-card" role="alert">
        <h1>Diese Tour kann nicht geöffnet werden</h1>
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

export function App() {
  // `?example=complete` and `?example=incompatible` open the contract's other fixtures.
  const loaded = useMemo(() => {
    const name = new URLSearchParams(window.location.search).get('example');
    return loadExampleTour(isExampleName(name) ? name : 'shared');
  }, []);
  if (!loaded.ok) return <TourProblemScreen problem={loaded.problem} />;
  return (
    <SelectionProvider tour={loaded.tour}>
      <Workspace />
    </SelectionProvider>
  );
}
