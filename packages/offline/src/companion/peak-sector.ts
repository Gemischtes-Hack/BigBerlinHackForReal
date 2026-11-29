import { haversineM } from '@wander/contracts';
import type { Position } from '@wander/contracts';
import type { Landmark } from './extras.ts';
import type { Lang } from './lang.ts';
import { normalize } from './rules.ts';

// "What is that peak on my left?": the side of the walker a question points
// to, and the named summit that stands out most on that side. Pure and
// deterministic: same position, direction and stored peaks, same answer.

export type PeakSide = 'left' | 'right' | 'ahead' | 'behind';

/** Sides as walkers say them; "right" alone (as in "is that right") does not count. */
const SIDES: [PeakSide, RegExp][] = [
  ['left', /\b(on|to|at|off) (my|our|the|your) left\b|\bleft (hand )?side\b|\bleft of (me|us)\b|\blefthand\b|\blinks\b|\blinker hand\b/],
  ['right', /\b(on|to|at|off) (my|our|the|your) right\b|\bright (hand )?side\b|\bright of (me|us)\b|\brighthand\b|\brechts\b|\brechter hand\b/],
  ['behind', /\bbehind\b|\bback there\b|\bat (my|our) back\b|\bhinter (uns|mir|euch)\b|\bhinten\b|\bim ruecken\b/],
  ['ahead', /\bahead\b|\bin front\b|\bstraight on\b|\bbefore us\b|\bvor (uns|mir|euch)\b|\bvorne?\b|\bgeradeaus\b/],
];

const PEAK_WORDS = /\b(peaks?|mountains?|summits?|pinnacles?|massif|berg|berge|gipfel|spitze|horn)\b/;
/** "what's that on my left": a pointing question without a peak word. */
const POINTING = /\b(whats|what is|what are|which is|which one|wie heisst|was ist)\b.*\b(that|this|those|these|das|dort|da)\b/;
/** Things on the ground a pointing question may be about instead. */
const NOT_A_PEAK = /\b(path|trail|way|route|track|hut|cabin|lake|river|stream|weg|pfad|route|huette|see|bach|fluss)\b/;

/** The side a sentence points to, or null. */
export function askedSide(sentence: string): PeakSide | null {
  const s = normalize(sentence);
  return SIDES.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** A question about the peak on one side of the walker ("that beautiful peak on my left"). */
export function isPeakSideQuestion(sentence: string): boolean {
  const s = normalize(sentence);
  return askedSide(sentence) !== null && (PEAK_WORDS.test(s) || (POINTING.test(s) && !NOT_A_PEAK.test(s)));
}

/** Bearing in degrees from `from` to `to`, 0 = north, clockwise. */
export function bearingTo(from: Position, to: Position): number {
  const rad = Math.PI / 180;
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

/** How far ahead along the route the direction of travel is read. */
const HEADING_LOOKAHEAD_M = 200;

/** Direction of travel at route point `index`: towards the route a little further on (at the end, from a little before). */
export function travelHeading(points: readonly { position: Position }[], index: number): number | null {
  const here = points[index]?.position;
  if (!here) return null;
  for (let j = index + 1; j < points.length; j += 1) {
    const next = points[j]!.position;
    if (haversineM(here, next) >= HEADING_LOOKAHEAD_M) return bearingTo(here, next);
  }
  for (let j = index - 1; j >= 0; j -= 1) {
    const before = points[j]!.position;
    if (haversineM(before, here) >= HEADING_LOOKAHEAD_M) return bearingTo(before, here);
  }
  return null;
}

/** Signed angle from the direction of travel, −180…180; negative is left. */
export function relativeAngle(heading: number, bearing: number): number {
  return ((bearing - heading + 540) % 360) - 180;
}

/** Whether a relative angle lies on that side: four quarters of 90° around the direction of travel. */
export function onSide(side: PeakSide, rel: number): boolean {
  switch (side) {
    case 'ahead':
      return Math.abs(rel) <= 45;
    case 'behind':
      return Math.abs(rel) > 135;
    case 'right':
      return rel > 45 && rel <= 135;
    case 'left':
      return rel < -45 && rel >= -135;
  }
}

/** Peaks further than this are left out: haze, and the stored list ends about 6 km off the route. */
export const VIEW_DISTANCE_M = 10_000;
/** Closer than this a "peak" is the slope you stand on. */
const MIN_DISTANCE_M = 300;

export interface SectorPeak {
  mark: Landmark;
  distanceM: number;
  bearingDeg: number;
  /** Signed angle from the direction of travel; negative is left. */
  relativeDeg: number;
  /** How much the summit stands out from here; higher first. */
  score: number;
}

/**
 * Named peaks on one side, the most prominent first. Prominence is the
 * summit's height plus 40 m for each degree it rises above the horizon from
 * here, so the big summit a few km off wins over a knoll close by, and a
 * near summit can still beat a slightly higher one far behind it. Summits
 * that barely clear the horizon (under 1°) go last.
 */
export function peaksOnSide(
  landmarks: readonly Landmark[],
  from: Position,
  hereElevationM: number,
  headingDeg: number,
  side: PeakSide,
  viewM = VIEW_DISTANCE_M,
): SectorPeak[] {
  return landmarks
    .filter((mark) => mark.kind === 'peak')
    .map((mark) => {
      const distanceM = haversineM(from, mark.position);
      const bearingDeg = bearingTo(from, mark.position);
      const rise = (mark.elevationM ?? hereElevationM) - hereElevationM;
      const angle = (Math.atan2(rise, Math.max(distanceM, 1)) * 180) / Math.PI;
      return { mark, distanceM, bearingDeg, relativeDeg: relativeAngle(headingDeg, bearingDeg), score: (mark.elevationM ?? hereElevationM) + 40 * angle - (angle < 1 ? 1000 : 0) };
    })
    .filter((entry) => entry.distanceM >= MIN_DISTANCE_M && entry.distanceM <= viewM && onSide(side, entry.relativeDeg))
    .sort((a, b) => b.score - a.score || a.distanceM - b.distanceM);
}

const SIDE_TEXT = {
  en: { left: 'on your left', right: 'on your right', ahead: 'ahead of you', behind: 'behind you' },
  de: { left: 'links von euch', right: 'rechts von euch', ahead: 'vor euch', behind: 'hinter euch' },
} as const;

/** Wording of the side answer; the numbers come formatted from the caller. */
export const PEAK_SIDE_MESSAGES = {
  en: {
    title: (side: PeakSide) => `Peak ${SIDE_TEXT.en[side]}`,
    pick: (name: string, ele: number | null, dist: string, dir: string) =>
      `${name}${ele === null ? '' : ` (${Math.round(ele)} m)`}, ${dist} to the ${dir}.`,
    also: (items: string) => `Also on that side: ${items}.`,
    none: (side: PeakSide, km: number) => `No named peak is stored ${SIDE_TEXT.en[side]} within ${km} km.`,
    heading: (dir: string, km: string) => `Walking ${dir} (direction of the route at km ${km}).`,
    source: 'Source: OpenStreetMap (natural=peak), stored with the tour.',
  },
  de: {
    title: (side: PeakSide) => `Gipfel ${SIDE_TEXT.de[side]}`,
    pick: (name: string, ele: number | null, dist: string, dir: string) =>
      `${name}${ele === null ? '' : ` (${Math.round(ele)} m)`}, ${dist} Richtung ${dir}.`,
    also: (items: string) => `Auf der Seite außerdem: ${items}.`,
    none: (side: PeakSide, km: number) => `${SIDE_TEXT.de[side][0]!.toUpperCase()}${SIDE_TEXT.de[side].slice(1)} ist im Umkreis von ${km} km kein benannter Gipfel gespeichert.`,
    heading: (dir: string, km: string) => `Gehrichtung ${dir} (Richtung der Route bei km ${km}).`,
    source: 'Quelle: OpenStreetMap (natural=peak), mit der Tour gespeichert.',
  },
} satisfies Record<Lang, unknown>;
