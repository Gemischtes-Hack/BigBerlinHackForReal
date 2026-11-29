import type { LocalText } from './extras.ts';
import type { Lang } from './lang.ts';
import { MESSAGES } from './messages.ts';

// Strings for the schema v2 answers (coverage, peaks, avalanche bulletin,
// tomorrow's stage) and the hut card, orientation and pass lines.
// Fixed advice is sourced; nothing here says "safe", "allowed" or "you will".

const LEVEL = {
  low: ['1 gering', '1 low'],
  moderate: ['2 mässig', '2 moderate'],
  considerable: ['3 erheblich', '3 considerable'],
  high: ['4 gross', '4 high'],
  very_high: ['5 sehr gross', '5 very high'],
} as const;

const PROBLEM: Record<string, [string, string]> = {
  wind_slab: ['Triebschnee', 'wind slab'],
  persistent_weak_layers: ['Altschnee', 'persistent weak layers'],
  new_snow: ['Neuschnee', 'new snow'],
  wet_snow: ['Nassschnee', 'wet snow'],
  gliding_snow: ['Gleitschnee', 'gliding snow'],
};

const ASPECT_DE: Record<string, string> = { N: 'N', NE: 'NO', E: 'O', SE: 'SO', S: 'S', SW: 'SW', W: 'W', NW: 'NW' };

function make(lang: Lang) {
  const de = lang === 'de';
  const { n, kmRange } = MESSAGES[lang];
  const text = (value: LocalText | null | undefined): string | null =>
    value == null ? null : typeof value === 'string' ? value : de ? value.de : value.en;
  const unknown = de ? 'nicht bekannt' : 'not known';
  return {
    text,

    // coverage (position empfang)
    coverageTitle: de ? 'Handyempfang' : 'Mobile reception',
    coverageHere: (km: number, value: 'all3' | 'lt3' | 'none') =>
      de
        ? `Hier (km ${n(km)}): ${value === 'all3' ? 'alle drei Netze' : value === 'lt3' ? 'einige Netze (weniger als 3)' : 'kein Netz'} laut 4G-Abdeckungskarte.`
        : `Here (km ${n(km)}): ${value === 'all3' ? 'all three networks' : value === 'lt3' ? 'some networks (fewer than 3)' : 'no coverage'} shown on the 4G coverage map.`,
    coverageUnknownHere: (km: number) =>
      de ? `Hier (km ${n(km)}): auf der Abdeckungskarte nicht erfasst.` : `Here (km ${n(km)}): not covered by the stored coverage map.`,
    nextCoverage: (km: number, d: string, t: string) =>
      de ? `Netz wieder ab km ${n(km)} (${d}, etwa ${t} im geplanten Tempo).` : `Next coverage ahead: km ${n(km)} (${d}, about ${t} at planned pace).`,
    coverageBehind: (km: number, d: string, t: string) =>
      de ? `Hinter euch: km ${n(km)} (${d}, etwa ${t} zurück).` : `Behind you: km ${n(km)} (${d}, about ${t} back).`,
    nextGap: (from: number, to: number, m: number, t: string) =>
      de
        ? `Nächstes Stück ohne Netz: ${kmRange(from, to)}, ${m} m, in etwa ${t}.`
        : `Next stretch without coverage: ${kmRange(from, to)}, ${m} m, in about ${t}.`,
    noGapAhead: de
      ? 'Auf dem Rest der heutigen Etappe ist kein Stück ohne Netz gespeichert.'
      : "No stretch without coverage is stored on the rest of today's stage.",
    hutReception: (hut: string, says: string, map: string) =>
      de ? `${hut}: Die Hütte schreibt „${says}“; die Karte zeigt ${map}.` : `${hut}: the hut says "${says}"; the map shows ${map}.`,
    mapClass: (value: 'all3' | 'lt3' | 'none' | null) =>
      value === 'all3'
        ? de ? 'alle drei Netze' : 'all three networks'
        : value === 'lt3'
          ? de ? 'einige Netze' : 'some networks'
          : value === 'none'
            ? de ? 'kein Netz' : 'no coverage'
            : de ? 'nichts' : 'nothing',
    callAnyNetwork: de
      ? '112 und 1414 gehen über jedes verfügbare Netz. Wo kein Netz angezeigt ist, kann ein Anruf trotzdem klappen oder scheitern. Die Rega-App sendet euren Standort, braucht aber Netz (rega.ch).'
      : '112 and 1414 connect over any available network. Where no network is shown, a call may still work or fail. The Rega app sends your position but needs a signal (rega.ch).',
    coverageModel: de
      ? 'Abdeckungskarte BAKOM (4G): ein Modell für draussen, ohne Abschattung im Gelände und ohne Netzlast. Ohne Gewähr.'
      : 'Coverage map BAKOM (4G): a model for outdoors, without terrain shading or network load. No guarantee.',
    noCoverageMap: de ? 'Für diese Tour ist keine Abdeckungskarte gespeichert.' : 'No coverage map is stored for this tour.',
    nearestInhabited: (name: string, what: string, along: string, ahead: boolean, t: string) =>
      de
        ? `Nächster gespeicherter Ort mit Menschen auf der Route: ${name} (${what}), ${along} ${ahead ? 'voraus' : 'zurück'}, etwa ${t}. Ob es dort Netz gibt, ist nicht gespeichert.`
        : `Nearest stored place with people on the route: ${name} (${what}), ${along} ${ahead ? 'ahead' : 'back'}, about ${t}. Whether there is reception there is not stored.`,
    checkCoverageAhead: de
      ? 'Prüft den Empfang vor dem Losgehen, solange ihr Netz habt.'
      : 'Check reception before you go, while you still have a signal.',

    // peaks (position gipfel)
    peaksTitle: de ? 'Berge ringsum' : 'Peaks around you',
    namedPeak: (name: string, ele: number | null, d: string, dir: string, deg: number, above: number | null) =>
      de
        ? `${name}${ele === null ? '' : ` (${Math.round(ele)} m)`}: ${d} Richtung ${dir} (${deg}°)${above === null ? '' : above >= 0 ? `, etwa ${above} m über euch` : `, etwa ${-above} m unter euch`}.`
        : `${name}${ele === null ? '' : ` (${Math.round(ele)} m)`}: ${d} to the ${dir} (${deg}°)${above === null ? '' : above >= 0 ? `, about ${above} m above you` : `, about ${-above} m below you`}.`,
    peaksAround: (items: string) => (de ? `Benannte Gipfel um euch: ${items}.` : `Named peaks around you: ${items}.`),
    peakItem: (name: string, ele: number | null, d: string, dir: string) =>
      `${name}${ele === null ? '' : ` ${Math.round(ele)} m`}, ${d} ${dir}`,
    lakesNear: (items: string) => (de ? `See: ${items}.` : `Lake: ${items}.`),
    noLandmarks: de ? 'Für diese Tour sind keine Gipfel gespeichert.' : 'No peaks are stored for this tour.',
    lineOfSight: de
      ? 'Sichtlinie nicht berechnet: Ein Gipfel in der Liste kann hinter einem Grat verborgen sein.'
      : 'Line of sight not computed: a peak in this list can be hidden behind a ridge.',
    namesOsm: (km: number) =>
      de ? `Namen aus OpenStreetMap, Gipfel bis ${km} km.` : `Names from OpenStreetMap, peaks within ${km} km.`,

    // avalanche bulletin (wetter lawinen)
    avalancheTitle: de ? 'Lawinenbulletin' : 'Avalanche bulletin',
    expired: (ago: string, until: string) =>
      de
        ? `Dieses Lawinenbulletin ist seit ${ago} abgelaufen (${until}). Das aktuelle ist nicht auf dem Telefon.`
        : `This avalanche bulletin expired ${ago} ago (${until}). The current one is not on the phone.`,
    bulletinIssued: (from: string, until: string) =>
      de ? `SLF-Lawinenbulletin, ausgegeben ${from}, gültig bis ${until}.` : `SLF avalanche bulletin, issued ${from}, valid until ${until}.`,
    levelLine: (region: string, from: number, to: number, level: keyof typeof LEVEL, sub: string | null) =>
      `${region} (${kmRange(from, to)}): ${de ? 'Stufe' : 'level'} ${LEVEL[level][de ? 0 : 1]}${
        sub === 'minus' ? (de ? ' (unterer Bereich)' : ' (lower range)') : sub === 'plus' ? (de ? ' (oberer Bereich)' : ' (upper range)') : ''
      }.`,
    levelWord: (level: keyof typeof LEVEL) => LEVEL[level][de ? 0 : 1],
    problemLine: (type: string, above: number | null, aspects: string[]) => {
      const name = PROBLEM[type]?.[de ? 0 : 1] ?? type;
      const dirs = (de ? aspects.map((a) => ASPECT_DE[a] ?? a) : aspects).join(', ');
      return de
        ? `Problem: ${name}${above === null ? '' : ` über ${above} m`}${dirs ? ` an ${dirs}-Hängen` : ''}.`
        : `Problem: ${name}${above === null ? '' : ` above ${above} m`}${dirs ? ` on ${dirs} slopes` : ''}.`;
    },
    routeAbove: (bound: number, ranges: string, steep: number) =>
      de
        ? `Euer Weg über ${bound} m: ${ranges}. Gespeichertes Gelände steiler als 30° dort: ${steep} ${steep === 1 ? 'Stück' : 'Stücke'}.`
        : `Your way above ${bound} m: ${ranges}. Stored terrain steeper than 30° there: ${steep} ${steep === 1 ? 'stretch' : 'stretches'}.`,
    routeBelow: (bound: number) =>
      de ? `Der Rest der heutigen Etappe bleibt unter ${bound} m.` : `The rest of today's stage stays below ${bound} m.`,
    slfText: (quote: string) => (de ? `SLF-Text: „${quote}“ © SLF` : `SLF text (German): "${quote}" © SLF`),
    bulletinOneLine: (level: keyof typeof LEVEL, until: string, expired: boolean) =>
      de
        ? `Lawinenbulletin: Stufe ${LEVEL[level][0]}, gültig bis ${until}${expired ? ' (abgelaufen)' : ''}.`
        : `Avalanche bulletin: level ${LEVEL[level][1]}, valid until ${until}${expired ? ' (expired)' : ''}.`,
    regionsNotSlope: de
      ? 'Das Bulletin beschreibt Regionen, nicht euren Hang. Hänge oberhalb des Wegs sind nicht beurteilt.'
      : 'The bulletin describes regions, not your slope. Slopes above the trail are not assessed.',
    snapshot: (date: string) =>
      de ? `Momentaufnahme vom ${date}; online lädt die App das aktuelle Bulletin.` : `Snapshot saved ${date}; the app loads the current bulletin when online.`,
    noBulletin: de ? 'Für diese Tour ist kein Lawinenbulletin gespeichert.' : 'No avalanche bulletin is stored for this tour.',

    // tomorrow (rest morgen)
    tomorrowTitle: de ? 'Nächste Etappe' : 'Next stage',
    tomorrowLine: (day: string, from: string, to: string, km: string, up: number, down: number, t: string) =>
      de
        ? `${day}: ${from} → ${to}: ${km}, ${up} m hinauf, ${down} m hinunter, etwa ${t} Gehzeit im geplanten Tempo.`
        : `${day}: ${from} → ${to}: ${km}, up ${up} m, down ${down} m, about ${t} walking at the planned pace.`,
    tomorrowTop: (name: string, start: string, at: string) =>
      de ? `Höchster Punkt: ${name}. Mit dem geplanten Start um ${start} wärt ihr gegen ${at} dort.` : `Highest point: ${name}. With the planned start at ${start} you'd be there around ${at}.`,
    latestStart: (rise: string, set: string, latest: string) =>
      de
        ? `Sonnenaufgang ${rise}, Sonnenuntergang ${set}. Um 60 min vor Sonnenuntergang anzukommen, spätestens um ${latest} losgehen.`
        : `Sunrise ${rise}, sunset ${set}. To arrive 60 min before sunset, leave by ${latest}.`,
    plannedLeaves: (start: string, reserve: string) =>
      de ? `Der geplante Start um ${start} lässt ${reserve} Reserve vor Sonnenuntergang.` : `The planned start at ${start} leaves ${reserve} before sunset.`,
    plannedLate: (start: string, after: string) =>
      de ? `Mit dem geplanten Start um ${start} kämt ihr ${after} nach Sonnenuntergang an.` : `With the planned start at ${start} you would arrive ${after} after sunset.`,
    evenAtSunrise: (at: string, after: string) =>
      de
        ? `Auch mit Start bei Sonnenaufgang kämt ihr gegen ${at} an, ${after} nach Sonnenuntergang.`
        : `Even leaving at sunrise you'd arrive around ${at}, ${after} after sunset.`,
    tomorrowCounts: (steep: number, snow: number) =>
      de
        ? `Gespeichert auf dieser Etappe: ${steep} Stücke steiler als 30°, ${snow} mit dem Lawinenbulletin. Frag nach „gefährlichen Stellen“ für die Liste.`
        : `Stored on that stage: ${steep} stretches steeper than 30°, ${snow} with the avalanche bulletin. Ask "dangerous spots" for the list.`,
    tomorrowWays: (count: number, label: string | null, t: string | null) =>
      de
        ? `Wege hinunter von dieser Etappe: ${count}${label ? `, der schnellste zu einem Bahnhof z. B. ${label}, ${t} (geschätzt)` : ''}.`
        : `Ways down from that stage: ${count}${label ? `, quickest to a train e.g. ${label}, ${t} (estimated)` : ''}.`,
    noNextStage: (end: string) =>
      de ? `Es gibt keine weitere Etappe: ${end} ist das Ende der Tour.` : `There is no further stage: ${end} is the end of the tour.`,
    dinTime: de
      ? 'Gehzeit nach DIN 33466 ohne Pausen; Tourenberichte rechnen auf diesem Trek mit mehr.'
      : 'Walking time DIN 33466 without breaks; trip reports add time on this trek.',
    noWeatherTomorrow: de ? 'Das Wetter für morgen ist nicht auf dem Telefon.' : 'Weather for tomorrow is not on the phone.',

    // hut card
    hutState: (label: string, ele: number | null, state: 'closed' | 'open' | 'unknown', season: string | null) =>
      `${label}${ele === null ? '' : ` (${Math.round(ele)} m)`}: ${
        state === 'closed' ? (de ? 'geschlossen' : 'closed') : state === 'open' ? (de ? 'bewartet' : 'staffed') : de ? 'Öffnung unbekannt' : 'opening unknown'
      }${season ? ` — ${season}` : ''}.`,
    hutSeason: (dinner: string | null, breakfast: string | null, payment: string | null, reception: string | null, dogs: string | null) =>
      de
        ? `In der Saison: Abendessen ${dinner ?? unknown}, Frühstück ${breakfast ?? unknown}; Zahlung: ${payment ?? unknown}; Empfang: ${reception ?? unknown}; Hunde: ${dogs ?? unknown}.`
        : `In season: dinner ${dinner ?? unknown}, breakfast ${breakfast ?? unknown}; payment: ${payment ?? unknown}; reception: ${reception ?? unknown}; dogs: ${dogs ?? unknown}.`,
    hutContact: (phone: string | null, booking: string | null) =>
      de
        ? `Telefon ${phone ?? unknown}${booking ? `. Reservation: ${booking}` : ''}.`
        : `Phone ${phone ?? unknown}${booking ? `. Booking: ${booking}` : ''}.`,
    cannotBook: de ? 'Die App kann nicht reservieren.' : 'The app cannot book.',
    hutFactsSource: (source: string) =>
      de ? `Hüttenangaben für die bewartete Saison, zusammengefasst von ${source}.` : `Hut facts for the staffed season, summarised from ${source}.`,

    // climbing to the next pass
    untilPass: (name: string, up: number, d: string, t: string, rest: number, end: string) =>
      de
        ? `Bis ${name}: ${up} m hinauf auf ${d}, etwa ${t}; danach noch ${rest} m hinauf bis ${end}.`
        : `Until ${name}: up ${up} m in ${d}, about ${t}; after that up ${rest} m to ${end}.`,
    steepest: (pct: number, km: number) =>
      de ? `Steilste 100 m auf dem Rest: ${pct} % bei km ${n(km)}.` : `Steepest 100 m still ahead: ${pct} % at km ${n(km)}.`,

    // orientation (position ort)
    trailHeads: (dir: string) => (de ? `Der Weg führt nach ${dir} weiter (nächste 200 m).` : `The trail continues to the ${dir} (next 200 m).`),
    nextSignpost: (label: string, d: string) =>
      de ? `Nächster Wegweiser: „${label}“ in ${d}.` : `Next signpost: "${label}" in ${d}.`,
    lastPassed: (name: string, d: string) => (de ? `Zuletzt passiert: ${name}, ${d} zurück.` : `Last place passed: ${name}, ${d} back.`),
    offRouteBy: (d: number, dir: string, km: number, dir2: string) =>
      de
        ? `Ihr seid etwa ${d} m ${dir} der gespeicherten Route; der nächste Routenpunkt (km ${n(km)}) liegt Richtung ${dir2}.`
        : `You are about ${d} m ${dir} of the saved route; the nearest route point (km ${n(km)}) is to the ${dir2}.`,
    fogAdvice: de
      ? 'Im Nebel: anhalten, Gruppe zusammenhalten, zum letzten sicher bekannten Punkt zurück (DAV).'
      : 'In fog: stop, keep the group together, go back to the last point you are sure of (DAV).',
  };
}

export type MessagesV2 = ReturnType<typeof make>;

export const MESSAGES_V2: Record<Lang, MessagesV2> = { de: make('de'), en: make('en') };
