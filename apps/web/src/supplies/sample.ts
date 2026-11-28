import type { TripSummary } from '@wander/supplies';

/** Probelauf on the profile page: two days with a hut night, until the planner and map mount TripSupplies. */
export const SAMPLE_TRIP: TripSummary = {
  title: 'Watzmannhaus mit Übernachtung',
  region: 'Berchtesgadener Alpen',
  startDate: '2027-07-10',
  groupSize: 2,
  days: [
    { day: 1, date: '2027-07-10', fromName: 'Wimbachbrücke', toName: 'Watzmannhaus', km: 8.5, ascentM: 1300, descentM: 40, hours: 4, maxElevationM: 1930, overnight: 'hut' },
    { day: 2, date: '2027-07-11', fromName: 'Watzmannhaus', toName: 'Wimbachbrücke', km: 8.5, ascentM: 40, descentM: 1300, hours: 3, maxElevationM: 1930, overnight: 'none' },
  ],
  conditions: { minTempC: 4, maxTempC: 22, wet: true },
};
