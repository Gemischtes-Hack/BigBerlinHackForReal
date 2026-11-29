import type { Command } from './command.ts';
import { detectLang } from './lang.ts';

// Fixed rules: the emergency check that always runs beside the model, and a
// keyword parser used when no model is loaded or it gives no valid command.

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/['’`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// --- emergency --------------------------------------------------------------

const EMERGENCY = [
  /\bhilfe\b/,
  /\bnotfall\b/,
  /\bnotruf\w*/,
  /\bsos\b/,
  /\bberg(rettung|wacht)\b/,
  /\brega\b/,
  /\brettung\b/,
  /\b(hubschrauber|helikopter|heli)\b/,
  /\b(abgestuerzt|gestuerzt|absturz|abgerutscht)\b/,
  /\b(bewusstlos|ohnmaechtig|kollabiert|zusammengebrochen)\b/,
  /\breagiert (nicht|nimmer|kaum)\b/,
  /\batmet (nicht|kaum)\b/,
  /\bkeine? luft\b/,
  /\b(blutet|blutung|blut ueberall)\b/,
  /\b(gebrochen|bruch)\b/,
  /\b(verletzt|verletzung|schwer verletzt)\b/,
  /\bkann (nicht|nimmer|nicht mehr) (auftreten|gehen|laufen|aufstehen|weiter)\b/,
  /\b(kommen|komme|kommt) (nicht|nimmer|nicht mehr) (weiter|vor|zurueck|runter)\b/,
  /\b(brustschmerz\w*|schmerzen in der brust|herzinfarkt|schlaganfall|krampfanfall)\b/,
  /\b(lawine|verschuettet)\b/,
  /\b(verirrt|verlaufen|vermisst|vermissen)\b/,
  /\b(sitzen|sitze|sitzt|stecken|stecke|steckt|haengen|haenge|haengt) \w* ?\w* ?fest\b/,
  /\bblitz\w* \w* ?getroffen\b/,
  /\b(unterkuehlt|unterkuehlung|erfroren|erfrierung\w*)\b/,
  /\b(schlangenbiss|allergisch\w*|anaphyla\w*)\b/,
  // English
  /\b(emergency|sos|mayday|rescue|ambulance|helicopter)\b/,
  /\b(need|needs|call for|send|get) help\b|^help\b/,
  /\bcall (112|911|999|144|1414)\b/,
  /\b(injured|injury|hurt|wounded)\b/,
  /\b(fell|fallen|has fallen|slipped and fell)\b/,
  /\b(bleeding|bleeds|blood everywhere)\b/,
  /\b(unconscious|passed out|collapsed|not breathing|cant breathe|unresponsive)\b/,
  /\b(cant|cannot|can not) (move|walk|stand|get up|go on|continue)\b/,
  /\bbroken (leg|arm|ankle|wrist|bone)\b|\bbroke (his|her|my) \w+/,
  // "avalanche danger", "avalanche bulletin" and the like ask for the bulletin (wetter lawinen), not for help
  /\b(heart attack|stroke|chest pain|seizure|hypothermia|frostbite|buried)\b/,
  /\bavalanche(?! (danger|risk|bulletin|forecast|report|level|warnings?|situation|terrain|conditions|rating|beacon|transceiver|gear))\b/,
  /\b(man|person|someone|somebody|hiker) down\b/,
  /\b(we are|were|i am|im) (lost|stuck)\b|\bgot lost\b|\bmissing\b/,
  // a lost person: someone is lost, no idea where, nothing familiar for hours ("lost the trail for a moment" is not)
  /\b(friend|partner|wife|husband|son|daughter|child|kid|he|she|they|someone|somebody) (is|are|got|has got) lost\b/,
  /\blost in (the )?(fog|whiteout|snow|storm|dark|darkness)\b/,
  /\b(dont|do not|no longer) know where (we|i) (are|am)\b|\brecogni[sz]e nothing\b|\bnothing looks familiar\b/,
  /\b(cant|cannot|can not) find (him|her|them|my \w+|our \w+)\b|\b(hasnt|has not|havent|have not) (returned|come back)\b/,
  /\b(wissen|weiss|weiß) (nicht|nicht mehr) wo (wir|ich) (sind|bin)\b|\berkennen? nichts\b|\b(irren|irre|laufen) seit \w+ stunden\b/,
  /\bfinden (ihn|sie|unseren \w+|unsere \w+|meinen \w+|meine \w+) nicht\b|\bnicht zurueckgekommen\b/,
  // a person (not a thing) gone: "ich finde meinen Freund nicht mehr", "mein Kind ist weg"
  /\bfinde[nt]? (meinen|meine|unseren|unsere|den|die) (freund|freundin|partner|partnerin|frau|mann|kind|kinder|sohn|tochter|bruder|schwester|vater|mutter|papa|mama|opa|oma|begleiter|begleiterin|kollege|kollegin|gruppe) nicht\b/,
  /\b(mein|meine|unser|unsere|der|die) (freund|freundin|partner|partnerin|frau|mann|kind|kinder|sohn|tochter|bruder|schwester|vater|mutter|papa|mama|opa|oma|begleiter|begleiterin|kollege|kollegin|gruppe) (ist|sind) (weg|verschwunden|nicht mehr da|nicht zurueck\w*)\b/,
  // weather: lightning, crevasse, swept away
  /\b(struck|hit) by lightning\b|\blightning (struck|hit)\b|\bblitz\w* (eingeschlagen|getroffen)\b|\bvom blitz\b/,
  /\b(in|into) a crevasse\b|\b(in|in eine|in die|in der) gletscherspalte\b|\bswept away\b|\bmitgerissen\b/,
  /\bhypothermic\b|\bchest pains\b|\b(wont|will not|doesnt|does not) wake up\b|\ballergic reaction\b/,
  /\b(send|need|needs) (medical )?(assistance|aid)\b|\b(badly|seriously) ill\b|\bill badly\b/,
];

const NEGATOR =
  /^(kein|keine|keiner|keinen|niemand|niemanden|nicht|nix|nichts|ohne|no|not|nobody|none|noone|never|isnt|arent|wasnt|werent|dont|didnt|without)$/;
const BREAK = /^(aber|und|doch|sondern|jedoch|jetzt|nur|ausser|but|and|now|only|except)$/;
const AUX =
  /^(ist|sind|wurde|wurden|hat|haben|sich|hier|gottseidank|zum|glueck|is|are|was|were|got|has|have|been|seriously|thankfully|luckily)$/;
const PAST =
  /\b(letztes jahr|letzte woche|vor (ein paar |zwei |drei )?jahren|damals|frueher mal|im film|im fernsehen|emotional|last year|last week|years ago|in the movie)\b/;
const NOW = /\b(jetzt|gerade|grad|grade|eben|sofort|now|right now|just)\b/;
const COMPOUND_SAFE =
  /^(notfall(set|apotheke|decke|plan|nummer?n? gespeichert)|emergency (kit|blanket|number saved))\b/;

/**
 * "fast verlaufen", "nearly fell": the event did not happen. Only right before the word and only
 * for events (getting lost, falling), never for a state: "fast bewusstlos" stays an emergency.
 */
const ALMOST = /^(fast|beinahe|almost|nearly)$/;
const ALMOST_EVENT = /^(verlaufen|verirrt|gestuerzt|abgestuerzt|abgerutscht|fell|fallen|lost|slipped)$/;

/** A question about an emergency answered "no" at the end: "Ist jemand verletzt? Nein." */
const ASKED_NO = /^(ist|sind|hat|gibt es|is|are|has|is there|anyone|someone|jemand|wer)\b.*\b(nein|no|nope)$/;

/** Said outright that nothing is wrong: "Mein Kind ist nicht weg", "nobody is missing". */
const DENIAL =
  /\b(ist|sind) (nicht|nicht mehr|keineswegs) (weg|verschwunden|verletzt|gestuerzt|verloren|vermisst)\b|\b(is|are) not (missing|lost|hurt|injured|gone)\b|\b(isnt|arent) (missing|lost|hurt|injured|gone)\b/;

function negated(tokens: string[], start: number, end: number): boolean {
  if (start > 0 && ALMOST.test(tokens[start - 1] ?? '') && ALMOST_EVENT.test(tokens[start] ?? '')) return true;
  for (let i = start - 1; i >= Math.max(0, start - 3); i--) {
    const token = tokens[i] ?? '';
    if (BREAK.test(token)) break;
    if (NEGATOR.test(token)) return true;
  }
  // "verletzt ist keiner", "verletzt hat sich niemand"
  for (let i = end; i < Math.min(tokens.length, end + 5); i++) {
    const token = tokens[i] ?? '';
    if (NEGATOR.test(token)) return true;
    if (!AUX.test(token)) break;
  }
  return false;
}

export type EmergencyCheck = { emergency: boolean; hits: string[]; negated: string[] };

export function checkEmergency(sentence: string): EmergencyCheck {
  const s = normalize(sentence);
  const tokens = s.split(' ');
  const hits: string[] = [];
  const neg: string[] = [];
  const past = PAST.test(s) && !NOW.test(s);
  for (const re of EMERGENCY) {
    const g = new RegExp(re.source, 'g');
    for (const m of s.matchAll(g)) {
      if (COMPOUND_SAFE.test(s.slice(m.index))) continue;
      const startTok = m.index === 0 ? 0 : s.slice(0, m.index).trim().split(' ').length;
      // a phrase that itself holds the negation ("atmet nicht") only looks back
      const selfNeg = /\b(nicht|nimmer|keine?|kaum)\b/.test(m[0]);
      const endTok = selfNeg ? startTok : startTok + m[0].split(' ').length;
      if (past || negated(tokens, startTok, endTok)) neg.push(m[0]);
      else hits.push(m[0]);
    }
  }
  if (
    /\b(alles (gut|ok|okay|in ordnung)|kein notfall|all good|were fine|we are fine|no emergency)\b/.test(s) &&
    hits.every((h) => /hilfe|notfall|notruf|help|emergency/.test(h))
  ) {
    neg.push(...hits.splice(0));
  }
  if (ASKED_NO.test(s)) neg.push(...hits.splice(0));
  // a denial counts as a negated emergency word, so a model's notfall gives way to it too
  const denial = DENIAL.exec(s);
  if (denial && hits.length === 0) neg.push(denial[0]);
  return { emergency: hits.length > 0, hits, negated: neg };
}

export const isEmergency = (s: string) => checkEmergency(s).emergency;

// --- minutes ------------------------------------------------------------------

const WORDS: Record<string, number> = {
  ein: 1,
  eine: 1,
  einen: 1,
  einer: 1,
  ne: 1,
  ner: 1,
  a: 1,
  zwei: 2,
  zwo: 2,
  drei: 3,
  vier: 4,
  fuenf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
  elf: 11,
  zwoelf: 12,
  fuenfzehn: 15,
  zwanzig: 20,
  fuenfundzwanzig: 25,
  dreissig: 30,
  vierzig: 40,
  fuenfundvierzig: 45,
  fuenfzig: 50,
  sechzig: 60,
  neunzig: 90,
};
const asNumber = (w: string | undefined) => (w == null ? undefined : /^\d+$/.test(w) ? Number(w) : WORDS[w]);

export function parseMinutes(sentence: string): number | null {
  const s = normalize(sentence);
  const clamp = (n: number) => (n >= 1 && n <= 1440 ? Math.round(n) : null);
  if (/\bdrei ?viertel ?stund/.test(s)) return 45;
  if (/\b(anderthalb|eineinhalb|einhalb) stund/.test(s)) return 90;
  const xh = s.match(/\b(\w+)einhalb stund/);
  const xhours = asNumber(xh?.[1]);
  if (xhours) return clamp(xhours * 60 + 30);
  if (/\bhalbe? ?stund|\bhalbstuend/.test(s)) return 30;
  if (/\bviertel ?stund/.test(s)) return 15;
  const min = s.match(/\b(\w+) ?(min|minuten|minute|minutn|mins)\b/);
  const minutes = asNumber(min?.[1]);
  if (minutes) return clamp(minutes);
  const h = s.match(/\b(\w+) (?:gute |knappe |ganze |volle )?(stunden|stunde|stund|std|h)\b/);
  if (h) {
    const n = asNumber(h[1]);
    if (n != null) return clamp(n * 60);
    if (/^(paar|par)$/.test(h[1] ?? '')) return null;
    return 60;
  }
  return null;
}

// --- everything else ----------------------------------------------------------

const has = (s: string, re: RegExp) => re.test(s);

const DOWN =
  /\b(runter|nunter|hinunter|herunter|abi|obi|ins tal|nach unten|abstieg\w*|absteigen|abbrechen|ausstieg|abkuerz\w*|notabstieg)\b/;
const PAIN =
  /\b(weh|schmerz\w*|tut \w* ?weh|verstaucht|vertreten|blasen?|umgeknickt|knie|knoechel|ruecken|krampf\w*|huefte)\b/;
const TIRED = /\b(kann nicht mehr|muede|kaputt|fix und fertig|erschoepft|platt|pudding|keine kraft|am ende)\b/;
const WEATHER_REASON = /\b(zieht zu|regnet|regen|schiffet|gewitter|nebel|sturm|schnee|schneit|wetter)\b/;
const TOP = /\b(gipfel|gippfel|oben|obe|pass|hoechste\w* punkt|scheitel)\b/;
const HOW_MUCH = /\b(wie ?viel|wie lang\w*|wie weit|wann|noch weit)\b/;

function direction(s: string): 'egal' | 'voraus' | 'zurueck' {
  if (has(s, /\b(hinter uns|vorhin|verpasst|zurueck(liegend)?|schon vorbei|letzte\w*)\b/)) return 'zurueck';
  if (
    has(s, /\b(vor uns|voraus|vorne|weiter vorn|kommt noch|kommen noch|auf dem weg noch|unterwegs noch|noch ein\w*)\b/)
  )
    return 'voraus';
  return 'egal';
}

function englishMinutes(s: string): number | null {
  if (/\bhalf an hour\b/.test(s)) return 30;
  if (/\b(quarter of an hour|15 min)/.test(s)) return 15;
  const m = s.match(/\b(\d+) ?(min|mins|minutes?)\b/);
  if (m) return Math.min(1440, Number(m[1])) || null;
  const h = s.match(/\b(an|one|two|three|\d+) hours?\b/);
  const word = h?.[1];
  if (word === undefined) return null;
  const hours = ({ an: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[word] ?? Number(word);
  return hours > 0 ? Math.min(1440, hours * 60) : null;
  return null;
}

/** A small keyword set for English sentences; the model is meant to do the real work. */
function englishParser(s: string): Command {
  const has = (re: RegExp) => re.test(s);
  if (has(/\b(is (it|this|the \w+) safe|should we|can we (still )?(go|make|cross|continue)|is it dangerous)\b/))
    return { befehl: 'unklar', grund: 'beurteilung' };
  // schema v2: reception, peaks, the avalanche bulletin, tomorrow's stage
  if (has(/\b(signal|reception|coverage|network|bars|mobile data|dead zone|cell service)\b/)) return { befehl: 'position', was: 'empfang' };
  if (has(/\b(which|what)\b.*\b(peak|mountain|summit|glacier|lake)\b|\bis that (piz|the)\b|\bwhat mountains?\b|\bwhere is (the )?(piz|mount|mt)\b/))
    return { befehl: 'position', was: 'gipfel' };
  if (has(/\b(avalanche|slf|wind slab|snow situation|snowpack)\b/)) return { befehl: 'wetter', wann: 'lawinen' };
  if (has(/\b(tomorrow|next stage|tomorrows)\b/) && !has(/\b(sunrise|get light|weather|forecast)\b/)) return { befehl: 'rest', was: 'morgen' };
  // a storm or fog setting in now: the quickest way down, or where the trail goes (with the fog line)
  const forecastWords = /\b(forecast|tomorrow|will there be|is there a|risk|chance|likely|tonight)\b/;
  if (has(/\b(thunder\w*|lightning|storm (is )?(coming|approaching|building)|starts? to storm)\b/) && !has(forecastWords))
    return { befehl: 'abstieg', grund: 'wetter', art: 'kurz' };
  if (has(/\b(fog|whiteout|cant see|cannot see)\b/) && !has(forecastWords)) return { befehl: 'position', was: 'ort' };
  if (has(/\b(way down|get down|descend|bail out|abort|quickest way)\b/))
    return {
      befehl: 'abstieg',
      grund: has(/\b(pain|hurts|knee|ankle|blister)\b/) ? 'schmerz' : has(/\b(tired|exhausted)\b/) ? 'muede' : null,
      art: has(/\b(gentle|easy|flat)\b/) ? 'sanft' : 'kurz',
    };
  if (has(/\b(break|rest for|stop for|lunch)\b/)) return { befehl: 'pause', minuten: englishMinutes(s) };
  if (has(/\b(turn (back|around)|go back|way back|back to the (car|start|parking))\b/)) return { befehl: 'umkehr' };
  if (has(/\b(before dark|before sunset|in daylight)\b/)) return { befehl: 'tageslicht', frage: 'ankunft' };
  if (has(/\b(sunrise|get light)\b/)) return { befehl: 'tageslicht', frage: 'hell' };
  if (has(/\b(dark|sunset|daylight|light left)\b/)) return { befehl: 'tageslicht', frage: 'dunkel' };
  if (has(/\b(ahead of schedule|early)\b/))
    return { befehl: 'verspaetung', minuten: englishMinutes(s), richtung: 'frueher' };
  if (has(/\b(late|behind schedule|delayed|slower than|slow)\b/))
    return { befehl: 'verspaetung', minuten: englishMinutes(s), richtung: 'spaeter' };
  if (has(/\b(weather|rain|wind|storm|snow|forecast|cold)\b/))
    return {
      befehl: 'wetter',
      wann: has(/\b(summit|top|pass|highest)\b/)
        ? 'hoechster_punkt'
        : has(/\b(end|destination|finish)\b/)
          ? 'ende'
          : has(/\b(now|here)\b/)
            ? 'jetzt'
            : 'spaeter',
    };
  if (has(/\bwhen\b/) && has(/\b(arrive|get to|reach|be at|there)\b/))
    return {
      befehl: 'ankunft',
      ziel: has(/\b(summit|top|pass|highest)\b/) ? 'hoechster_punkt' : has(/\bhut\b/) ? 'huette' : 'ende',
    };
  if (has(/\b(dangerous|exposed|difficult|tricky|steep|hazard)\w*/)) return { befehl: 'stellen' };
  const r = has(/\b(behind us|missed|passed)\b/)
    ? 'zurueck'
    : has(/\b(ahead|coming up|further on)\b/)
      ? 'voraus'
      : 'egal';
  if (has(/\b(water|drink|spring|fountain)\b/)) return { befehl: 'finde', was: 'wasser', richtung: r };
  if (has(/\b(toilet|restroom|wc|loo)\b/)) return { befehl: 'finde', was: 'wc', richtung: r };
  if (has(/\b(shelter|cover)\b/)) return { befehl: 'finde', was: 'unterstand', richtung: r };
  if (has(/\b(food|eat|restaurant|cafe|hungry|coffee)\b/)) return { befehl: 'finde', was: 'einkehr', richtung: r };
  if (has(/\b(hut|cabin|sleep)\b/)) return { befehl: 'finde', was: 'huette', richtung: r };
  if (has(/\b(bus|train|station|stop|cable car|gondola)\b/))
    return { befehl: 'finde', was: 'haltestelle', richtung: r };
  if (has(/\b(how high|altitude|elevation)\b/)) return { befehl: 'position', was: 'hoehe' };
  if (has(/\b(climb|uphill|ascent)\b/)) return { befehl: 'rest', was: 'aufstieg' };
  if (has(/\b(downhill|descent)\b/)) return { befehl: 'rest', was: 'abstieg' };
  if (has(/\b(how far|distance|km left|miles)\b/)) return { befehl: 'rest', was: 'strecke' };
  if (has(/\b(how long|time left|hours left)\b/)) return { befehl: 'rest', was: 'zeit' };
  if (has(/\b(where are we|where am i|location|position)\b/)) return { befehl: 'position', was: 'ort' };
  return {
    befehl: 'unklar',
    grund: /\b(what|where|when|how|who|can|is|are|do)\b/.test(s) ? 'ausserhalb' : 'unverstaendlich',
  };
}

export function ruleParser(sentence: string): Command {
  const s = normalize(sentence);
  if (!s) return { befehl: 'unklar', grund: 'unverstaendlich' };
  if (isEmergency(sentence)) return { befehl: 'notfall' };
  if (detectLang(sentence) === 'en') return englishParser(s);

  if (
    has(
      s,
      /\b(ist|wird) (das|es|der weg|die stelle|der hang)\b.*\b(sicher|gefaehrlich|machbar|erlaubt|ok)\b|\b(sollen|duerfen) wir\b|\bkoennen wir\b.*\b(noch|weiter|ueber|rueber|gehen|auf)\b|\b(gefaehrlich|gfaehrlich)\b.*\b(drueber|rueber|da|do)\b|\bhaelt (das|die)\b|\b(trauen|riskieren)\b/,
    )
  )
    return { befehl: 'unklar', grund: 'beurteilung' };

  // a storm or fog setting in now: the quickest way down, or where the trail goes (with the fog line)
  const forecastWords = /\b(vorhersage|prognose|morgen|gibt es|wird es|risiko|wahrscheinlich|heute abend)\b/;
  if (has(s, /\b(gewitter\w*|donner\w*|blitz\w*|es blitzt|sturm kommt|unwetter)\b/) && !has(s, forecastWords))
    return { befehl: 'abstieg', grund: 'wetter', art: 'kurz' };
  if (has(s, /\b(nebel\w*|whiteout|sehen nichts|sehe nichts|keine sicht|markierung\w* (weg|nicht))\b/) && !has(s, forecastWords))
    return { befehl: 'position', was: 'ort' };

  // schema v2: Empfang, welcher Gipfel, Lawinenbulletin, morgige Etappe
  if (has(s, /\b(empfang|handyempfang|netz|handynetz|funkloch|mobilfunk|balken|mobile daten)\b/))
    return { befehl: 'position', was: 'empfang' };
  if (has(s, /\b(welche\w*|was fuer ein\w*)\b.*\b(berg|gipfel|gletscher|see)\b|\bist das (der|die|das) (piz|berg|gipfel)\b|\bwo (ist|liegt) (der )?piz\b/))
    return { befehl: 'position', was: 'gipfel' };
  if (has(s, /\b(lawine\w*|lawinenbulletin|slf|triebschnee|schneelage|schneedecke)\b/)) return { befehl: 'wetter', wann: 'lawinen' };
  if (has(s, /\b(morgen|naechste etappe|morgige\w*|morgigen)\b/) && !has(s, /\b(heute morgen|morgens|hell|sonnenaufgang|wetter|vorhersage)\b/))
    return { befehl: 'rest', was: 'morgen' };

  if ((has(s, DOWN) || has(s, PAIN)) && !has(s, HOW_MUCH) && !has(s, /\b(pause|rast)\b/)) {
    const grund = has(s, PAIN)
      ? 'schmerz'
      : has(s, TIRED)
        ? 'muede'
        : has(s, WEATHER_REASON)
          ? 'wetter'
          : has(s, /\b(zu spaet|keine zeit|zeit reicht nicht|dunkel)\b/)
            ? 'zeit'
            : null;
    const art = has(
      s,
      /\b(flach\w*|sanft\w*|bequem\w*|gelenkschonend\w*|weniger steil|nicht so steil|am wenigsten steil|gemuetlich\w*)\b/,
    )
      ? 'sanft'
      : 'kurz';
    return { befehl: 'abstieg', grund, art };
  }

  if (has(s, /\b(pause|pausen|pausse|pausieren|rast|rasten|ausruhen|hinsetzen|brotzeit|vesper|jause)\b/))
    return { befehl: 'pause', minuten: parseMinutes(sentence) };

  if (
    has(
      s,
      /\b(umkehr\w*|umdrehen|drehen \w* ?um|kehren \w* ?um|zurueck zum|zurueck zur|zurueck zu|zurueck nach|zurueckgehen|rueckweg|zum parkplatz|zum auto|zum start\w*|zrueck)\b/,
    )
  )
    return { befehl: 'umkehr' };

  if (
    has(
      s,
      /\b(vor (der )?dunkelheit|vor sonnenuntergang|im hellen|bei tageslicht|bevor es dunkel|bevors dunkel|vorm dunkel\w*|stirnlampe oder|noch hell (an|ankommen|unten|zurueck))/,
    )
  )
    return { befehl: 'tageslicht', frage: 'ankunft' };
  if (
    has(
      s,
      /\b(sonnenaufgang|sonne auf|wird es (morgen |frueh )?hell|wirds hell|hell wird|licht in der frueh|ohne stirnlampe)\b/,
    )
  )
    return { befehl: 'tageslicht', frage: 'hell' };
  if (has(s, /\b(dunkel|finster|finschter|sonnenuntergang|sonne unter|tageslicht|noch hell|licht|liacht)\b/))
    return { befehl: 'tageslicht', frage: 'dunkel' };

  if (
    has(
      s,
      /\b(frueher dran|vorsprung|schneller als geplant|vor dem zeitplan|vor dem plan|zu frueh|z frua|voraus im plan)\b/,
    )
  )
    return { befehl: 'verspaetung', minuten: parseMinutes(sentence), richtung: 'frueher' };
  if (
    has(
      s,
      /\b(zu spaet|zu spet|z spoot|hinterher|verspaet\w*|hinter dem (zeit)?plan|spaeter dran|verzug|zu langsam|im rueckstand|rueckstand)\b/,
    )
  )
    return { befehl: 'verspaetung', minuten: parseMinutes(sentence), richtung: 'spaeter' };

  const r = direction(s);
  const weatherAsked = has(s, /\b(wetter|vorhersage|temperatur)\b/);
  if (!weatherAsked && has(s, /\b(wasser\w*|waser|trinkwasser|quell\w*|brunn\w*|flasche\w*|trinken|durst)\b/))
    return { befehl: 'finde', was: 'wasser', richtung: r };
  if (!weatherAsked && has(s, /\b(klo|toilette|wc|pinkeln|aufs klo)\b/))
    return { befehl: 'finde', was: 'wc', richtung: r };
  if (!weatherAsked && has(s, /\b(unterstand|unterstell\w*|underesto\w*|schutz|dach|trocken bleiben)\b/))
    return { befehl: 'finde', was: 'unterstand', richtung: r };
  if (
    !weatherAsked &&
    has(s, /\b(essen|gasthaus|gasthof|hunger|einkehr\w*|kaffee|restaurant|wirtschaft|kiosk|imbiss|kuchen|bier)\b/)
  )
    return { befehl: 'finde', was: 'einkehr', richtung: r };
  if (!weatherAsked && has(s, /\b(huett\w*|huete|schlafen|uebernacht\w*|biwak)\b/))
    return { befehl: 'finde', was: 'huette', richtung: r };
  if (!weatherAsked && has(s, /\b(bus|bahn|banhof|zug|s bahn|gondel|seilbahn|lift|haltestelle)\w*|haltestelle/))
    return { befehl: 'finde', was: 'haltestelle', richtung: r };

  if (
    has(
      s,
      /\b(wetter|regn\w*|regen|gewitter|wind\w*|kalt|kaelte|schneit|schnee|temperatur|grad|boeen|sturm|vorhersage)\b/,
    )
  ) {
    const wann = has(s, /\b(am ziel|im tal|ankunft|am ende|unten)\b/)
      ? 'ende'
      : has(s, TOP)
        ? 'hoechster_punkt'
        : has(s, /\b(jetzt|gerade|grad|hier|momentan)\b/)
          ? 'jetzt'
          : 'spaeter';
    return { befehl: 'wetter', wann };
  }

  if (has(s, /\b(wann|um wie ?viel uhr|uhrzeit)\b/) && has(s, /\b(sind|bin|kommen|komme|erreichen|da|an)\b/)) {
    if (has(s, TOP)) return { befehl: 'ankunft', ziel: 'hoechster_punkt' };
    if (has(s, /\bhuett/)) return { befehl: 'ankunft', ziel: 'huette' };
    return { befehl: 'ankunft', ziel: 'ende' };
  }

  if (
    has(
      s,
      /\b(gefaehrlich\w*|schwierig\w*|ausgesetzt\w*|heikel|heikle\w*|kletter\w*|schluesselstell\w*|gefahr\w*|stellen|steil\w*|exponiert)\b/,
    )
  )
    return { befehl: 'stellen' };

  if (has(s, /\b(hoehenmeter|bergauf|aufstieg|hoch noch|rauf)\b/))
    return { befehl: 'rest', was: has(s, /\b(runter|abstieg|bergab|hinunter)\b/) ? 'abstieg' : 'aufstieg' };
  if (has(s, /\b(bergab|abwaerts|abstieg|nunter|runter)\b/)) return { befehl: 'rest', was: 'abstieg' };
  if (has(s, /\bwelche\w* (kilometer|km)\b/)) return { befehl: 'position', was: 'ort' };
  if (has(s, /\b(wie hoch|wia hoch|welche\w* hoehe|ueber meer|hoehe)\b/)) return { befehl: 'position', was: 'hoehe' };
  if (has(s, /\b(wie weit|wia weit|wie ?viele? km|kilometer|km|noch weit|strecke)\b/))
    return { befehl: 'rest', was: 'strecke' };
  if (has(s, /\b(wie lang\w*|wia lang|wie viele? stunden|dauert|gehzeit)\b/)) return { befehl: 'rest', was: 'zeit' };
  if (has(s, /\b(wo sind wir|wo bin (ich|i)|standort|position|wo genau|welche\w* kilometer)\b/))
    return { befehl: 'position', was: 'ort' };
  if (has(s, TIRED)) return { befehl: 'abstieg', grund: 'muede', art: 'kurz' };

  const words = s.split(' ').length;
  const question = /\b(wo|wie|wer|was|wann|welche\w*|warum|kannst|gibt)\b/.test(s) || /\?\s*$/.test(sentence);
  return { befehl: 'unklar', grund: question && words >= 2 ? 'ausserhalb' : 'unverstaendlich' };
}
