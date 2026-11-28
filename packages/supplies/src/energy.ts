import type { Profile } from './profile.ts';
import type { TripSummary } from './trip.ts';

export interface EnergyDay {
  day: number;
  /** Resting need: basal rate × 1.3. */
  restKcal: number;
  /** Walking with body and pack. */
  hikeKcal: number;
  /** Rounded to 50 kcal. */
  totalKcal: number;
  /** 30–60 g carbohydrate per walking hour for days with more than two hours of effort. */
  carbsOnTrailG: { min: number; max: number } | null;
}

export interface EnergyEstimate {
  days: EnergyDay[];
  packKg: number;
  assumptions: string[];
}

/**
 * Daily energy need per person, from body data and the measured stages.
 * An estimate: individual needs easily differ by 15 % either way.
 *
 * - Resting part: Mifflin-St Jeor basal rate × 1.3 for a day otherwise spent at rest.
 * - Hiking part: (body + pack kg) × (0.75 · km + 9.4 · ascent/1000 + 3.1 · descent/1000).
 *   About 0.75 kcal per kg and km on the flat, the lifting work of the climb at
 *   roughly 25 % muscle efficiency and a third of that for descending.
 * - Pack: 12 kg when any night is in a tent (tent, sleeping bag, food), else 7 kg.
 *
 * Throws when weight or height is missing; check with `canEstimateEnergy` first.
 */
export function estimateEnergy(profile: Profile, trip: TripSummary): EnergyEstimate {
  if (profile.weightKg == null || profile.heightCm == null) throw new Error('weight and height required');
  const assumptions: string[] = [];
  const weight = profile.weightKg;
  const height = profile.heightCm;
  const age = profile.age ?? 35;
  if (profile.age == null) assumptions.push('Alter nicht angegeben, mit 35 Jahren gerechnet.');
  const sexTerm = profile.sex === 'm' ? 5 : profile.sex === 'f' ? -161 : -78;
  if (profile.sex == null || profile.sex === 'x') assumptions.push('Geschlecht nicht angegeben, mit dem Mittelwert gerechnet.');
  const bmr = 10 * weight + 6.25 * height - 5 * age + sexTerm;

  const camping = trip.days.some((d) => d.overnight === 'tent');
  const packKg = camping ? 12 : 7;
  assumptions.push(`Rucksack mit ${packKg} kg angenommen (${camping ? 'mit Zelt, Schlafsack und Essen' : 'ohne Zelt'}).`);

  const days = trip.days.map((d): EnergyDay => {
    const restKcal = bmr * 1.3;
    const hikeKcal = (weight + packKg) * (0.75 * d.km + (9.4 * d.ascentM) / 1000 + (3.1 * d.descentM) / 1000);
    return {
      day: d.day,
      restKcal: Math.round(restKcal),
      hikeKcal: Math.round(hikeKcal),
      totalKcal: Math.round((restKcal + hikeKcal) / 50) * 50,
      carbsOnTrailG: d.hours > 2 ? { min: Math.round(30 * d.hours), max: Math.round(60 * d.hours) } : null,
    };
  });
  return { days, packKg, assumptions };
}
