import type { EvidenceStatus, HazardCategory } from '@wander/contracts';
import { EVIDENCE_STATUS_LABEL_DE } from '@wander/contracts';
import type { Lang } from './lang.ts';

// Every sentence the answers can say, in German and English.

export function dur(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const hhmm = (min: number): string => {
  const r = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
};

/** YYYY-MM-DD as DD.MM.YYYY. */
export const dmy = (date: string): string => date.split('-').reverse().join('.');

const CATEGORY: Record<HazardCategory, [string, string]> = {
  steep_trail: ['steiler Weg', 'steep trail'],
  exposure: ['Ausgesetztheit', 'exposure'],
  via_ferrata: ['Klettersteig', 'via ferrata'],
  glacier: ['Gletscher', 'glacier'],
  scree: ['Geröll', 'scree'],
  storm: ['Sturm', 'storm'],
  lightning: ['Gewitter', 'lightning'],
  heat: ['Hitze', 'heat'],
  cold: ['Kälte', 'cold'],
  fog: ['Nebel', 'fog'],
  darkness: ['Dunkelheit', 'darkness'],
  recent_snow: ['Neuschnee', 'recent snow'],
  rain_on_snow: ['Regen auf Schnee', 'rain on snow'],
  icing: ['Vereisung', 'icing'],
};

const STATUS_EN: Record<EvidenceStatus, string> = {
  ok: 'checked',
  stale: 'out of date',
  unavailable: 'not checked',
  unsupported_region: 'not checked',
  not_checked: 'not checked',
};

export type PlaceKind = 'wasser' | 'huette' | 'einkehr' | 'unterstand' | 'haltestelle' | 'wc';

function make(lang: Lang) {
  const de = lang === 'de';
  const n = (value: number, digits = 1): string => {
    const s = value.toLocaleString(de ? 'de-DE' : 'en-GB', { maximumFractionDigits: digits });
    return /^-0([.,]0*)?$/.test(s) ? '0' : s;
  };
  /** "km 7–7,2"; one number when both ends round the same ("km 7", not "km 7–7"). */
  const kmRange = (from: number, to: number): string => (n(from) === n(to) ? `km ${n(from)}` : `km ${n(from)}–${n(to)}`);
  const dist = (km: number): string =>
    km < 0.005 ? '0 m' : km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${n(km)} km`;
  const clock = (min: number): string =>
    Math.round(min) >= 1440 ? `${hhmm(min)} (${de ? 'nach Mitternacht' : 'after midnight'})` : hhmm(min);
  const span = (lo: number, hi: number, unit: string, digits = 0): string =>
    n(lo, digits) === n(hi, digits)
      ? `${n(lo, digits)} ${unit}`
      : `${n(lo, digits)} ${de ? 'bis' : 'to'} ${n(hi, digits)} ${unit}`;

  return {
    lang,
    n,
    kmRange,
    dist,
    dur,
    clock,
    span,
    category: (category: HazardCategory) => CATEGORY[category][de ? 0 : 1],
    status: (status: EvidenceStatus) => (de ? EVIDENCE_STATUS_LABEL_DE[status] : STATUS_EN[status]),
    stampLocale: de ? 'de-DE' : 'en-GB',
    compass: de
      ? ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten']
      : ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'],
    numbers: [
      { number: '112', label: de ? 'Notruf (ganz Europa)' : 'Emergency (all of Europe)' },
      { number: '1414', label: de ? 'Rega (Schweiz)' : 'Rega air rescue (Switzerland)' },
      { number: '140', label: de ? 'Alpinnotruf (Österreich)' : 'Mountain rescue (Austria)' },
    ],

    // emergency
    emergencyTitle: de ? 'Notruf 112' : 'Call 112',
    call112: de
      ? 'Ruf jetzt 112 an. 112 geht in ganz Europa, auch ohne SIM und über fremde Netze.'
      : 'Call 112 now. 112 works across Europe, also without a SIM and over other networks.',
    latLon: de ? 'Breite, Länge (WGS84)' : 'latitude, longitude (WGS84)',
    accuracy: (m: number) => (de ? `auf etwa ${m} m genau` : `accurate to about ${m} m`),
    justMeasured: de ? 'gerade gemessen' : 'just measured',
    measuredAgo: (d: string) => (de ? `vor ${d} gemessen` : `measured ${d} ago`),
    yourPosition: (coords: string, note: string) =>
      de ? `Dein gemessener Standort: ${coords} (${note}).` : `Your measured position: ${coords} (${note}).`,
    positionDenied: de
      ? 'Standort nicht verfügbar: Zugriff auf den Standort ist nicht erlaubt.'
      : 'Position unavailable: access to location is not allowed.',
    positionUnavailable: de ? 'Standort nicht verfügbar: kein GPS-Fix.' : 'Position unavailable: no GPS fix.',
    positionPending: de ? 'Standort wird noch gemessen.' : 'Position is still being measured.',
    tellWhere: de
      ? 'Sag, wo ihr zuletzt wart und wohin ihr gegangen seid.'
      : 'Say where you last were and which way you went.',
    noSignal: de
      ? 'Kein Netz: wenn möglich höher oder ins Freie gehen und erneut versuchen.'
      : 'No signal: if you can, move higher or into the open and try again.',

    // where and when
    otherDay: (planned: string, today: string) =>
      de
        ? `Die Tour ist für den ${dmy(planned)} geplant, heute ist der ${dmy(today)}. Gerechnet ab dem Start im geplanten Tempo.`
        : `The tour is planned for ${dmy(planned)}, today is ${dmy(today)}. Computed from the start at the planned pace.`,
    manualKm: (km: number) => (de ? `Standort von Hand gesetzt: km ${n(km)}.` : `Position set by hand: km ${n(km)}.`),
    plannedSpot: de
      ? 'Kein GPS-Standort: gerechnet mit der Stelle, an der ihr laut Plan jetzt wärt.'
      : 'No GPS position: using the spot where you would be by the plan now.',
    demoSpot: (d: string) =>
      de
        ? `Demo-Position: Du bist nicht auf dieser Route (${d} entfernt). Gerechnet mit der Stelle, an der ihr laut Plan jetzt wärt.`
        : `Demo position: you are not on this route (${d} away). Using the spot where you would be by the plan now.`,
    notOnTour: (d: string) =>
      de
        ? `Du bist nicht auf dieser Tour (${d} entfernt). Antworten beziehen sich auf den Start der Tour.`
        : `You are not on this tour (${d} away). Answers refer to the start of the tour.`,
    offRoute: (d: string) =>
      de
        ? `Ihr seid etwa ${d} neben der gespeicherten Route. Alles gilt ab dem nächsten Punkt der Route.`
        : `You are about ${d} off the saved route. Everything counts from the nearest point of the route.`,
    synthetic: de
      ? 'Beispieldaten, erfunden und nicht zur Navigation geeignet.'
      : 'Example data, invented and not for navigation.',
    savedState: (when: string) =>
      de
        ? `Stand beim Speichern (${when}). Was sich seither geändert hat, ist nicht bekannt.`
        : `As saved (${when}). Anything that changed since is not known.`,
    plannedPace: de ? 'Gerechnet mit dem geplanten Tempo ab hier.' : 'Computed at the planned pace from here.',
    profilePace: (kind: 'leisurely' | 'child', factor: string) =>
      de
        ? `Gerechnet mit deinem Tempo aus dem Profil (${kind === 'child' ? 'mit Kindern' : 'gemütlich'}: Gehzeiten × ${factor}) ab hier.`
        : `Computed at your pace from your profile (${kind === 'child' ? 'with children' : 'leisurely'}: walking times × ${factor}) from here.`,
    plannedTimes: de ? 'Zeiten nach dem gespeicherten Zeitplan der Tour.' : "Times follow the tour's saved schedule.",

    // daylight
    sunStored: (date: string, detail: string | null) =>
      de
        ? `Sonnenzeiten für den ${dmy(date)} aus der Tour${detail ? `: ${detail}` : '.'}`
        : `Sun times for ${dmy(date)} from the tour${detail ? `: ${detail}` : '.'}`,
    sunOnDevice: (date: string) =>
      de
        ? `Für den ${dmy(date)} sind keine Sonnenzeiten gespeichert; auf dem Gerät berechnet.`
        : `No sun times are saved for ${dmy(date)}; computed on the device.`,
    sunUnknown: de ? 'Sonnenuntergang nicht bekannt.' : 'Sunset not known.',
    sunriseUnknown: de ? 'Sonnenaufgang nicht bekannt.' : 'Sunrise not known.',
    horizon: de
      ? 'Sonnenuntergang bei freiem Horizont; im Wald, in Schluchten und hinter Bergen wird es früher dunkel.'
      : 'Sunset at a free horizon; in forests, gorges and behind mountains it gets dark earlier.',
    afterSunset: (d: string, set: string) =>
      de
        ? `Das ist ${d} nach Sonnenuntergang (${set}). Stirnlampe nötig.`
        : `That is ${d} after sunset (${set}). You will need a headlamp.`,
    reserve: (set: string, d: string) =>
      de ? `Sonnenuntergang ${set}, also ${d} Reserve.` : `Sunset ${set}, so ${d} to spare.`,
    thinReserve: (min: number) =>
      de
        ? ` Das ist weniger als die geplanten ${min} min Reserve.`
        : ` That is less than the planned ${min} min reserve.`,
    sunriseTitle: de ? 'Sonnenaufgang' : 'Sunrise',
    sunriseLine: (at: string) => (de ? `Die Sonne geht um ${at} auf.` : `The sun rises at ${at}.`),
    daylightTitle: de ? 'Tageslicht' : 'Daylight',
    beforeDarkTitle: de ? 'Ankunft vor Dunkelheit' : 'Arriving before dark',
    atPace: (at: string, end: string) =>
      de ? `Im geplanten Tempo seid ihr gegen ${at} in ${end}.` : `At the planned pace you reach ${end} around ${at}.`,
    sunsetIn: (at: string, d: string) =>
      de ? `Sonnenuntergang um ${at}, also in ${d}.` : `Sunset at ${at}, so in ${d}.`,
    sunsetAgo: (at: string, d: string) =>
      de ? `Sonnenuntergang um ${at}, vor ${d}.` : `Sunset was at ${at}, ${d} ago.`,

    // hazards
    hazard: (from: number, to: number, stage: string, title: string, severe: boolean, window: string | null) =>
      `${kmRange(from, to)} (${stage}): ${title} (${severe ? (de ? 'Gefahr' : 'hazard') : de ? 'Vorsicht' : 'caution'}${window ? `, ${window}` : ''})`,
    windowUntil: (at: string) => (de ? `bis ${at}` : `until ${at}`),
    windowFrom: (at: string) => (de ? `ab ${at}` : `from ${at}`),
    windowBetween: (from: string, to: string) => (from === to ? (de ? 'ganztägig' : 'all day') : `${from}–${to}`),
    unassessed: (stage: string, categories: string, reason: string) =>
      de ? `${stage}: ${categories} nicht beurteilt. ${reason}` : `${stage}: ${categories} not assessed. ${reason}`,

    // ways
    wayDown: (name: string, behind: boolean) =>
      de ? `${name}${behind ? ' (ein Stück zurück)' : ''}` : `${name}${behind ? ' (a bit back)' : ''}`,
    waysMeasured: de
      ? 'Abstiege wurden beim Planen gemessen; ob sie heute begehbar sind, ist nicht bekannt.'
      : 'Ways down were measured when planning; whether they are passable today is not known.',
    mapState: de ? 'Stand der Karte beim Speichern, nicht vor Ort geprüft.' : 'Map as saved, not checked on site.',
    wayOn: (end: string) => (de ? `Weiter nach ${end}` : `On to ${end}`),
    wayBack: (start: string) => (de ? `Zurück nach ${start}` : `Back to ${start}`),
    wayLine: (k: number, name: string, d: string, t: string, up: number, down: number, at: string) =>
      de
        ? `${k}. ${name}: ${d}, ${t}, ${up} m hinauf, ${down} m hinunter, an um ${at}.`
        : `${k}. ${name}: ${d}, ${t}, ${up} m up, ${down} m down, arriving ${at}.`,
    waySpots: (k: number) =>
      de
        ? ` ${k} gespeicherte ${k === 1 ? 'Stelle' : 'Stellen'} auf dem Stück.`
        : ` ${k} saved ${k === 1 ? 'spot' : 'spots'} on this part.`,
    waysNotSaved: de
      ? 'Abstiege abseits der Route sind nicht gespeichert; es kann kürzere geben.'
      : 'Ways down off the route are not saved; there may be shorter ones.',
    backTime: de
      ? 'Rückweg mit der geplanten Zeit des Hinwegs gerechnet; bergab geht es meist schneller, bergauf langsamer.'
      : 'The way back uses the planned time of the way out; downhill is usually faster, uphill slower.',

    // delay and pause
    scheduleTitle: de ? 'Zeitplan' : 'Schedule',
    plannedWas: (end: string, at: string, d: string, late: boolean, now: string) =>
      de
        ? `Geplant war ${end} um ${at}. Mit ${d} ${late ? 'Verspätung' : 'Vorsprung'}: gegen ${now}.`
        : `${end} was planned for ${at}. With ${d} ${late ? 'delay' : 'ahead'}: around ${now}.`,
    byGps: (at: string, diff: number) =>
      de
        ? `Nach Standort und Uhrzeit: an gegen ${at} (${Math.abs(diff) < 5 ? 'im Plan' : `${dur(Math.abs(diff))} ${diff > 0 ? 'später' : 'früher'} als geplant`}).`
        : `By position and time: arriving around ${at} (${Math.abs(diff) < 5 ? 'on schedule' : `${dur(Math.abs(diff))} ${diff > 0 ? 'later' : 'earlier'} than planned`}).`,
    askMinutes: de
      ? 'Sag, um wie viele Minuten ihr verschoben seid, oder schalte GPS ein.'
      : 'Say how many minutes you are off, or turn on GPS.',
    waysFromHere: de ? 'Wege von hier:' : 'Ways from here:',
    weatherForPlan: de
      ? 'Das gespeicherte Wetter gilt für die geplanten Zeiten, nicht für die neuen.'
      : 'The saved weather is for the planned times, not the new ones.',
    pauseTitle: de ? 'Pause' : 'Break',
    pauseDefault: de ? 'Ohne Angabe gerechnet mit 15 min.' : 'No length given, using 15 min.',
    pauseLine: (d: string, at: string, end: string) =>
      de ? `Mit ${d} Pause seid ihr gegen ${at} in ${end}.` : `With a ${d} break you reach ${end} around ${at}.`,
    breaksUnknown: de
      ? 'Ob der Zeitplan schon Pausen enthält, ist nicht gespeichert; jede weitere Pause kommt dazu.'
      : 'Whether the schedule already holds breaks is not saved; every extra break adds to it.',

    // descent and turning back
    quickestDown: de ? 'Schnellster Weg hinunter' : 'Quickest way down',
    gentlestDown: de ? 'Weg mit dem wenigsten Abstieg' : 'Way with the least descent',
    slower: de
      ? 'Zeiten gelten für normales Tempo; rechnet mit deutlich mehr.'
      : 'Times are for a normal pace; expect much longer.',
    cannotWalk: de ? 'Wenn jemand nicht mehr gehen kann: Notruf 112.' : 'If someone cannot walk any more: call 112.',
    turnTitle: de ? 'Umkehren' : 'Turning back',
    backLine: (start: string, d: string, t: string, at: string) =>
      de ? `Zurück nach ${start}: ${d}, ${t}, an um ${at}.` : `Back to ${start}: ${d}, ${t}, arriving ${at}.`,
    turnBy: (at: string) =>
      de
        ? `Um vor Sonnenuntergang zurück zu sein, spätestens um ${at} umkehren.`
        : `To be back before sunset, turn around by ${at} at the latest.`,
    noDaylightBack: de
      ? 'Für den ganzen Rückweg reicht das Tageslicht nicht mehr.'
      : 'There is not enough daylight left for the whole way back.',
    onWayBack: de ? 'Auf dem Rückweg gespeichert:' : 'Saved on the way back:',

    // arrival
    arrivalTitle: de ? 'Ankunft' : 'Arrival',
    arriveAt: (name: string, at: string) => (de ? `${name}: gegen ${at}.` : `${name}: around ${at}.`),
    arriveIn: (name: string, dist: string, d: string, at: string) =>
      de ? `${name}: ${dist}, in ${d}, gegen ${at}.` : `${name}: ${dist}, in ${d}, around ${at}.`,
    onNextStage: (name: string, end: string, dist: string, today: string, tomorrow: string) =>
      de
        ? `${name} liegt auf der nächsten Etappe: ${dist} von hier über ${end}. Bis ${end} noch ${today}, dann etwa ${tomorrow}.`
        : `${name} is on the next stage: ${dist} from here via ${end}. ${today} to ${end}, then about ${tomorrow}.`,
    onLaterStage: (name: string, stage: number) =>
      de
        ? `${name} liegt auf Etappe ${stage}, nicht auf der heutigen oder der nächsten. Wähle oben Etappe ${stage}, dann rechne ich von dort.`
        : `${name} is on stage ${stage}, not today's or the next one. Pick stage ${stage} above and I count from there.`,
    nextStageOvernight: de
      ? 'Die Zeit für die nächste Etappe ist die geplante Gehzeit ab ihrem Start, ohne Übernachtung.'
      : 'The time for the next stage is its planned walking time from its start, without the night in between.',
    highest: (ele: number, km: number) =>
      de ? `Höchster Punkt (${ele} m, km ${n(km)})` : `Highest point (${ele} m, km ${n(km)})`,
    winterRoom: (status: 'available' | 'unavailable' | 'unknown', places: number | null, confirmed: boolean) => {
      const size = places ? (de ? ` (${places} Plätze)` : ` (${places} places)`) : '';
      if (status === 'available') return de ? `Winterraum${size} laut Quelle offen.` : `Winter room${size} open according to the source.`;
      if (status === 'unavailable') return de ? `Winterraum${size} laut Quelle geschlossen.` : `Winter room${size} closed according to the source.`;
      return de
        ? `Winterraum${size}: ${confirmed ? 'Öffnung unbekannt' : 'nur in Sekundärquellen erwähnt, nicht bestätigt'}.`
        : `Winter room${size}: ${confirmed ? 'opening unknown' : 'only mentioned in secondary sources, not confirmed'}.`;
    },
    headsHazardNow: (name: string, from: number, to: number) =>
      de ? `Jetzt auf: ${name} (${kmRange(from, to)})` : `Now on: ${name} (${kmRange(from, to)})`,
    headsHazardSoon: (name: string, d: string, from: number, to: number) =>
      de ? `${name} in etwa ${d} (${kmRange(from, to)})` : `${name} in about ${d} (${kmRange(from, to)})`,
    headsNoCoverage: (from: number, to: number, d: string | null) =>
      de
        ? `Kein Mobilnetz ${kmRange(from, to)}${d ? ` (in etwa ${d})` : ' (jetzt)'}: 112 geht nur, wo ein Netz ist.`
        : `No mobile coverage ${kmRange(from, to)}${d ? ` (in about ${d})` : ' (now)'}: 112 needs some network.`,
    headsLastTrain: (stop: string, last: string, at: string) =>
      de
        ? `Letzte Abfahrt ab ${stop} um ${last}; auf dem schnellsten Weg dorthin an um ${at}.`
        : `Last departure from ${stop} at ${last}; by the quickest way there you arrive at ${at}.`,
    headsDusk: (late: boolean, set: string) =>
      de
        ? late
          ? `Ankunft nach Sonnenuntergang (${set}) bei diesem Tempo.`
          : `Weniger als 60 min Tageslicht-Reserve bei Ankunft (Sonnenuntergang ${set}).`
        : late
          ? `Arrival after sunset (${set}) at this pace.`
          : `Daylight reserve below 60 min at arrival (sunset ${set}).`,
    passAt: (name: string, ele: number | null, km: number) =>
      ele === null ? `${name} (km ${n(km)})` : `${name} (${Math.round(ele)} m, km ${n(km)})`,
    behind: (name: string) => (de ? `${name}: liegt schon hinter euch.` : `${name}: already behind you.`),

    // places
    place: (de
      ? {
          wasser: ['Wasserstelle', 'Wasserstellen'],
          huette: ['Hütte', 'Hütten'],
          einkehr: ['Einkehr', 'Einkehrmöglichkeiten'],
          unterstand: ['Unterstand', 'Unterstände'],
          haltestelle: ['Haltestelle', 'Haltestellen'],
          wc: ['WC', 'WCs'],
        }
      : {
          wasser: ['Water', 'water points'],
          huette: ['Hut', 'huts'],
          einkehr: ['Food and drink', 'places to eat'],
          unterstand: ['Shelter', 'shelters'],
          haltestelle: ['Stop', 'transit stops'],
          wc: ['Toilet', 'toilets'],
        }) as Record<PlaceKind, [string, string]>,
    noTimetable: de
      ? 'Für diese Tour ist kein Fahrplan gespeichert. Prüft die Abfahrten vor dem Losgehen.'
      : 'No timetable is stored for this tour. Check departures before you go.',
    placesNotSaved: (many: string) =>
      de ? `${many} sind in dieser Tour nicht gespeichert.` : `No ${many} are saved in this tour.`,
    noneSaved: (many: string, where: 'voraus' | 'zurueck' | 'egal') =>
      de
        ? `Keine ${many}${where === 'voraus' ? ' auf dem weiteren Weg' : where === 'zurueck' ? ' auf dem Weg hinter euch' : ''} gespeichert.`
        : `No ${many} saved${where === 'voraus' ? ' on the way ahead' : where === 'zurueck' ? ' on the way behind you' : ''}.`,
    absenceIsNotProof: de ? 'Das heißt nicht, dass es keine gibt.' : 'That does not mean there are none.',
    availability: (value: 'available' | 'unavailable' | 'unknown') =>
      value === 'available'
        ? de
          ? 'laut Quelle vorhanden'
          : 'available according to the source'
        : value === 'unavailable'
          ? de
            ? 'laut Quelle nicht verfügbar'
            : 'unavailable according to the source'
          : de
            ? 'Öffnung unbekannt'
            : 'opening unknown',
    waterUnknown: de
      ? 'Ob dort heute Wasser fließt und ob es trinkbar ist, ist nicht bekannt.'
      : 'Whether water flows there today and whether it is drinkable is not known.',
    openUnknown: de ? 'Ob heute geöffnet ist, ist nicht bekannt.' : 'Whether it is open today is not known.',
    placeLine: (
      name: string,
      along: string,
      ahead: boolean,
      t: string,
      crow: string | null,
      dir: string,
      state: string,
      side: string | null = null,
    ) =>
      de
        ? `${name}: auf der Route ${along} ${ahead ? 'voraus' : 'zurück'} (etwa ${t})${side ? `, dann ${side} abseits` : ''}, ${state}.${crow ? ` Luftlinie ${crow} Richtung ${dir}.` : ' Ihr seid praktisch dort.'}`
        : `${name}: ${along} ${ahead ? 'ahead' : 'back'} along the route (about ${t})${side ? `, then ${side} off the route` : ''}, ${state}.${crow ? ` ${crow} as the crow flies to the ${dir}.` : ' You are practically there.'}`,
    departures: (stop: string, every: string | null, last: string, to: string, asOf: string | null) =>
      de
        ? `Ab ${stop}: ${every ? `etwa ${every}` : 'wenige Abfahrten'}, letzte um ${last} Richtung ${to}${asOf ? ` (Fahrplan vom ${asOf})` : ''}.`
        : `From ${stop}: ${every ? `about ${every}` : 'few departures'}, last at ${last} towards ${to}${asOf ? ` (timetable of ${asOf})` : ''}.`,
    missedLast: (at: string, last: string) =>
      de
        ? ` Achtung: An um ${at}, nach der letzten Abfahrt (${last}).`
        : ` Note: arriving ${at}, after the last departure (${last}).`,
    tightLast: (at: string, last: string) =>
      de
        ? ` Knapp: An um ${at}, weniger als 30 min vor der letzten Abfahrt (${last}).`
        : ` Tight: arriving ${at}, less than 30 min before the last departure (${last}).`,
    noDepartures: (stop: string, asOf: string | null) =>
      de
        ? `Ab ${stop} laut Fahrplan keine Abfahrt${asOf ? ` (Stand ${asOf})` : ''}.`
        : `No departures from ${stop} in the timetable${asOf ? ` (as of ${asOf})` : ''}.`,
    every: (min: number) =>
      min <= 35 ? (de ? 'halbstündlich' : 'every half hour') : min <= 65 ? (de ? 'stündlich' : 'hourly') : de ? `alle ${min} min` : `every ${min} min`,
    carried: (items: string) => (de ? `Laut Plan dabei: ${items}.` : `Carried according to the plan: ${items}.`),

    // rest and position
    restTitle: de ? 'Rest der Tour' : 'Rest of the tour',
    restDist: (d: string, end: string) => (de ? `Noch ${d} bis ${end}.` : `${d} left to ${end}.`),
    restTime: (d: string, end: string) => (de ? `Noch ${d} bis ${end}.` : `${d} left to ${end}.`),
    restUp: (m: number, end: string) => (de ? `Noch ${m} m hinauf bis ${end}.` : `${m} m of climbing left to ${end}.`),
    restDown: (m: number, end: string) =>
      de ? `Noch ${m} m hinunter bis ${end}.` : `${m} m of descent left to ${end}.`,
    restExtra: (t: string, up: number, down: number) =>
      de ? `Etwa ${t}, ${up} m hinauf, ${down} m hinunter.` : `About ${t}, ${up} m up, ${down} m down.`,
    positionTitle: de ? 'Standort' : 'Position',
    heightHere: (m: number) => (de ? `Die Route liegt hier auf etwa ${m} m.` : `The route is at about ${m} m here.`),
    kmOf: (km: number, total: number, stage: string) =>
      de
        ? `Kilometer ${n(km)} von ${n(total)}, Etappe ${stage}.`
        : `Kilometre ${n(km)} of ${n(total)}, stage ${stage}.`,
    measured: (coords: string, note: string) =>
      de ? `Gemessen: ${coords} (${note}).` : `Measured: ${coords} (${note}).`,
    nearest: (name: string, d: string, dir: string) =>
      de
        ? `Nächster gespeicherter Ort: ${name}, ${d} Richtung ${dir}.`
        : `Nearest saved place: ${name}, ${d} to the ${dir}.`,
    heightFromProfile: de
      ? 'Höhe aus dem Höhenprofil der Tour, nicht vom GPS.'
      : "Height from the tour's elevation profile, not from GPS.",

    // weather
    weatherTitle: de ? 'Wetter' : 'Weather',
    noForecast: de
      ? 'In dieser Tour ist keine Wettervorhersage für die Punkte entlang der Route gespeichert – speichere die Tour, solange du online bist.'
      : 'No weather forecast for the points along the route is saved with this tour — save the tour while online to fetch one.',
    pointWeather: (where: string, at: string, values: string, model: string, issued: string | null) =>
      de
        ? `${where} (~${at}): ${values} · ${model}${issued ? ` · ausgegeben ${issued}` : ''}`
        : `At ${where} (~${at}): ${values} · ${model}${issued ? ` · issued ${issued}` : ''}`,
    pointModel: (model: string, values: string, issued: string | null) =>
      de ? `${model}: ${values}${issued ? ` · ausgegeben ${issued}` : ''}` : `${model}: ${values}${issued ? ` · issued ${issued}` : ''}`,
    pointValues: (temp: string, wind: string, kind: 'mean' | 'gust' | 'median', rain: string | null) =>
      de
        ? `${temp}, ${kind === 'mean' ? 'Wind' : 'Böen'} ${wind}${kind === 'median' ? ' (Ensemble-Median)' : ''}${rain ? `, ${rain}` : ''}`
        : `${temp}, ${kind === 'mean' ? 'wind' : 'wind gusts'} ${wind}${kind === 'median' ? ' (ensemble median)' : ''}${rain ? `, ${rain}` : ''}`,
    strongestGustsAhead: (wind: string, where: string, model: string) =>
      de ? `Stärkste Böen auf dem weiteren Weg: ${wind} (${where}, ${model}).` : `Strongest gusts ahead: ${wind} (${where}, ${model}).`,
    savedForecastAt: (fetched: string) =>
      de
        ? `Vorhersage mit der Tour gespeichert, abgerufen ${fetched}. Ohne Netz wird sie nicht neuer.`
        : `Forecast saved with the tour, fetched ${fetched}. Without network it is not updated.`,
    forecastSource: (model: string, issued: string, until: string | null, status: string) =>
      de
        ? `Vorhersage ${model}, ausgegeben ${issued}${until ? `, gültig bis ${until}` : ''}: ${status}. Neuere Warnungen sind nicht bekannt.`
        : `Forecast ${model}, issued ${issued}${until ? `, valid until ${until}` : ''}: ${status}. Newer warnings are not known.`,
    sourceMissing: (model: string, status: string, detail: string) =>
      de ? `${model}: ${status}. ${detail}` : `${model}: ${status}. ${detail}`,
    notChecked: (where: string, at: string, reason: string) =>
      de ? `${where} (geplant ${at}): nicht geprüft. ${reason}` : `${where} (planned ${at}): not checked. ${reason}`,
    weatherAt: (
      where: string,
      at: string,
      temp: string,
      wind: string,
      gust: string | null,
      rain: string,
      freezing: string | null,
    ) =>
      de
        ? `${where} (geplant ${at}): ${temp}, Wind ${wind}${gust ? `, Böen ${gust}` : ''}, Niederschlag ${rain}${freezing ? `, Nullgradgrenze ${freezing}` : ''}.`
        : `${where} (planned ${at}): ${temp}, wind ${wind}${gust ? `, gusts ${gust}` : ''}, precipitation ${rain}${freezing ? `, freezing level ${freezing}` : ''}.`,
    here: de ? 'Hier' : 'Here',
    highestPoint: de ? 'Höchster Punkt' : 'Highest point',
    noForecastAhead: de
      ? 'Für die Punkte auf dem weiteren Weg ist keine Wettervorhersage gespeichert – speichere die Tour, solange du online bist.'
      : 'No weather forecast is saved for the points on the way ahead — save the tour while online to fetch one.',
    kmPlanned: (km: number, at: string) => (de ? `km ${n(km)}, geplant ${at}` : `km ${n(km)}, planned ${at}`),
    strongestWind: (v: string, w: string) => (de ? `Stärkster Wind: ${v} (${w}).` : `Strongest wind: ${v} (${w}).`),
    heaviestRain: (v: string, w: string) =>
      de ? `Stärkster Niederschlag: ${v} (${w}).` : `Heaviest precipitation: ${v} (${w}).`,
    noRain: de ? 'Kein Niederschlag in der gespeicherten Vorhersage.' : 'No precipitation in the saved forecast.',
    coldest: (v: string, w: string) => (de ? `Kälteste Temperatur: ${v} (${w}).` : `Coldest temperature: ${v} (${w}).`),
    partMissing: (from: number, to: number) =>
      de
        ? `Von km ${n(from)} bis ${n(to)} ist das Wetter nicht geprüft.`
        : `From km ${n(from)} to ${n(to)} the weather is not checked.`,

    // spots, judgement, help
    spotsTitle: de ? 'Gespeicherte Stellen voraus' : 'Saved spots ahead',
    noSpotAhead: de ? 'Auf dem weiteren Weg ist keine Stelle gespeichert.' : 'No spot is saved on the way ahead.',
    judgeTitle: de ? 'Das beurteile ich nicht' : "I don't judge that",
    judgeLine: de
      ? 'Ob etwas geht, entscheidet ihr vor Ort. Im Zweifel umkehren.'
      : 'Whether it is possible is your decision on site. If in doubt, turn back.',
    savedAhead: de ? 'Gespeichert auf dem weiteren Weg:' : 'Saved on the way ahead:',
    help: de
      ? 'Frag nach Reststrecke, Ankunft, Tageslicht, Wegen hinunter, Umkehren, Wasser, Einkehr, Wetter oder gespeicherten Stellen.'
      : 'Ask about distance left, arrival, daylight, ways down, turning back, water, food, weather or saved spots.',
    outsideTitle: de ? 'Dafür bin ich nicht da' : 'That is not what I am for',
    notUnderstoodTitle: de ? 'Nicht verstanden' : 'Not understood',
    rephraseTitle: de ? 'Bitte anders fragen' : 'Please rephrase',
    rephrase: de
      ? 'Ich weiß nicht genau, was gemeint ist. Frag bitte noch einmal mit anderen Worten, zum Beispiel „Wie weit ist es noch?“'
      : 'I am not sure what you mean. Please ask again in other words, for example "How far is it still?"',
    noTourTitle: de ? 'Keine Tour gespeichert' : 'No tour saved',
    noTourLine: de
      ? 'Ohne gespeicherte Tour kann ich das nicht ausrechnen.'
      : 'Without a saved tour I cannot compute that.',
  };
}

export type Messages = ReturnType<typeof make>;

export const MESSAGES: Record<Lang, Messages> = { de: make('de'), en: make('en') };
