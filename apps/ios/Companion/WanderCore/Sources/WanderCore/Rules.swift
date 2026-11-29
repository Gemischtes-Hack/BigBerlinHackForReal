import Foundation

// Fixed rules, ported from src/lib/companion/rules.ts: the emergency check that
// always runs beside the model, and a keyword parser for when there is no model
// or it gives no valid command.

struct Re {
    let r: NSRegularExpression
    init(_ pattern: String) { r = try! NSRegularExpression(pattern: pattern) }
    func test(_ s: String) -> Bool { r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }
    func matches(_ s: String) -> [(index: Int, text: String)] {
        let ns = s as NSString
        return r.matches(in: s, range: NSRange(location: 0, length: ns.length)).map { ($0.range.location, ns.substring(with: $0.range)) }
    }
    func groups(_ s: String) -> [String?]? {
        let ns = s as NSString
        guard let m = r.firstMatch(in: s, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return (0..<m.numberOfRanges).map { m.range(at: $0).location == NSNotFound ? nil : ns.substring(with: m.range(at: $0)) }
    }
}

public func normalize(_ s: String) -> String {
    var t = s.lowercased()
    for (a, b) in [("ß", "ss"), ("ä", "ae"), ("ö", "oe"), ("ü", "ue")] { t = t.replacingOccurrences(of: a, with: b) }
    t = t.replacingOccurrences(of: "['’`´]", with: "", options: .regularExpression)
    t = t.replacingOccurrences(of: "[^a-z0-9]+", with: " ", options: .regularExpression)
    return t.trimmingCharacters(in: .whitespaces)
}

// MARK: - language

private let EN_WORDS = Set("the is are how what where when we i you my our far it to of can do does there any way get much long left still before dark water hut weather someone help hurt fell injured please nobody late behind safe go back down which next im were its dont cant".split(separator: " ").map(String.init))
private let DE_WORDS = Set("ist sind wie wo wann wir ich du mein meine unser noch es der die das den dem und nicht gibt schaffen zu bis vor nach weit lange wasser hütte wetter jemand hilfe verletzt gestürzt bitte keiner spät zurück runter welche nächste schon dunkel gehts gibts".split(separator: " ").map(String.init))

/** Rough guess from common words; German unless English clearly wins. */
public func detectLang(_ sentence: String) -> Lang {
    let words = sentence.lowercased().replacingOccurrences(of: "[’']", with: "", options: .regularExpression)
        .components(separatedBy: CharacterSet.letters.inverted)
    var en = 0, de = 0
    for w in words where !w.isEmpty {
        if EN_WORDS.contains(w) { en += 1 }
        if DE_WORDS.contains(w) { de += 1 }
    }
    return en > de ? .en : .de
}

// MARK: - emergency

private let EMERGENCY: [Re] = [
    #"\bhilfe\b"#,
    #"\bnotfall\b"#,
    #"\bnotruf\w*"#,
    #"\bsos\b"#,
    #"\bberg(rettung|wacht)\b"#,
    #"\brega\b"#,
    #"\brettung\b"#,
    #"\b(hubschrauber|helikopter|heli)\b"#,
    #"\b(abgestuerzt|gestuerzt|absturz|abgerutscht)\b"#,
    #"\b(bewusstlos|ohnmaechtig|kollabiert|zusammengebrochen)\b"#,
    #"\breagiert (nicht|nimmer|kaum)\b"#,
    #"\batmet (nicht|kaum)\b"#,
    #"\bkeine? luft\b"#,
    #"\b(blutet|blutung|blut ueberall)\b"#,
    #"\b(gebrochen|bruch)\b"#,
    #"\b(verletzt|verletzung|schwer verletzt)\b"#,
    #"\bkann (nicht|nimmer|nicht mehr) (auftreten|gehen|laufen|aufstehen|weiter)\b"#,
    #"\b(kommen|komme|kommt) (nicht|nimmer|nicht mehr) (weiter|vor|zurueck|runter)\b"#,
    #"\b(brustschmerz\w*|schmerzen in der brust|herzinfarkt|schlaganfall|krampfanfall)\b"#,
    #"\b(lawine|verschuettet)\b"#,
    #"\b(verirrt|verlaufen|vermisst|vermissen)\b"#,
    #"\b(wissen|weiss) (nicht|nimmer) (mehr )?wo (wir|ich) (sind|bin)\b"#,
    #"\b(sitzen|sitze|sitzt|stecken|stecke|steckt|haengen|haenge|haengt) \w* ?\w* ?fest\b"#,
    #"\bblitz\w* \w* ?getroffen\b"#,
    #"\b(unterkuehlt|unterkuehlung|erfroren|erfrierung\w*)\b"#,
    #"\b(schlangenbiss|allergisch\w*|anaphyla\w*)\b"#,
    // English
    #"\b(emergency|sos|mayday|rescue|ambulance|helicopter)\b"#,
    #"\b(need|needs|call for|send|get) help\b|^help\b"#,
    #"\bcall (112|911|999|144|1414)\b"#,
    #"\b(injured|injury|hurt|wounded)\b"#,
    #"\b(fell|fallen|has fallen|slipped and fell)\b"#,
    #"\b(bleeding|bleeds|blood everywhere)\b"#,
    #"\b(unconscious|passed out|collapsed|not breathing|cant breathe|unresponsive)\b"#,
    #"\b(cant|cannot|can not) (move|walk|stand|get up|go on|continue)\b"#,
    #"\bbroken (leg|arm|ankle|wrist|bone)\b|\bbroke (his|her|my) \w+"#,
    #"\b(heart attack|stroke|chest pain|seizure|hypothermia|frostbite|buried)\b"#,
    // asking about the avalanche danger is planning, as "Lawinengefahr" in German; "avalanche" itself stays an emergency
    #"\bavalanche\b(?! (danger|risk|bulletin|forecast|report|level|warnings?|situation|terrain|conditions|rating|beacon|transceiver|gear))"#,
    #"\b(man|person|someone|somebody|hiker) down\b"#,
    #"\b(we are|were|i am|im) (lost|stuck)\b|\bgot lost\b|\bmissing\b"#,
    // a lost person (as in packages/offline): someone is lost, lost in fog, no idea where, nothing familiar for hours;
    // not "lost two hours" or "lost the trail for a minute"
    #"\b(friend|partner|wife|husband|son|daughter|child|kid|he|she|they|someone|somebody) (is|are|got|has got) lost\b|\b(completely|totally|getting) lost\b"#,
    #"\blost in (the )?(fog|whiteout|snow|storm|dark|darkness|mist|clouds?)\b"#,
    #"\b(dont|do not|no longer|no idea) (know )?where (we|i) (are|am)\b|\brecogni[sz]e nothing\b|\bnothing looks familiar\b"#,
    // a person, not "my sunglasses"
    #"\b(cant|cannot|can not) find (him|her|them|(my|our) (friend|partner|wife|husband|son|daughter|kid|kids|child|children|dad|mum|mom|father|mother|brother|sister|group|buddy))\b|\b(hasnt|has not|havent|have not) (returned|come back)\b"#,
    #"\berkennen? nichts\b|\b(irren|irre|laufen) seit \w+ stunden\b"#,
    #"\bfinden (ihn|sie|(unseren|unsere|meinen|meine) (freund\w*|partner\w*|frau|mann|sohn|tochter|kind\w*|vater|mutter|bruder|schwester|gruppe)) nicht\b|\bnicht zurueckgekommen\b"#,
    // a person (not a thing) gone: "ich finde meinen Freund nicht mehr", "mein Kind ist weg"
    #"\bfinde[nt]? (meinen|meine|unseren|unsere|den|die) (freund|freundin|partner|partnerin|frau|mann|kind|kinder|sohn|tochter|bruder|schwester|vater|mutter|papa|mama|opa|oma|begleiter|begleiterin|kollege|kollegin|gruppe) nicht\b"#,
    #"\b(mein|meine|unser|unsere|der|die) (freund|freundin|partner|partnerin|frau|mann|kind|kinder|sohn|tochter|bruder|schwester|vater|mutter|papa|mama|opa|oma|begleiter|begleiterin|kollege|kollegin|gruppe) (ist|sind) (weg|verschwunden|nicht mehr da|nicht zurueck\w*)\b"#,
    // weather: lightning, crevasse, swept away
    #"\b(struck|hit) by lightning\b|\blightning (struck|hit)\b|\bblitz\w* (eingeschlagen|getroffen)\b|\bvom blitz\b"#,
    #"\b(in|into) a crevasse\b|\b(in|in eine|in die|in der) gletscherspalte\b|\bswept away\b|\bmitgerissen\b"#,
    #"\bhypothermic\b|\bchest pains\b|\b(wont|will not|doesnt|does not) wake up\b|\ballergic reaction\b"#,
    #"\b(send|need|needs) (medical )?(assistance|aid)\b|\b(badly|seriously) ill\b|\bill badly\b"#,
].map(Re.init)

private let NEGATOR = Re(#"^(kein|keine|keiner|keinen|niemand|niemanden|nicht|nix|nichts|ohne|no|not|nobody|none|noone|never|isnt|arent|wasnt|werent|dont|didnt|without)$"#)
private let BREAK = Re(#"^(aber|und|doch|sondern|jedoch|jetzt|nur|ausser|but|and|now|only|except)$"#)
private let AUX = Re(#"^(ist|sind|wurde|wurden|hat|haben|sich|hier|gottseidank|zum|glueck|is|are|was|were|got|has|have|been|seriously|thankfully|luckily)$"#)
private let PAST = Re(#"\b(letztes jahr|letzte woche|vor (ein paar |zwei |drei )?jahren|damals|frueher mal|im film|im fernsehen|emotional|last year|last week|years ago|in the movie)\b"#)
private let NOW = Re(#"\b(jetzt|gerade|grad|grade|eben|sofort|now|right now|just)\b"#)
private let COMPOUND_SAFE = Re(#"^(notfall(set|apotheke|decke|plan|nummer?n? gespeichert)|emergency (kit|blanket|number saved))\b"#)
private let SELF_NEG = Re(#"\b(nicht|nimmer|keine?|kaum)\b"#)
private let ALL_GOOD = Re(#"\b(alles (gut|ok|okay|in ordnung)|kein notfall|all good|were fine|we are fine|no emergency)\b"#)
private let CALL_WORD = Re("hilfe|notfall|notruf|help|emergency")

/**
 "fast verlaufen", "nearly fell": the event did not happen. Only right before the word and only
 for events (getting lost, falling), never for a state: "fast bewusstlos" stays an emergency.
 */
private let ALMOST = Re(#"^(fast|beinahe|almost|nearly)$"#)
private let ALMOST_EVENT = Re(#"^(verlaufen|verirrt|gestuerzt|abgestuerzt|abgerutscht|fell|fallen|lost|slipped)$"#)
/** A question about an emergency answered "no" at the end: "Ist jemand verletzt? Nein." */
private let ASKED_NO = Re(#"^(ist|sind|hat|gibt es|is|are|has|is there|anyone|someone|jemand|wer)\b.*\b(nein|no|nope)$"#)
/** Said outright that nothing is wrong: "Mein Kind ist nicht weg", "nobody is missing". */
private let DENIAL = Re(#"\b(ist|sind) (nicht|nicht mehr|keineswegs) (weg|verschwunden|verletzt|gestuerzt|verloren|vermisst)\b|\b(is|are) not (missing|lost|hurt|injured|gone)\b|\b(isnt|arent) (missing|lost|hurt|injured|gone)\b"#)

private func negated(_ tokens: [String], _ start: Int, _ end: Int) -> Bool {
    if start > 0, start < tokens.count, ALMOST.test(tokens[start - 1]), ALMOST_EVENT.test(tokens[start]) { return true }
    var i = start - 1
    while i >= max(0, start - 3) {
        if BREAK.test(tokens[i]) { break }
        if NEGATOR.test(tokens[i]) { return true }
        i -= 1
    }
    // "verletzt ist keiner", "verletzt hat sich niemand"
    var j = end
    while j < min(tokens.count, end + 5) {
        if NEGATOR.test(tokens[j]) { return true }
        if !AUX.test(tokens[j]) { break }
        j += 1
    }
    return false
}

public struct EmergencyCheck: Equatable {
    public var emergency: Bool { !hits.isEmpty }
    public var hits: [String]
    public var negated: [String]
}

public func checkEmergency(_ sentence: String) -> EmergencyCheck {
    let s = normalize(sentence)
    let tokens = s.split(separator: " ").map(String.init)
    var hits: [String] = []
    var neg: [String] = []
    let past = PAST.test(s) && !NOW.test(s)
    for re in EMERGENCY {
        for m in re.matches(s) {
            let rest = String((s as NSString).substring(from: m.index))
            if COMPOUND_SAFE.test(rest) { continue }
            let before = (s as NSString).substring(to: m.index).trimmingCharacters(in: .whitespaces)
            let startTok = m.index == 0 || before.isEmpty ? 0 : before.split(separator: " ").count
            // a phrase that itself holds the negation ("atmet nicht") only looks back
            let selfNeg = SELF_NEG.test(m.text)
            let endTok = selfNeg ? startTok : startTok + m.text.split(separator: " ").count
            if past || negated(tokens, startTok, endTok) { neg.append(m.text) } else { hits.append(m.text) }
        }
    }
    if ALL_GOOD.test(s) && hits.allSatisfy({ CALL_WORD.test($0) }) {
        neg += hits
        hits = []
    }
    if ASKED_NO.test(s) {
        neg += hits
        hits = []
    }
    // a denial counts as a negated emergency word, so a model's notfall gives way to it too
    if hits.isEmpty, let d = DENIAL.matches(s).first { neg.append(d.text) }
    return EmergencyCheck(hits: hits, negated: neg)
}

public func isEmergency(_ s: String) -> Bool { checkEmergency(s).emergency }

// MARK: - minutes

private let WORDS: [String: Int] = [
    "ein": 1, "eine": 1, "einen": 1, "einer": 1, "ne": 1, "ner": 1, "a": 1, "zwei": 2, "zwo": 2, "drei": 3, "vier": 4, "fuenf": 5, "sechs": 6,
    "sieben": 7, "acht": 8, "neun": 9, "zehn": 10, "elf": 11, "zwoelf": 12, "fuenfzehn": 15, "zwanzig": 20, "fuenfundzwanzig": 25,
    "dreissig": 30, "vierzig": 40, "fuenfundvierzig": 45, "fuenfzig": 50, "sechzig": 60, "neunzig": 90,
]

private func asNumber(_ w: String?) -> Int? {
    guard let w else { return nil }
    if let n = Int(w), w.allSatisfy(\.isNumber) { return n }
    return WORDS[w]
}

public func parseMinutes(_ sentence: String) -> Int? {
    let s = normalize(sentence)
    func clamp(_ n: Int) -> Int? { n >= 1 && n <= 1440 ? n : nil }
    if Re(#"\bdrei ?viertel ?stund"#).test(s) { return 45 }
    if Re(#"\b(anderthalb|eineinhalb|einhalb) stund"#).test(s) { return 90 }
    if let g = Re(#"\b(\w+)einhalb stund"#).groups(s), let n = asNumber(g[1]) { return clamp(n * 60 + 30) }
    if Re(#"\bhalbe? ?stund|\bhalbstuend"#).test(s) { return 30 }
    if Re(#"\bviertel ?stund"#).test(s) { return 15 }
    if let g = Re(#"\b(\w+) ?(min|minuten|minute|minutn|mins)\b"#).groups(s), let n = asNumber(g[1]) { return clamp(n) }
    if let g = Re(#"\b(\w+) (?:gute |knappe |ganze |volle )?(stunden|stunde|stund|std|h)\b"#).groups(s) {
        if let n = asNumber(g[1]) { return clamp(n * 60) }
        if Re("^(paar|par)$").test(g[1] ?? "") { return nil }
        return 60
    }
    return nil
}

private func englishMinutes(_ s: String) -> Int? {
    if Re(#"\bhalf an hour\b"#).test(s) { return 30 }
    if Re(#"\b(quarter of an hour|15 min)"#).test(s) { return 15 }
    if let g = Re(#"\b(\d+) ?(min|mins|minutes?)\b"#).groups(s), let n = Int(g[1] ?? "") { return n == 0 ? nil : min(1440, n) }
    if let g = Re(#"\b(an|one|two|three|\d+) hours?\b"#).groups(s), let w = g[1] {
        let n = ["an": 1, "one": 1, "two": 2, "three": 3][w] ?? Int(w) ?? 0
        return n > 0 ? min(1440, n * 60) : nil
    }
    return nil
}

// MARK: - everything else

private let DOWN = Re(#"\b(runter|nunter|hinunter|herunter|abi|obi|ins tal|nach unten|abstieg\w*|absteigen|abbrechen|ausstieg|abkuerz\w*|notabstieg)\b"#)
private let PAIN = Re(#"\b(weh|schmerz\w*|tut \w* ?weh|verstaucht|vertreten|blasen?|umgeknickt|knie|knoechel|ruecken|krampf\w*|huefte)\b"#)
private let TIRED = Re(#"\b(kann nicht mehr|muede|kaputt|fix und fertig|erschoepft|platt|pudding|keine kraft|am ende)\b"#)
private let WEATHER_REASON = Re(#"\b(zieht zu|regnet|regen|schiffet|gewitter|nebel|sturm|schnee|schneit|wetter)\b"#)
private let TOP = Re(#"\b(gipfel|gippfel|oben|obe|pass|hoechste\w* punkt|scheitel)\b"#)
private let HOW_MUCH = Re(#"\b(wie ?viel|wie lang\w*|wie weit|wann|noch weit)\b"#)

private func has(_ s: String, _ p: String) -> Bool { Re(p).test(s) }

private func direction(_ s: String) -> String {
    if has(s, #"\b(hinter uns|vorhin|verpasst|zurueck(liegend)?|schon vorbei|letzte\w*)\b"#) { return "zurueck" }
    if has(s, #"\b(vor uns|voraus|vorne|weiter vorn|kommt noch|kommen noch|auf dem weg noch|unterwegs noch|noch ein\w*)\b"#) { return "voraus" }
    return "egal"
}

private func englishParser(_ s: String) -> Command {
    func h(_ p: String) -> Bool { has(s, p) }
    if h(#"\b(is (it|this|the \w+) safe|should we|can we (still )?(go|make|cross|continue)|is it dangerous)\b"#) { return Command("unklar", ["grund": .s("beurteilung")]) }
    // schema v2: bulletin, reception, which peak, tomorrow (before the older, broader words)
    if h(#"\b(avalanche|slf|wind slab|snowpack|snow situation)\b"#) { return Command("wetter", ["wann": .s("lawinen")]) }
    if h(#"\b(signal|reception|coverage|network|bars|mobile data|dead zone|phone work)\b"#) { return Command("position", ["was": .s("empfang")]) }
    if h(#"\b(which|what|whats) (is )?(that |this |the )?(big |pointy |high |tall )?(peak|mountain|glacier|lake)s?\b|\bthat (big |pointy |high |tall )?(peak|mountain|glacier)\b|\bname of (the|that) (peak|mountain|glacier|lake)\b|\bis that piz\b"#) {
        return Command("position", ["was": .s("gipfel")])
    }
    if h(#"\b(tomorrow\w*|next stage|in the morning)\b"#) { return Command("rest", ["was": .s("morgen")]) }
    if h(#"\b(way down|get down|descend|bail out|abort|quickest way)\b"#) {
        let grund: Value = h(#"\b(pain|hurts|knee|ankle|blister)\b"#) ? .s("schmerz") : h(#"\b(tired|exhausted)\b"#) ? .s("muede") : .null
        return Command("abstieg", ["grund": grund, "art": .s(h(#"\b(gentle|easy|flat)\b"#) ? "sanft" : "kurz")])
    }
    if h(#"\b(break|rest for|stop for|lunch)\b"#) { return Command("pause", ["minuten": .opt(englishMinutes(s))]) }
    if h(#"\b(turn (back|around)|go back|way back|back to the (car|start|parking))\b"#) { return Command("umkehr") }
    if h(#"\b(before dark|before sunset|in daylight)\b"#) { return Command("tageslicht", ["frage": .s("ankunft")]) }
    if h(#"\b(sunrise|get light)\b"#) { return Command("tageslicht", ["frage": .s("hell")]) }
    if h(#"\b(dark|sunset|daylight|light left)\b"#) { return Command("tageslicht", ["frage": .s("dunkel")]) }
    if h(#"\b(ahead of schedule|early)\b"#) { return Command("verspaetung", ["minuten": .opt(englishMinutes(s)), "richtung": .s("frueher")]) }
    if h(#"\b(late|behind schedule|delayed|slower than|slow)\b"#) { return Command("verspaetung", ["minuten": .opt(englishMinutes(s)), "richtung": .s("spaeter")]) }
    if h(#"\b(weather|rain|wind|storm|snow|forecast|cold)\b"#) {
        let wann = h(#"\b(summit|top|pass|highest)\b"#) ? "hoechster_punkt" : h(#"\b(end|destination|finish)\b"#) ? "ende" : h(#"\b(now|here)\b"#) ? "jetzt" : "spaeter"
        return Command("wetter", ["wann": .s(wann)])
    }
    if h(#"\bwhen\b"#) && h(#"\b(arrive|get to|reach|be at|there)\b"#) {
        return Command("ankunft", ["ziel": .s(h(#"\b(summit|top|pass|highest)\b"#) ? "hoechster_punkt" : h(#"\bhut\b"#) ? "huette" : "ende")])
    }
    if h(#"\b(dangerous|exposed|difficult|tricky|steep|hazard)\w*"#) { return Command("stellen") }
    let r = h(#"\b(behind us|missed|passed)\b"#) ? "zurueck" : h(#"\b(ahead|coming up|further on)\b"#) ? "voraus" : "egal"
    func find(_ was: String) -> Command { Command("finde", ["was": .s(was), "richtung": .s(r)]) }
    if h(#"\b(water|drink|spring|fountain)\b"#) { return find("wasser") }
    if h(#"\b(toilet|restroom|wc|loo)\b"#) { return find("wc") }
    if h(#"\b(shelter|cover)\b"#) { return find("unterstand") }
    if h(#"\b(food|eat|restaurant|cafe|hungry|coffee)\b"#) { return find("einkehr") }
    if h(#"\b(hut|cabin|sleep)\b"#) { return find("huette") }
    if h(#"\b(bus|train|station|stop|cable car|gondola)\b"#) { return find("haltestelle") }
    if h(#"\b(how high|altitude|elevation)\b"#) { return Command("position", ["was": .s("hoehe")]) }
    if h(#"\b(climb|uphill|ascent)\b"#) { return Command("rest", ["was": .s("aufstieg")]) }
    if h(#"\b(downhill|descent)\b"#) { return Command("rest", ["was": .s("abstieg")]) }
    if h(#"\b(how far|distance|km left|miles)\b"#) { return Command("rest", ["was": .s("strecke")]) }
    if h(#"\b(how long|time left|hours left)\b"#) { return Command("rest", ["was": .s("zeit")]) }
    if h(#"\b(where are we|where am i|location|position)\b"#) { return Command("position", ["was": .s("ort")]) }
    return Command("unklar", ["grund": .s(h(#"\b(what|where|when|how|who|can|is|are|do)\b"#) ? "ausserhalb" : "unverstaendlich")])
}

public func ruleParser(_ sentence: String) -> Command {
    let s = normalize(sentence)
    if s.isEmpty { return Command("unklar", ["grund": .s("unverstaendlich")]) }
    if isEmergency(sentence) { return Command("notfall") }
    if detectLang(sentence) == .en { return englishParser(s) }

    if has(s, #"\b(ist|wird) (das|es|der weg|die stelle|der hang)\b.*\b(sicher|gefaehrlich|machbar|erlaubt|ok)\b|\b(sollen|duerfen) wir\b|\bkoennen wir\b.*\b(noch|weiter|ueber|rueber|gehen|auf)\b|\b(gefaehrlich|gfaehrlich)\b.*\b(drueber|rueber|da|do)\b|\bhaelt (das|die)\b|\b(trauen|riskieren)\b"#) {
        return Command("unklar", ["grund": .s("beurteilung")])
    }

    // schema v2
    if has(s, #"\b(lawinen\w*|slf|triebschnee|schneedecke|schneelage)\b"#) { return Command("wetter", ["wann": .s("lawinen")]) }
    if has(s, #"\b(empfang|netz|funkloch|handy ?netz|mobilfunk|balken)\b"#) { return Command("position", ["was": .s("empfang")]) }
    if has(s, #"\b(welche\w*|was fuer ein\w*|wie heisst) (der |die |das |dieser |diese )?(berg|gipfel|gletscher|see|spitze)\b"#) { return Command("position", ["was": .s("gipfel")]) }
    if has(s, #"\b(morgen|naechste etappe|morgige\w*)\b"#) { return Command("rest", ["was": .s("morgen")]) }

    if (DOWN.test(s) || PAIN.test(s)) && !HOW_MUCH.test(s) && !has(s, #"\b(pause|rast)\b"#) {
        let grund: Value = PAIN.test(s) ? .s("schmerz") : TIRED.test(s) ? .s("muede") : WEATHER_REASON.test(s) ? .s("wetter")
            : has(s, #"\b(zu spaet|keine zeit|zeit reicht nicht|dunkel)\b"#) ? .s("zeit") : .null
        let art = has(s, #"\b(flach\w*|sanft\w*|bequem\w*|gelenkschonend\w*|weniger steil|nicht so steil|am wenigsten steil|gemuetlich\w*)\b"#) ? "sanft" : "kurz"
        return Command("abstieg", ["grund": grund, "art": .s(art)])
    }

    if has(s, #"\b(pause|pausen|pausse|pausieren|rast|rasten|ausruhen|hinsetzen|brotzeit|vesper|jause)\b"#) { return Command("pause", ["minuten": .opt(parseMinutes(sentence))]) }

    if has(s, #"\b(umkehr\w*|umdrehen|drehen \w* ?um|kehren \w* ?um|zurueck zum|zurueck zur|zurueck zu|zurueck nach|zurueckgehen|rueckweg|zum parkplatz|zum auto|zum start\w*|zrueck)\b"#) { return Command("umkehr") }

    if has(s, #"\b(vor (der )?dunkelheit|vor sonnenuntergang|im hellen|bei tageslicht|bevor es dunkel|bevors dunkel|vorm dunkel\w*|stirnlampe oder|noch hell (an|ankommen|unten|zurueck))"#) { return Command("tageslicht", ["frage": .s("ankunft")]) }
    if has(s, #"\b(sonnenaufgang|sonne auf|wird es (morgen |frueh )?hell|wirds hell|hell wird|licht in der frueh|ohne stirnlampe)\b"#) { return Command("tageslicht", ["frage": .s("hell")]) }
    if has(s, #"\b(dunkel|finster|finschter|sonnenuntergang|sonne unter|tageslicht|noch hell|licht|liacht)\b"#) { return Command("tageslicht", ["frage": .s("dunkel")]) }

    if has(s, #"\b(frueher dran|vorsprung|schneller als geplant|vor dem zeitplan|vor dem plan|zu frueh|z frua|voraus im plan)\b"#) {
        return Command("verspaetung", ["minuten": .opt(parseMinutes(sentence)), "richtung": .s("frueher")])
    }
    if has(s, #"\b(zu spaet|zu spet|z spoot|hinterher|verspaet\w*|hinter dem (zeit)?plan|spaeter dran|verzug|zu langsam|im rueckstand|rueckstand)\b"#) {
        return Command("verspaetung", ["minuten": .opt(parseMinutes(sentence)), "richtung": .s("spaeter")])
    }

    let r = direction(s)
    func find(_ was: String) -> Command { Command("finde", ["was": .s(was), "richtung": .s(r)]) }
    let weatherAsked = has(s, #"\b(wetter|vorhersage|temperatur)\b"#)
    if !weatherAsked {
        if has(s, #"\b(wasser\w*|waser|trinkwasser|quell\w*|brunn\w*|flasche\w*|trinken|durst)\b"#) { return find("wasser") }
        if has(s, #"\b(klo|toilette|wc|pinkeln|aufs klo)\b"#) { return find("wc") }
        if has(s, #"\b(unterstand|unterstell\w*|underesto\w*|schutz|dach|trocken bleiben)\b"#) { return find("unterstand") }
        if has(s, #"\b(essen|gasthaus|gasthof|hunger|einkehr\w*|kaffee|restaurant|wirtschaft|kiosk|imbiss|kuchen|bier)\b"#) { return find("einkehr") }
        if has(s, #"\b(huett\w*|huete|schlafen|uebernacht\w*|biwak)\b"#) { return find("huette") }
        if has(s, #"\b(bus|bahn|banhof|zug|s bahn|gondel|seilbahn|lift|haltestelle)\w*|haltestelle"#) { return find("haltestelle") }
    }

    if has(s, #"\b(wetter|regn\w*|regen|gewitter|wind\w*|kalt|kaelte|schneit|schnee|temperatur|grad|boeen|sturm|vorhersage)\b"#) {
        let wann = has(s, #"\b(am ziel|im tal|ankunft|am ende|unten)\b"#) ? "ende" : TOP.test(s) ? "hoechster_punkt" : has(s, #"\b(jetzt|gerade|grad|hier|momentan)\b"#) ? "jetzt" : "spaeter"
        return Command("wetter", ["wann": .s(wann)])
    }

    if has(s, #"\b(wann|um wie ?viel uhr|uhrzeit)\b"#) && has(s, #"\b(sind|bin|kommen|komme|erreichen|da|an)\b"#) {
        if TOP.test(s) { return Command("ankunft", ["ziel": .s("hoechster_punkt")]) }
        if has(s, #"\bhuett"#) { return Command("ankunft", ["ziel": .s("huette")]) }
        return Command("ankunft", ["ziel": .s("ende")])
    }

    if has(s, #"\b(gefaehrlich\w*|schwierig\w*|ausgesetzt\w*|heikel|heikle\w*|kletter\w*|schluesselstell\w*|gefahr\w*|stellen|steil\w*|exponiert)\b"#) { return Command("stellen") }

    if has(s, #"\b(hoehenmeter|bergauf|aufstieg|hoch noch|rauf)\b"#) { return Command("rest", ["was": .s(has(s, #"\b(runter|abstieg|bergab|hinunter)\b"#) ? "abstieg" : "aufstieg")]) }
    if has(s, #"\b(bergab|abwaerts|abstieg|nunter|runter)\b"#) { return Command("rest", ["was": .s("abstieg")]) }
    if has(s, #"\bwelche\w* (kilometer|km)\b"#) { return Command("position", ["was": .s("ort")]) }
    if has(s, #"\b(wie hoch|wia hoch|welche\w* hoehe|ueber meer|hoehe)\b"#) { return Command("position", ["was": .s("hoehe")]) }
    if has(s, #"\b(wie weit|wia weit|wie ?viele? km|kilometer|km|noch weit|strecke)\b"#) { return Command("rest", ["was": .s("strecke")]) }
    if has(s, #"\b(wie lang\w*|wia lang|wie viele? stunden|dauert|gehzeit)\b"#) { return Command("rest", ["was": .s("zeit")]) }
    if has(s, #"\b(wo sind wir|wo bin (ich|i)|standort|position|wo genau|welche\w* kilometer)\b"#) { return Command("position", ["was": .s("ort")]) }
    if TIRED.test(s) { return Command("abstieg", ["grund": .s("muede"), "art": .s("kurz")]) }

    let words = s.split(separator: " ").count
    let question = has(s, #"\b(wo|wie|wer|was|wann|welche\w*|warum|kannst|gibt)\b"#) || sentence.range(of: #"\?\s*$"#, options: .regularExpression) != nil
    return Command("unklar", ["grund": .s(question && words >= 2 ? "ausserhalb" : "unverstaendlich")])
}
