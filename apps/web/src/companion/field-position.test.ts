import { describe, expect, it } from 'vitest';
import type { Position } from '@wander/contracts';
import { DEMO_RADIUS_M, distanceToRouteM, fieldPosition } from './field-position.ts';

// a stretch of the Kesch-Trek near the Grialetsch hut
const stage: Position[] = [[9.95, 46.7], [9.97, 46.71], [9.99, 46.69]];
const fix = (position: Position) => ({ position, accuracyM: 8, measuredAt: '2026-11-29T08:40:00Z' });

describe('field position', () => {
  it('measures to the nearest segment, not only to the vertices', () => {
    expect(distanceToRouteM([9.96, 46.705], [stage])).toBeLessThan(5);
    const berlin = distanceToRouteM([13.43889, 52.47932], [stage]);
    expect(berlin / 1000).toBeGreaterThan(680);
    expect(berlin / 1000).toBeLessThan(700);
  });

  it('uses the device on the route and the demo position far from it', () => {
    const near = fieldPosition({ location: fix([9.97, 46.712]) }, [stage], false);
    expect(near.demo).toBeNull();
    expect(near.location?.position).toEqual([9.97, 46.712]);

    const far = fieldPosition({ location: fix([13.43889, 52.47932]) }, [stage], false);
    expect(far.location).toBeNull();
    expect(far.demo?.reason).toBe('far');
    expect(far.awayM).toBeGreaterThan(DEMO_RADIUS_M);
  });

  it('follows the real GPS when the hiker asks for it', () => {
    const far = fieldPosition({ location: fix([13.43889, 52.47932]) }, [stage], true);
    expect(far.demo).toBeNull();
    expect(far.location?.position).toEqual([13.43889, 52.47932]);
  });

  it('says demo without a fix, but not while the first fix is still coming', () => {
    expect(fieldPosition({ location: null, status: 'denied' }, [stage], false).demo).toEqual({ reason: 'nofix' });
    expect(fieldPosition({ location: null, status: 'pending' }, [stage], false).demo).toBeNull();
    // no route yet: nothing to compare with
    expect(fieldPosition({ location: fix([13.4, 52.5]) }, null, false)).toMatchObject({ demo: null, awayM: null });
  });
});
