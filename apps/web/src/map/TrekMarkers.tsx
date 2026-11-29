// HTML markers for the whole trek: the huts between stages with the number of
// the stage that starts there, named peaks as small triangles (as many as fit
// on the screen), and the explanation of a tapped hazard stretch. HTML follows
// the map in 2D and 3D and needs no map fonts, so it works from stored data.
import { useEffect, useRef, useState } from 'react';
import { Anchored } from './MapAnchors.tsx';
import { useSurface } from './surface.ts';
import { placePeaks, type HazardInfo, type Placed, type TrekBoundary, type TrekLandmark } from './trek.ts';
import './trek.css';

function HutIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      <path d="M1.5 8 8 2.5 14.5 8M3.5 6.5V14h9V6.5M6.5 14v-4h3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/** Start, huts between stages and the end; `skip` leaves out pins another layer already draws. */
export function TrekPins({ boundaries, activeStage, skip = [] }: { boundaries: readonly TrekBoundary[]; activeStage?: number | null; skip?: readonly TrekBoundary['kind'][] }) {
  return (
    <>
      {boundaries.filter((pin) => !skip.includes(pin.kind)).map((pin) => (
        <Anchored key={`${pin.kind}-${pin.stage}`} lngLat={pin.position} className="trek-pin-anchor">
          <span
            className="trek-pin"
            data-kind={pin.kind}
            data-active={activeStage != null && (pin.stage === activeStage || (pin.kind === 'hut' && pin.stage === activeStage + 1)) ? true : undefined}
            title={pin.kind === 'end' ? `End: ${pin.name}` : `Stage ${pin.stage} starts: ${pin.name}`}
            aria-label={pin.kind === 'end' ? `End of the tour: ${pin.name}` : pin.kind === 'start' ? `Start of stage 1: ${pin.name}` : `Hut ${pin.name}, start of stage ${pin.stage}`}
          >
            {pin.kind === 'hut' && <HutIcon />}
            {pin.kind === 'end' ? 'End' : pin.stage}
          </span>
        </Anchored>
      ))}
    </>
  );
}

/** Named peaks around the route; recomputed when the map has stopped moving. */
export function TrekPeaks({ landmarks, taken = [] }: { landmarks: readonly TrekLandmark[] | undefined; taken?: readonly TrekLandmark['position'][] }) {
  const surface = useSurface();
  const box = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<Placed[]>([]);
  useEffect(() => {
    if (!landmarks?.length) {
      setPlaced([]);
      return undefined;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const parent = box.current?.parentElement;
      if (!parent) return;
      const size = { width: parent.clientWidth, height: parent.clientHeight };
      setPlaced(placePeaks(landmarks, surface.project, size, taken.map(surface.project)));
    };
    update();
    const unsubscribe = surface.subscribe(() => {
      clearTimeout(timer);
      timer = setTimeout(update, 160);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
    // `taken` is derived from the tour; its identity changes on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landmarks, surface]);
  return (
    <>
      <div ref={box} hidden />
      {placed.map(({ landmark, labelled }) => (
        <Anchored key={landmark.id} lngLat={landmark.position} className="trek-peak-anchor">
          <span className="trek-peak" data-testid="trek-peak" title={`${landmark.label}${landmark.elevationM === null ? '' : ` (${Math.round(landmark.elevationM)} m)`}`}>
            <span className="trek-peak-mark" aria-hidden="true">▲</span>
            {labelled && (
              <span className="trek-peak-label">
                {landmark.label}
                {landmark.elevationM !== null && <small>{Math.round(landmark.elevationM)} m</small>}
              </span>
            )}
          </span>
        </Anchored>
      ))}
    </>
  );
}

/** The callout text for a tapped hazard stretch. */
export function HazardReadout({ info }: { info: HazardInfo }) {
  return (
    <div className="trek-hazard" data-severity={info.severity === 'Hazard' ? 'hazard' : 'caution'} data-testid="trek-hazard">
      <p className="trek-hazard-kind">
        <span className="trek-hazard-dot" aria-hidden="true" /> {info.kind} · {info.severity}
      </p>
      <p className="trek-hazard-where">{info.where}</p>
      <p className="trek-hazard-title">{info.title}</p>
      {info.detail && <p className="trek-hazard-detail">{info.detail}</p>}
    </div>
  );
}
