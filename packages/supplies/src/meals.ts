import type { EnergyDay } from './energy.ts';

export const MEAL_SLOTS = ['Frühstück', 'Unterwegs', 'Mittag', 'Abend'] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

/** Display labels; the German values stay as stored data. */
export const MEAL_SLOT_LABEL_EN: Record<MealSlot, string> = { Frühstück: 'Breakfast', Unterwegs: 'On the trail', Mittag: 'Lunch', Abend: 'Dinner' };

/** Where an item comes from: carried from home, served at the hut/hotel, or bought on the way. */
export const ITEM_ORIGINS = ['mitnehmen', 'unterkunft', 'unterwegs kaufen'] as const;
export type ItemOrigin = (typeof ITEM_ORIGINS)[number];

export const ITEM_ORIGIN_LABEL_EN: Record<ItemOrigin, string> = { mitnehmen: 'carry', unterkunft: 'accommodation', 'unterwegs kaufen': 'buy on the way' };

export const SHOPS = ['dm', 'Decathlon', 'Supermarkt', 'Outdoor-Fachhandel', 'Unterwegs nachkaufen'] as const;
export type Shop = (typeof SHOPS)[number];

export const SHOP_LABEL_EN: Record<Shop, string> = { dm: 'dm', Decathlon: 'Decathlon', Supermarkt: 'Supermarket', 'Outdoor-Fachhandel': 'Outdoor shop', 'Unterwegs nachkaufen': 'Buy on the way' };

export interface MealItem {
  name: string;
  /** Per person, e.g. "120 g" or "1 Riegel". */
  amount: string;
  kcal: number;
  carbsG: number;
  origin: ItemOrigin;
}

export interface Meal {
  slot: MealSlot;
  items: MealItem[];
}

export interface MealDay {
  day: number;
  meals: Meal[];
  note: string;
}

export interface ShoppingItem {
  /** Kind of product, e.g. "Couscous" or "Energiegel mit Koffein". */
  product: string;
  /** A concrete product, only kept when a cited source names it. */
  example?: string;
  /** For the whole group and the whole tour. */
  quantity: string;
  shop: Shop;
  weightG: number;
  priceEur: number;
  /** `quelle`: the price appears in `sourceUrl`; `schätzung`: a rough estimate. */
  priceFrom: 'quelle' | 'schätzung';
  sourceUrl?: string;
}

export interface FuelTip {
  product: string;
  shop: string;
  when: string;
  why: string;
  sourceUrl?: string;
}

export interface MealPlan {
  strategy: string;
  days: MealDay[];
  shopping: ShoppingItem[];
  fuel: FuelTip[];
  notes: string[];
}

export interface DayBalance {
  day: number;
  needKcal: number;
  plannedKcal: number;
  plannedCarbsG: number;
  /** (planned − need) / need, e.g. −0.08. */
  deviation: number;
  /** Within ±10 %, the target the plan is asked to hit. */
  onTarget: boolean;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const nonNeg = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : 0);

/**
 * Sanitizes a meal plan from the model. Days outside the trip, unknown slots
 * and items without a name are dropped; numbers are clamped to sane ranges.
 * A source URL survives only if it is one of `allowedUrls` (the search
 * results actually retrieved); a concrete example product needs such a source,
 * and a price counts as `quelle` only when `priceInSource` confirms it.
 */
export function validateMealPlan(
  raw: unknown,
  options: { days: number[]; allowedUrls: ReadonlySet<string>; priceInSource?: (url: string, price: number) => boolean },
): MealPlan {
  if (!raw || typeof raw !== 'object') throw new Error('Meal plan missing');
  const src = raw as Record<string, unknown>;
  const wanted = new Set(options.days);
  const byDay = new Map<number, MealDay>();
  for (const d of Array.isArray(src['days']) ? src['days'] : []) {
    const day = (d ?? {}) as Record<string, unknown>;
    const n = Number(day['day']);
    if (!wanted.has(n) || byDay.has(n)) continue;
    const meals: Meal[] = [];
    for (const m of Array.isArray(day['meals']) ? day['meals'] : []) {
      const meal = (m ?? {}) as Record<string, unknown>;
      const slot = MEAL_SLOTS.find((s) => s === meal['slot']);
      if (!slot) continue;
      const items: MealItem[] = [];
      for (const i of Array.isArray(meal['items']) ? meal['items'] : []) {
        const item = (i ?? {}) as Record<string, unknown>;
        const name = str(item['name'], 120);
        if (!name) continue;
        items.push({
          name,
          amount: str(item['amount'], 60),
          kcal: Math.round(nonNeg(item['kcal'], 3000)),
          carbsG: Math.round(nonNeg(item['carbsG'], 600)),
          origin: ITEM_ORIGINS.find((o) => o === item['origin']) ?? 'mitnehmen',
        });
      }
      if (items.length) meals.push({ slot, items });
    }
    meals.sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot));
    byDay.set(n, { day: n, meals, note: str(day['note'], 300) });
  }
  if (byDay.size === 0) throw new Error('Meal plan has no days');

  const cite = (v: unknown) => {
    const url = str(v, 500);
    return url && options.allowedUrls.has(url) ? url : undefined;
  };
  const shopping: ShoppingItem[] = [];
  for (const s of Array.isArray(src['shopping']) ? src['shopping'] : []) {
    const row = (s ?? {}) as Record<string, unknown>;
    const product = str(row['product'], 120);
    if (!product) continue;
    const sourceUrl = cite(row['sourceUrl']);
    const priceEur = Math.round(nonNeg(row['priceEur'] ?? row['estPriceEur'], 500) * 100) / 100;
    const confirmed = sourceUrl !== undefined && priceEur > 0 && (options.priceInSource?.(sourceUrl, priceEur) ?? false);
    const example = sourceUrl ? str(row['example'], 120) : '';
    shopping.push({
      product,
      ...(example ? { example } : {}),
      quantity: str(row['quantity'], 80),
      shop: SHOPS.find((x) => x === row['shop']) ?? 'Supermarkt',
      weightG: Math.round(nonNeg(row['weightG'], 20000)),
      priceEur,
      priceFrom: confirmed ? 'quelle' : 'schätzung',
      ...(sourceUrl ? { sourceUrl } : {}),
    });
  }
  const fuel: FuelTip[] = [];
  for (const f of Array.isArray(src['fuel']) ? src['fuel'] : []) {
    const row = (f ?? {}) as Record<string, unknown>;
    const product = str(row['product'], 120);
    if (!product) continue;
    const sourceUrl = cite(row['sourceUrl']);
    fuel.push({ product, shop: str(row['shop'], 60), when: str(row['when'], 200), why: str(row['why'], 300), ...(sourceUrl ? { sourceUrl } : {}) });
  }
  const notes = (Array.isArray(src['notes']) ? src['notes'] : []).map((n) => str(n, 300)).filter(Boolean);
  return { strategy: str(src['strategy'], 600), days: [...byDay.values()].sort((a, b) => a.day - b.day), shopping, fuel, notes };
}

/** Planned kcal and carbs per day, recomputed from the items (the model's own sums are never trusted). */
export function planTotals(day: MealDay): { kcal: number; carbsG: number } {
  let kcal = 0;
  let carbsG = 0;
  for (const meal of day.meals) for (const item of meal.items) {
    kcal += item.kcal;
    carbsG += item.carbsG;
  }
  return { kcal, carbsG };
}

/** Need vs plan for every day of the energy estimate; a day missing from the plan counts as 0 kcal. */
export function balance(plan: MealPlan, energy: EnergyDay[]): DayBalance[] {
  return energy.map((e) => {
    const day = plan.days.find((d) => d.day === e.day);
    const { kcal, carbsG } = day ? planTotals(day) : { kcal: 0, carbsG: 0 };
    const deviation = e.totalKcal > 0 ? (kcal - e.totalKcal) / e.totalKcal : 0;
    return { day: e.day, needKcal: e.totalKcal, plannedKcal: kcal, plannedCarbsG: carbsG, deviation: Math.round(deviation * 1000) / 1000, onTarget: Math.abs(deviation) <= 0.1 };
  });
}

/** Weight carried from the start (everything not bought on the way) and the summed price. */
export function shoppingTotals(items: ShoppingItem[]): { carriedWeightG: number; totalEur: number; confirmedEur: number } {
  let carriedWeightG = 0;
  let totalEur = 0;
  let confirmedEur = 0;
  for (const item of items) {
    if (item.shop !== 'Unterwegs nachkaufen') carriedWeightG += item.weightG;
    totalEur += item.priceEur;
    if (item.priceFrom === 'quelle') confirmedEur += item.priceEur;
  }
  return { carriedWeightG, totalEur: Math.round(totalEur * 100) / 100, confirmedEur: Math.round(confirmedEur * 100) / 100 };
}
