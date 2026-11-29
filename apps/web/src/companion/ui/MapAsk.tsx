// The companion on the map screen: a floating button that opens a small ask
// panel in the app's panel style. The panel and the model code load only when
// it is opened, and only then is the location asked for. On a phone opening it
// folds the app's sheet, so the answer has map to show.
import type { Tour } from '@wander/contracts';
import { lazy, Suspense, useState } from 'react';
import { COMPACT_QUERY } from '../../ui/hooks.ts';
import { MicIcon } from '../../ui/icons.tsx';
import './companion.css';

const AskPanel = lazy(() => import('./MapAskPanel.tsx'));

/** Without a planned tour (the shared example on the map) the companion answers from the example. */
export function MapAsk({ tour, onOpen }: { tour?: Tour | undefined; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const openPanel = () => {
    setOpen(true);
    if (window.matchMedia(COMPACT_QUERY).matches) onOpen?.();
  };
  return (
    <div className="map-ask" data-open={open}>
      {open && (
        <Suspense fallback={<div className="panel map-ask-panel" role="status">Begleiter wird geladen …</div>}>
          <AskPanel tour={tour} onClose={() => setOpen(false)} />
        </Suspense>
      )}
      {!open && (
        <button type="button" className="map-ask-button" onClick={openPanel} aria-label="Den Begleiter fragen">
          <MicIcon size={22} /> Fragen
        </button>
      )}
    </div>
  );
}
