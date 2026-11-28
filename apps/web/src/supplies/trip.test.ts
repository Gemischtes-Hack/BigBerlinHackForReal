import { completeExampleTour, exampleTour } from '@wander/contracts/fixtures';
import { parseTrip } from '@wander/supplies';
import { describe, expect, it } from 'vitest';
import { tripFromTour } from './trip.ts';

describe('tripFromTour', () => {
  it('turns each stage into a day the supplies API accepts', () => {
    const trip = tripFromTour(exampleTour, { days: 3, groupSize: 4, children: false, overnights: ['hut', 'campsite', 'none'], region: 'Wallis' });
    expect(parseTrip(trip).ok).toBe(true);
    expect(trip.groupSize).toBe(4);
    expect(trip.region).toBe('Wallis');
    expect(trip.days.map((d) => d.overnight)).toEqual(['hut', 'tent', 'none']);
    const stage = exampleTour.stages[0]!;
    expect(trip.days[0]).toMatchObject({ fromName: stage.from.name, toName: stage.to.name, km: Math.round(stage.distanceM / 100) / 10 });
  });

  it('without planner data it is one person on day hikes; temperatures come only from values the tour has', () => {
    const trip = tripFromTour(completeExampleTour);
    expect(trip.groupSize).toBe(1);
    expect(trip.days.every((d) => d.overnight === 'none')).toBe(true);
    const temps = completeExampleTour.stages.flatMap((s) => s.profile.flatMap((p) => (p.weather.values ? [p.weather.values.temperatureC] : [])));
    expect(trip.conditions?.minTempC).toBe(Math.round(Math.min(...temps)));
  });
});
