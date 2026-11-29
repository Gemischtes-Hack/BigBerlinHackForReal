import { DEMO_RADIUS_M, type FieldPosition } from '../field-position.ts';
import './field-position.css';

interface Field extends FieldPosition {
  realGps: boolean;
  setRealGps(next: boolean): void;
}

const km = (metres: number) => `${Math.round(metres / 1000).toLocaleString('en-GB')} km`;

/** One small line under the map when the answers do not follow the device, with a switch to the real GPS. */
export function DemoPositionChip({ field }: { field: Field }) {
  const far = field.demo?.reason === 'far';
  const followingFar = field.realGps && field.awayM !== null && field.awayM > DEMO_RADIUS_M;
  if (!field.demo && !followingFar) return null;
  return (
    <p className="field-demo-chip" role="status" data-testid="demo-position" data-demo={field.demo ? field.demo.reason : 'real'}>
      <span>
        {far && field.awayM !== null
          ? `Demo position — you're not on this route (${km(field.awayM)} away)`
          : followingFar && field.awayM !== null
            ? `Real GPS — ${km(field.awayM)} from this route`
            : 'Demo position — no GPS fix'}
      </span>
      {(far || followingFar || !field.realGps) && (
        <button type="button" className="field-demo-toggle" aria-pressed={field.realGps} onClick={() => field.setRealGps(!field.realGps)}>
          {field.realGps ? 'Use demo position' : 'Use real GPS'}
        </button>
      )}
    </p>
  );
}
