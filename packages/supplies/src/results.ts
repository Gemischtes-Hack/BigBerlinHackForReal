import type { EnergyDay } from './energy.ts';
import type { GearLine, MyGearItem } from './gear.ts';
import type { DayBalance, MealPlan } from './meals.ts';
import type { Profile } from './profile.ts';

/** Provider use of one run, so cost stays visible. */
export interface RunCost {
  geminiCalls: number;
  inputTokens: number;
  outputTokens: number;
  tavilySearches: number;
  cachedSearches: number;
  ms: number;
}

export interface GearResult {
  lines: GearLine[];
  /** Items the model suggested on top of the base rules (`from: 'ki'` lines). */
  aiAvailable: boolean;
  searchAvailable: boolean;
  notes: string[];
  cost: RunCost;
}

export interface MealsResult {
  energy: EnergyDay[];
  packKg: number;
  groupSize: number;
  assumptions: string[];
  plan: MealPlan;
  balance: DayBalance[];
  totals: { carriedWeightG: number; totalEur: number; confirmedEur: number };
  sources: { title: string; url: string }[];
  cost: RunCost;
}

/** NDJSON lines of `POST /supplies/gear` and `POST /supplies/meals`. */
export type SuppliesEvent<T> = { type: 'progress'; step: string; detail?: string } | { type: 'result'; result: T } | { type: 'error'; message: string };

/** Body of `GET/PUT /profile` and `GET/PUT /gear`. */
export interface ProfileDocument {
  profile: Profile;
  gear: MyGearItem[];
  updatedAt?: string;
}

export interface StoredSupply<T> {
  generatedAt: string;
  result: T;
}

export interface TourSupplyResults {
  gear?: StoredSupply<GearResult>;
  meals?: StoredSupply<MealsResult>;
}
