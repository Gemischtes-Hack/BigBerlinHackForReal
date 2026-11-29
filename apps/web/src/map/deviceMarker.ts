import { Marker } from 'maplibre-gl';
import type { LngLat } from '../tour/model.ts';

export function deviceMarker([longitude, latitude]: LngLat) {
  const element = document.createElement('span');
  element.className = 'map-device-position-dot';
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', 'Aktueller Standort');
  return new Marker({ element, anchor: 'center' }).setLngLat([longitude, latitude]);
}
