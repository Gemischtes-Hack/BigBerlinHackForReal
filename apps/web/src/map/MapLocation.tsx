import { useEffect, useRef, useState } from 'react';
import type { LngLat } from '../tour/model.ts';
import { TargetIcon } from '../ui/icons.tsx';
import './map-location.css';

export function MapLocation({ onLocation }: { onLocation(position: LngLat): string | void }) {
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const locate = () => {
    if (pending) return;
    if (!navigator.geolocation) {
      setStatus('Location is not available on this device.');
      return;
    }

    const id = ++request.current;
    setPending(true);
    setStatus('Finding location …');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== request.current) return;
        setPending(false);
        setStatus(onLocation([coords.longitude, coords.latitude]) ?? '');
      },
      ({ code }) => {
        if (id !== request.current) return;
        setPending(false);
        setStatus(code === 1 ? 'Location permission missing.' : 'Could not determine location.');
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 15_000 },
    );
  };

  return (
    <div className="map-location">
      <button type="button" className="panel map-location-button" aria-label="Show current location"
        title="Show current location" aria-disabled={pending} onClick={locate}>
        <TargetIcon size={20} />
      </button>
      <span className={status ? 'panel map-location-status' : 'visually-hidden'} role="status">{status}</span>
    </div>
  );
}
