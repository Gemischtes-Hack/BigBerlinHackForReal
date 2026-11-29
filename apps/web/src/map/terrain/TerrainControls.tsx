import { SLOPE_STEEP_DEG, SLOPE_VERY_STEEP_DEG } from './slope.ts';
import type { Camera } from './terrainStyle.ts';
import './terrain.css';

export interface TerrainControlsProps {
  camera: Camera;
  slope: boolean;
  /** Why 3D last ended on its own, shown until the user acts again. */
  fallbackNotice: string | null;
  onCamera(camera: Camera): void;
  onSlope(slope: boolean): void;
}

export function TerrainControls({ camera, slope, fallbackNotice, onCamera, onSlope }: TerrainControlsProps) {
  return (
    <div className="terrain-controls" data-testid="terrain-controls">
      <div className="panel terrain-buttons" role="group" aria-label="Geländeansicht">
        <button
          type="button"
          className="terrain-toggle"
          aria-pressed={camera === '3d'}
          data-testid="terrain-3d"
          onClick={() => onCamera(camera === '3d' ? '2d' : '3d')}
        >
          3D
        </button>
        <button
          type="button"
          className="terrain-toggle"
          aria-pressed={slope}
          data-testid="terrain-slope"
          onClick={() => onSlope(!slope)}
        >
          Steigung
        </button>
      </div>

      {(slope || fallbackNotice) && (
        <div className="terrain-feedback">
          {slope && (
            <div className="panel terrain-legend" data-testid="slope-legend">
              <p className="terrain-legend-title">Steigung</p>
              <ul>
                <li>
                  <span className="terrain-swatch" data-class="steep" aria-hidden="true" />≥ {SLOPE_STEEP_DEG}° steil
                </li>
                <li>
                  <span className="terrain-swatch" data-class="very-steep" aria-hidden="true" />≥ {SLOPE_VERY_STEEP_DEG}° sehr steil
                </li>
              </ul>
              <p className="terrain-legend-note">Aus dem Höhenmodell berechnet, ab Zoom 11. Die Auflösung hängt vom Zoom ab.</p>
            </div>
          )}

          {fallbackNotice && (
            <p className="panel terrain-notice" role="status" data-testid="terrain-fallback">
              {fallbackNotice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
