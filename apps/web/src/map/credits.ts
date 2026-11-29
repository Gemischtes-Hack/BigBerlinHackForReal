import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * Map data credits as plain text, listed with the stage sources where they are
 * always readable. The map's own attribution shows the active basemap's credit.
 */
export const MAP_CREDITS =
  'Einfach: Kartendaten © OpenStreetMap-Mitwirkende, SRTM, Kartendarstellung © OpenTopoMap (CC BY-SA) · Vektorkarte: OpenFreeMap © OpenMapTiles, Daten von OpenStreetMap · Gelände: Mapzen, EU-DEM (Copernicus), USGS, NOAA';

/** Narrower maps start with the credits behind the info button. */
export const CREDITS_INLINE_FROM_PX = 640;

/**
 * MapLibre opens the compact credits as soon as the first source names its
 * credits and keeps them open until the first drag. On a phone that covers
 * part of the map or the panel beside it, so they start behind the info
 * button there.
 */
export function startCreditsClosed(map: MapLibreMap, container: HTMLElement): void {
  if (container.clientWidth >= CREDITS_INLINE_FROM_PX) return;
  const close = () => {
    const credits = container.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact');
    if (!credits) return;
    credits.classList.remove('maplibregl-compact-show');
    credits.removeAttribute('open');
    map.off('styledata', close);
    map.off('sourcedata', close);
  };
  map.on('styledata', close);
  map.on('sourcedata', close);
  close();
}
