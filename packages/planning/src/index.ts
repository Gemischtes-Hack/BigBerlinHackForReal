export * from './intent.ts';
export * from './measure.ts';
export * from './revision.ts';
export * from './tour.ts';
export * from './itinerary.ts';

export interface AccountTourSummary {
  id: string;
  title: string;
  createdAt: string;
  savedAt: string | null;
  /** When the start time or stage of this tour last changed in the account; absent or null while as planned. */
  settingsUpdatedAt?: string | null;
}
