import Foundation

// Emergency words checked before anything else, trimmed from the November prototype
// (wander-tourenplaner bbh/feat-ios, Rules.swift). Negation in the three words before
// a hit ("keiner verletzt") suppresses it; everything else counts as an emergency.

public func normalize(_ s: String) -> String {
    var t = s.lowercased()
    for (a, b) in [("ß", "ss"), ("ä", "ae"), ("ö", "oe"), ("ü", "ue")] { t = t.replacingOccurrences(of: a, with: b) }
    t = t.replacingOccurrences(of: "['’`´]", with: "", options: .regularExpression)
    t = t.replacingOccurrences(of: "[^a-z0-9]+", with: " ", options: .regularExpression)
    return t.trimmingCharacters(in: .whitespaces)
}

private let EMERGENCY: [NSRegularExpression] = [
    #"\b(hilfe|notfall|notruf\w*|sos|rega|rettung|bergrettung|bergwacht)\b"#,
    #"\b(hubschrauber|helikopter|heli)\b"#,
    #"\b(abgestuerzt|gestuerzt|absturz|abgerutscht)\b"#,
    #"\b(bewusstlos|ohnmaechtig|kollabiert|zusammengebrochen)\b"#,
    #"\b(atmet (nicht|kaum)|keine? luft|reagiert (nicht|kaum))\b"#,
    #"\b(blutet|blutung|gebrochen|bruch|verletzt|verletzung)\b"#,
    #"\bkann (nicht|nicht mehr) (auftreten|gehen|laufen|aufstehen|weiter)\b"#,
    #"\b(lawine|verschuettet|verirrt|verlaufen|vermisst|unterkuehlt)\b"#,
    #"\b(emergency|sos|mayday|rescue|ambulance|helicopter|help)\b"#,
    #"\b(injured|injury|hurt|fell|fallen|bleeding|unconscious|collapsed|not breathing|lost|stuck)\b"#,
].map { try! NSRegularExpression(pattern: $0) }

private let NEGATORS: Set<String> = ["kein", "keine", "keiner", "keinen", "niemand", "nicht", "nichts", "ohne",
                                     "no", "not", "nobody", "none", "never", "isnt", "dont", "without"]
private let SAFE_COMPOUND = try! NSRegularExpression(pattern: #"^(notfall(set|apotheke|decke|nummer)|emergency (kit|blanket|number))"#)

public func emergencyHits(_ sentence: String) -> [String] {
    let s = normalize(sentence)
    let ns = s as NSString
    var hits: [String] = []
    for re in EMERGENCY {
        for m in re.matches(in: s, range: NSRange(location: 0, length: ns.length)) {
            let rest = ns.substring(from: m.range.location)
            if SAFE_COMPOUND.firstMatch(in: rest, range: NSRange(location: 0, length: (rest as NSString).length)) != nil { continue }
            let before = ns.substring(to: m.range.location).split(separator: " ").suffix(3).map(String.init)
            if before.contains(where: NEGATORS.contains) { continue }
            hits.append(ns.substring(with: m.range))
        }
    }
    return hits
}

public func isEmergency(_ s: String) -> Bool { !emergencyHits(s).isEmpty }

public enum Intent: String, Sendable { case emergency, remainingDistance = "remaining_distance", unclear }

private let REMAINING = try! NSRegularExpression(pattern: #"\b(wie weit|wie viele? (km|kilometer|meter)|noch weit|restlich\w*|how far|remaining|distance left|left to go)\b"#)

/** Emergency first, then the one intent this spike answers. */
public func intent(of sentence: String) -> Intent {
    if isEmergency(sentence) { return .emergency }
    let s = normalize(sentence)
    if REMAINING.firstMatch(in: s, range: NSRange(location: 0, length: (s as NSString).length)) != nil { return .remainingDistance }
    return .unclear
}
