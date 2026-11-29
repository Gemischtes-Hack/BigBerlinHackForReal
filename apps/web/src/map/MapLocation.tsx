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
      setStatus('Standort ist auf diesem Gerät nicht verfügbar.');
      return;
    }

    const id = ++request.current;
    setPending(true);
    setStatus('Standort wird gesucht …');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (id !== request.current) return;
        setPending(false);
        setStatus(onLocation([coords.longitude, coords.latitude]) ?? '');
      },
      ({ code }) => {
        if (id !== request.current) return;
        setPending(false);
        setStatus(code === 1 ? 'Standortfreigabe fehlt.' : 'Standort konnte nicht ermittelt werden.');
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 15_000 },
    );
  };

  return (
    <div className="map-location">
      <button type="button" className="panel map-location-button" aria-label="Aktuellen Standort anzeigen"
        title="Aktuellen Standort anzeigen" aria-disabled={pending} onClick={locate}>
        <TargetIcon size={20} />
      </button>
      <span className={status ? 'panel map-location-status' : 'visually-hidden'} role="status">{status}</span>
    </div>
  );
}
