import { maxElevation, type TripSummary } from './trip.ts';

export const GEAR_CATEGORIES = ['Schlafen', 'Kleidung', 'Schuhe', 'Rucksack', 'Kochen', 'Navigation', 'Sicherheit', 'Wasser', 'Sonstiges'] as const;
export type GearCategory = (typeof GEAR_CATEGORIES)[number];

/** One piece of gear the hiker owns ("Mein Gear"). */
export interface MyGearItem {
  id: string;
  name: string;
  category: GearCategory;
  weightG?: number;
  note?: string;
}

/** Something the trip needs. */
export interface GearNeed {
  id: string;
  name: string;
  category: GearCategory;
  why: string;
  optional: boolean;
  /** German search query for current products. */
  query: string;
  /** Lower-case words that identify an owned item as this need. */
  keywords: string[];
  /** `regel`: deterministic base rules; `ki`: trip-specific, suggested by the model. */
  from: 'regel' | 'ki';
}

export const TIERS = ['Budget', 'Mittelklasse', 'Premium'] as const;
export type Tier = (typeof TIERS)[number];

/** A product recommendation that cites a retrieved search result. */
export interface TierPick {
  tier: Tier;
  product: string;
  brand: string;
  /** Null when no price appears in the cited source ("Preis nicht gefunden"). */
  priceEur: number | null;
  sourceUrl: string;
  sourceTitle: string;
  why: string;
  /** Set when the price comes from a separate shop or price-comparison page. */
  priceUrl?: string;
  priceTitle?: string;
}

export interface GearResearch {
  status: 'ok' | 'keine-treffer' | 'fehler' | 'nicht-recherchiert';
  picks: TierPick[];
  searchedAt?: string;
  reason?: string;
}

export interface GearLine extends GearNeed {
  owned: MyGearItem | null;
  research?: GearResearch;
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
}

const MAX_GEAR = 300;

export function sanitizeGear(raw: unknown, newId: () => string): MyGearItem[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: MyGearItem[] = [];
  const seen = new Set<string>();
  for (const entry of list.slice(0, MAX_GEAR)) {
    const src = (entry ?? {}) as Record<string, unknown>;
    const name = typeof src['name'] === 'string' ? src['name'].trim().slice(0, 120) : '';
    if (!name) continue;
    const category = GEAR_CATEGORIES.find((c) => c === src['category']) ?? 'Sonstiges';
    let id = typeof src['id'] === 'string' && /^[\w-]{1,40}$/.test(src['id']) ? src['id'] : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    const weight = src['weightG'];
    const note = typeof src['note'] === 'string' ? src['note'].trim().slice(0, 200) : '';
    out.push({
      id,
      name,
      category,
      ...(typeof weight === 'number' && Number.isFinite(weight) && weight > 0 && weight <= 50_000 ? { weightG: Math.round(weight) } : {}),
      ...(note ? { note } : {}),
    });
  }
  return out;
}

export const gearWeightG = (items: MyGearItem[]) => items.reduce((sum, i) => sum + (i.weightG ?? 0), 0);

type Rule = Omit<GearNeed, 'from' | 'optional' | 'query'> & { optional?: boolean; query?: string };

/**
 * Deterministic base list from days, nights, height and conditions. The model
 * may add trip-specific items on top; it never removes these.
 */
export function baseGearNeeds(trip: TripSummary): GearNeed[] {
  const c = trip.conditions ?? {};
  const wet = c.wet === true;
  const snow = c.snow === true;
  const glacier = c.glacier === true;
  const viaFerrata = c.viaFerrata === true;
  const top = maxElevation(trip);
  const multiDay = trip.days.length > 1;
  const tent = trip.days.some((d) => d.overnight === 'tent');
  const hut = trip.days.some((d) => d.overnight === 'hut');
  const longDay = trip.days.some((d) => d.hours >= 6);
  const bigAscent = trip.days.some((d) => d.ascentM >= 800 || d.descentM >= 800);
  const cold = (c.minTempC ?? 99) < 5 || top >= 2500;
  const freezing = (c.minTempC ?? 99) <= 0;
  const alpine = top >= 1500;
  const year = Number(trip.startDate.slice(0, 4)) || new Date().getFullYear();
  const litres = tent ? '50–65 l' : multiDay ? '30–40 l' : '20–30 l';

  const rules: (Rule | false)[] = [
    { id: 'rucksack', name: `Wanderrucksack ${litres}`, category: 'Rucksack', why: tent ? 'Zelt, Schlafsack und Essen müssen hinein.' : multiDay ? 'Für Wechselkleidung und Hüttenschlafsack.' : 'Für Proviant, Wasser und Wetterschutz.', keywords: ['rucksack', 'pack'], query: `bester Wanderrucksack ${litres} ${year} Test Preis` },
    { id: 'schuhe', name: alpine || bigAscent ? 'Bergschuhe (knöchelhoch)' : 'Wanderschuhe', category: 'Schuhe', why: alpine ? 'Steile, steinige Wege verlangen Halt und Profil.' : 'Gutes Profil auf nassen Wegen.', keywords: ['schuh', 'stiefel', 'boot'], query: `beste ${alpine ? 'Bergschuhe' : 'Wanderschuhe'} ${year} Test Preis` },
    { id: 'regenjacke', name: 'Regenjacke (wasserdicht)', category: 'Kleidung', why: 'Wetter in den Bergen kann schnell umschlagen.', keywords: ['regenjacke', 'hardshell', 'regen', 'gore'], query: `beste Regenjacke Wandern ${year} Test Preis` },
    (cold || alpine) && { id: 'isojacke', name: freezing ? 'Daunenjacke' : 'Isolationsjacke', category: 'Kleidung', why: freezing ? `Bis ${c.minTempC} °C in Pausen und am Abend.` : `Am höchsten Punkt (${top} m) ist es deutlich kälter.`, keywords: ['daune', 'isojacke', 'isolation', 'primaloft', 'fleece', 'jacke'], query: `beste leichte ${freezing ? 'Daunenjacke' : 'Isolationsjacke'} ${year} Test Preis` },
    freezing && { id: 'muetze-handschuhe', name: 'Mütze und Handschuhe', category: 'Kleidung', why: 'Frost am Morgen oder auf dem Gipfel.', keywords: ['mütze', 'handschuh', 'beanie'], query: `Handschuhe Wandern warm ${year} Test Preis` },
    wet && { id: 'regenhose', name: 'Regenhose', category: 'Kleidung', why: 'Regen ist angesagt.', keywords: ['regenhose', 'überhose'], query: `beste Regenhose Wandern ${year} Test Preis` },
    wet && { id: 'regenhuelle', name: 'Regenhülle für den Rucksack', category: 'Rucksack', why: 'Hält den Inhalt trocken.', keywords: ['regenhülle', 'raincover', 'packsack'], optional: true, query: `Rucksack Regenhülle ${year} Preis` },
    { id: 'erste-hilfe', name: 'Erste-Hilfe-Set mit Rettungsdecke', category: 'Sicherheit', why: 'Blasen, Schürfwunden, Notfall.', keywords: ['erste', 'hilfe', 'verband', 'rettungsdecke', 'first aid'], query: `Erste Hilfe Set Wandern ${year} Test Preis` },
    (multiDay || longDay) && { id: 'stirnlampe', name: 'Stirnlampe', category: 'Sicherheit', why: longDay ? 'Lange Etappe, falls es dunkel wird.' : 'Für Hütte, frühen Start und Notfall.', keywords: ['stirnlampe', 'lampe', 'headlamp'], query: `beste Stirnlampe ${year} Test Preis` },
    { id: 'navigation', name: 'Offline-Karte oder Papierkarte', category: 'Navigation', why: 'Kein verlässlicher Empfang in den Bergen.', keywords: ['karte', 'kompass', 'gps', 'navi'], optional: true, query: `Wanderkarte ${trip.region || 'Alpen'} 1:25000 Preis` },
    { id: 'wasser', name: 'Trinkflasche oder Trinkblase (mind. 1,5 l)', category: 'Wasser', why: 'Genug trinken bei Anstiegen.', keywords: ['flasche', 'trinkblase', 'trink', 'bottle', 'nalgene'], query: `Trinkflasche Wandern leicht ${year} Test Preis` },
    alpine && { id: 'sonnenschutz', name: 'Sonnenbrille und Sonnencreme', category: 'Sonstiges', why: 'UV-Strahlung nimmt mit der Höhe zu.', keywords: ['sonnenbrille', 'sonnencreme', 'sonnen'], query: `Sonnenbrille Bergsport Kategorie 3 ${year} Test Preis` },
    bigAscent && { id: 'stoecke', name: 'Trekkingstöcke', category: 'Sonstiges', why: 'Entlasten die Knie bei viel Auf- und Abstieg.', keywords: ['stock', 'stöcke', 'pole'], optional: true, query: `beste Trekkingstöcke ${year} Test Preis` },
    hut && { id: 'huettenschlafsack', name: 'Hüttenschlafsack', category: 'Schlafen', why: 'Auf Alpenvereinshütten Pflicht.', keywords: ['hüttenschlafsack', 'inlett', 'inlay', 'liner'], query: `Hüttenschlafsack leicht ${year} Test Preis` },
    hut && { id: 'ohrstoepsel', name: 'Ohrstöpsel', category: 'Schlafen', why: 'Lager sind laut.', keywords: ['ohrstöpsel', 'oropax'], optional: true, query: `Ohrstöpsel Schlafen Preis` },
    tent && { id: 'zelt', name: 'Zelt (leicht)', category: 'Schlafen', why: 'Übernachtung im Zelt.', keywords: ['zelt', 'tent', 'tarp'], query: `bestes leichtes Trekkingzelt ${year} Test Preis` },
    tent && { id: 'schlafsack', name: freezing ? 'Schlafsack (Komfort unter 0 °C)' : 'Schlafsack', category: 'Schlafen', why: 'Nachts kühlt es stark ab.', keywords: ['schlafsack', 'sleeping bag', 'quilt'], query: `bester Schlafsack Trekking leicht ${year} Test Preis` },
    tent && { id: 'isomatte', name: 'Isomatte', category: 'Schlafen', why: 'Isoliert gegen den kalten Boden.', keywords: ['isomatte', 'matte', 'pad'], query: `beste Isomatte Trekking ${year} Test Preis` },
    tent && { id: 'kocher', name: 'Kocher mit Gaskartusche', category: 'Kochen', why: 'Warme Mahlzeiten und Wasser kochen.', keywords: ['kocher', 'stove', 'gas'], query: `bester Gaskocher Trekking ${year} Test Preis` },
    tent && { id: 'topf', name: 'Topf und Besteck', category: 'Kochen', why: 'Für warme Mahlzeiten.', keywords: ['topf', 'pot', 'besteck', 'göffel', 'löffel'], query: `Trekking Topf Titan ${year} Preis` },
    tent && { id: 'wasserfilter', name: 'Wasserfilter', category: 'Wasser', why: 'Wasser aus Bächen aufbereiten.', keywords: ['filter', 'sawyer', 'katadyn'], query: `bester Wasserfilter Outdoor ${year} Test Preis` },
    (snow || freezing) && { id: 'groedel', name: 'Grödel (Spikes)', category: 'Sicherheit', why: 'Schnee oder Eis auf dem Weg.', keywords: ['grödel', 'spikes', 'kette'], query: `Grödel Schuhketten Test ${year} Preis` },
    snow && { id: 'gamaschen', name: 'Gamaschen', category: 'Kleidung', why: 'Hält Schnee aus den Schuhen.', keywords: ['gamasche', 'gaiter'], optional: true, query: `Gamaschen Wandern ${year} Preis` },
    glacier && { id: 'gletscher', name: 'Steigeisen, Pickel und Gurt', category: 'Sicherheit', why: 'Gletscher: nur mit Ausbildung oder Bergführer.', keywords: ['steigeisen', 'pickel', 'gurt'], query: `Steigeisen Hochtour ${year} Test Preis` },
    viaFerrata && { id: 'klettersteigset', name: 'Klettersteigset', category: 'Sicherheit', why: 'Pflicht am Klettersteig (mit Gurt).', keywords: ['klettersteig', 'kss'], query: `bestes Klettersteigset ${year} Test Preis` },
    (viaFerrata || glacier) && { id: 'helm', name: 'Kletterhelm', category: 'Sicherheit', why: 'Steinschlag.', keywords: ['helm'], query: `Kletterhelm Test ${year} Preis` },
  ];
  return rules.filter((r): r is Rule => Boolean(r)).map((r) => ({ ...r, optional: r.optional ?? false, query: r.query ?? `${r.name} ${year} Test Preis`, from: 'regel' as const }));
}

const norm = (s: string) => s.toLowerCase().normalize('NFC');

/** Deterministic match: an owned item of the same category whose name contains one of the need's keywords. */
export function matchOwned(needs: GearNeed[], owned: MyGearItem[]): Map<string, MyGearItem> {
  const found = new Map<string, MyGearItem>();
  const used = new Set<string>();
  for (const need of needs) {
    const hit = owned.find((o) => !used.has(o.id) && o.category === need.category && need.keywords.some((k) => norm(o.name).includes(k)))
      ?? owned.find((o) => !used.has(o.id) && need.keywords.some((k) => k.length >= 5 && norm(o.name).includes(k)));
    if (hit) {
      found.set(need.id, hit);
      used.add(hit.id);
    }
  }
  return found;
}

/**
 * True when `price` (EUR) is written in `text`: decimals as "129,95"/"129.95",
 * whole euros only next to a currency sign ("129 €", "€ 129", "129,- €", "EUR 129").
 */
export function priceAppears(price: number, text: string): boolean {
  if (!(price > 0)) return false;
  const whole = Math.floor(price);
  const cents = Math.round((price - whole) * 100);
  const thousands = whole >= 1000 ? `(?:${whole}|${String(whole).replace(/\B(?=(\d{3})+$)/g, '.')})` : String(whole);
  const edge = '(?<![\\d.,])';
  if (cents !== 0) {
    const c = String(cents).padStart(2, '0');
    return new RegExp(`${edge}${thousands}[.,]${c}(?!\\d)`).test(text);
  }
  const amount = `${edge}${thousands}(?:[.,](?:00|-|–))?`;
  const currency = '(?:€|eur\\b|euro\\b)';
  return new RegExp(`${amount}\\s?${currency}`, 'i').test(text) || new RegExp(`${currency}\\s?${thousands}(?![\\d])`, 'i').test(text);
}

const GENERIC = new Set(['herren', 'damen', 'unisex', 'jacke', 'schuh', 'schuhe', 'test', 'preis', 'neu', 'the', 'und', 'mit', 'für', 'von']);

/** True when the brand and most distinctive words of the product name appear in `text`. */
export function productAppears(product: string, brand: string, text: string): boolean {
  const hay = norm(text);
  const b = norm(brand).trim();
  if (b && !hay.includes(b)) return false;
  const words = norm(product)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !GENERIC.has(w) && !b.split(/\s+/).includes(w));
  if (words.length === 0) return Boolean(b);
  const hits = words.filter((w) => hay.includes(w)).length;
  return hits / words.length >= 0.5;
}

/**
 * Keeps only picks that cite a retrieved result and whose product appears in
 * it; a price survives only when it is written in that source. At most one
 * pick per tier, in tier order.
 */
export function validatePicks(raw: unknown, results: SearchResult[]): TierPick[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { tiers?: unknown }).tiers) ? (raw as { tiers: unknown[] }).tiers : [];
  const byUrl = new Map(results.map((r) => [r.url, r]));
  const out = new Map<Tier, TierPick>();
  for (const entry of list) {
    const src = (entry ?? {}) as Record<string, unknown>;
    const tier = TIERS.find((t) => t === src['tier']);
    const url = typeof src['sourceUrl'] === 'string' ? src['sourceUrl'].trim() : '';
    const source = byUrl.get(url);
    const product = typeof src['product'] === 'string' ? src['product'].trim().slice(0, 120) : '';
    const brand = typeof src['brand'] === 'string' ? src['brand'].trim().slice(0, 60) : '';
    if (!tier || !source || !product || out.has(tier)) continue;
    const text = `${source.title}\n${source.content}`;
    if (!productAppears(product, brand, text)) continue;
    const price = typeof src['priceEur'] === 'number' && Number.isFinite(src['priceEur']) ? Math.round(src['priceEur'] * 100) / 100 : null;
    out.set(tier, {
      tier,
      product,
      brand,
      priceEur: price !== null && priceAppears(price, text) ? price : null,
      sourceUrl: source.url,
      sourceTitle: source.title.slice(0, 160),
      why: typeof src['why'] === 'string' ? src['why'].trim().slice(0, 200) : '',
    });
  }
  return TIERS.flatMap((t) => (out.has(t) ? [out.get(t)!] : []));
}

/** German shops and price comparisons asked when a recommendation's source names no price. */
export const PRICE_DOMAINS = [
  'idealo.de', 'geizhals.de', 'bergfreunde.de', 'globetrotter.de', 'bergzeit.de', 'campz.de',
  'sport-schuster.de', 'sportscheck.com', 'decathlon.de', 'intersport.de', 'amazon.de', 'outdoor-renner.de',
];

const PRICE = /(?:(\d{1,4}(?:\.\d{3})?(?:[.,]\d{2})?|\d{1,4}),?-?\s?(?:€|eur\b|euro\b))|(?:(?:€|eur\b)\s?(\d{1,4}(?:[.,]\d{2})?))/gi;

/**
 * The first euro price written shortly after the product's distinctive name
 * on a page that names brand and product. Null when no such price is written.
 * Prices outside 5–3000 EUR are ignored (shipping, bundles, typos).
 */
export function priceFromResults(product: string, brand: string, results: readonly SearchResult[]): { priceEur: number; url: string; title: string } | null {
  const words = norm(product).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !GENERIC.has(w) && w !== norm(brand).trim());
  const anchor = words[0];
  for (const result of results) {
    const text = `${result.title}\n${result.content}`;
    if (!productAppears(product, brand, text)) continue;
    const hay = norm(text);
    const at = anchor ? hay.indexOf(anchor) : hay.indexOf(norm(brand).trim());
    if (at < 0) continue;
    // Start after the whole product name, so model numbers ("Brenta 30") are not read as prices.
    let end = at;
    for (const token of norm(product).split(/[^\p{L}\p{N}]+/u).filter(Boolean)) {
      const pos = hay.indexOf(token, end);
      if (pos >= 0 && pos - end <= 40) end = pos + token.length;
    }
    const window = text.slice(end, end + 400);
    for (const match of window.matchAll(PRICE)) {
      const raw = (match[1] ?? match[2] ?? '').replace(/\.(?=\d{3}\b)/, '').replace(',', '.');
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 5 && value <= 3000) {
        return { priceEur: Math.round(value * 100) / 100, url: result.url, title: result.title.slice(0, 160) };
      }
    }
  }
  return null;
}

/** Missing required items first, then optional ones; at most `limit`. */
export function toResearch(lines: GearLine[], limit = 8): GearLine[] {
  const missing = lines.filter((l) => !l.owned);
  return [...missing.filter((l) => !l.optional), ...missing.filter((l) => l.optional)].slice(0, limit);
}
