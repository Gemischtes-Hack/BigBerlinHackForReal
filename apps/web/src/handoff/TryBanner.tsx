import { useEffect, useRef } from 'react';
import { PhoneHandoff } from './PhoneHandoff.tsx';
import './handoff.css';

/** True on the poster's deep link (`/try` → `?try=1`). */
export const fromTryLink = () => new URLSearchParams(location.search).has('try');

/**
 * guest-mode: the "scan and go" landing on the Kesch-Trek. Starts the
 * companion's model download, says how to try it offline, and on a computer
 * shows the code that moves this guest to a phone.
 */
export function TryBanner({ onStart }: { onStart: () => void }) {
  const active = fromTryLink();
  const desktop = typeof matchMedia === 'function' && matchMedia('(pointer: fine) and (min-width: 900px)').matches;
  const started = useRef(false);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    onStart();
  }, [active, onStart]);
  if (!active) return null;
  return (
    <div className="try-banner" role="note">
      <p>Save offline to try it in airplane mode.</p>
      {desktop && <PhoneHandoff open />}
    </div>
  );
}
