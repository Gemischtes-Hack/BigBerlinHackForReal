import Foundation

// Every sentence the answer engine can say, in German and English
// (ported from src/lib/companion/messages.ts).

public func dur(_ min: Double) -> String {
    let m = max(0, Int(min.rounded()))
    if m < 60 { return "\(m) min" }
    let h = m / 60
    return m % 60 != 0 ? "\(h) h \(m % 60) min" : "\(h) h"
}

private func hhmm(_ min: Double) -> String {
    let r = ((Int(min.rounded()) % 1440) + 1440) % 1440
    return String(format: "%02d:%02d", r / 60, r % 60)
}

private func dmy(_ iso: String) -> String { iso.split(separator: "-").reversed().joined(separator: ".") }

struct Msg {
    let lang: Lang
    var de: Bool { lang == .de }

    func n(_ x: Double, _ d: Int = 1) -> String {
        let f = NumberFormatter()
        f.locale = Locale(identifier: de ? "de_DE" : "en_GB")
        f.numberStyle = .decimal
        f.maximumFractionDigits = d
        let s = f.string(from: NSNumber(value: x)) ?? "\(x)"
        return s.range(of: #"^-0([.,]0*)?$"#, options: .regularExpression) != nil ? "0" : s
    }
    func dist(_ km: Double) -> String { km < 1 ? "\(max(10, Int((km * 100).rounded()) * 10)) m" : "\(n(km)) km" }
    func clock(_ min: Double) -> String { Int(min.rounded()) >= 1440 ? "\(hhmm(min)) (\(de ? "nach Mitternacht" : "after midnight"))" : hhmm(min) }
    func span(_ lo: Double, _ hi: Double, _ unit: String, _ d: Int = 0) -> String {
        n(lo, d) == n(hi, d) ? "\(n(lo, d)) \(unit)" : "\(n(lo, d)) \(de ? "bis" : "to") \(n(hi, d)) \(unit)"
    }
    var compass: [String] {
        de ? ["Norden", "Nordosten", "Osten", "Südosten", "Süden", "Südwesten", "Westen", "Nordwesten"]
            : ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]
    }
    var numbers: [(number: String, label: String)] {
        [("112", de ? "Notruf (ganz Europa)" : "Emergency (all of Europe)"),
         ("1414", de ? "Rega (Schweiz)" : "Rega air rescue (Switzerland)"),
         ("140", de ? "Alpinnotruf (Österreich)" : "Mountain rescue (Austria)")]
    }
    var stampLocale: String { de ? "de_DE" : "en_GB" }

    // emergency
    var noGps: String { de ? "Kein GPS-Standort. Sag, wo ihr zuletzt wart und wohin ihr gegangen seid." : "No GPS position. Say where you last were and which way you went." }
    var latLon: String { de ? "Breite, Länge (WGS84)" : "latitude, longitude (WGS84)" }
    func accuracy(_ m: Int) -> String { de ? "auf etwa \(m) m genau" : "accurate to about \(m) m" }
    var justMeasured: String { de ? "gerade gemessen" : "just measured" }
    func measuredAgo(_ d: String) -> String { de ? "vor \(d) gemessen" : "measured \(d) ago" }
    var emergencyTitle: String { de ? "Notruf 112" : "Call 112" }
    var call112: String { de ? "Ruf jetzt 112 an. 112 geht in ganz Europa, auch ohne SIM und über fremde Netze." : "Call 112 now. 112 works across Europe, also without a SIM and over other networks." }
    func yourPosition(_ c: String, _ note: String) -> String { de ? "Dein gemessener Standort: \(c) (\(note))." : "Your measured position: \(c) (\(note))." }
    var noSignal: String { de ? "Kein Netz: wenn möglich höher oder ins Freie gehen und erneut versuchen." : "No signal: if you can, move higher or into the open and try again." }

    // where and when
    func otherDay(_ saved: String, _ today: String) -> String { de ? "Die Tour ist für den \(dmy(saved)) gespeichert, heute ist der \(dmy(today))." : "The tour is saved for \(dmy(saved)), today is \(dmy(today))." }
    func manualKm(_ km: Double) -> String { de ? "Standort von Hand gesetzt: km \(n(km))." : "Position set by hand: km \(n(km))." }
    var plannedSpot: String { de ? "Kein GPS-Standort: gerechnet mit der Stelle, an der ihr laut Plan jetzt wärt." : "No GPS position: using the spot where you would be by the plan now." }
    func notOnTour(_ d: String) -> String { de ? "Du bist nicht auf dieser Tour (\(d) entfernt). Antworten beziehen sich auf den Start der Tour." : "You are not on this tour (\(d) away). Answers refer to the start of the tour." }
    func offRoute(_ d: String) -> String { de ? "Ihr seid etwa \(d) neben der gespeicherten Route. Alles gilt ab dem nächsten Punkt der Route." : "You are about \(d) off the saved route. Everything counts from the nearest point of the route." }
    var sunComputed: String { de ? "Sonnenzeiten berechnet, nicht aus der Vorhersage." : "Sun times computed, not from the forecast." }
    var sunNoDate: String { de ? "Kein Datum gespeichert, deshalb keine Sonnenzeiten." : "No date saved, so no sun times." }
    var sunOnDevice: String { de ? "Sonnenzeiten auf dem Gerät berechnet." : "Sun times computed on the device." }
    var sunUnknown: String { de ? "Sonnenuntergang nicht bekannt." : "Sunset not known." }
    var sunriseUnknown: String { de ? "Sonnenaufgang nicht bekannt." : "Sunrise not known." }
    var horizon: String { de ? "Sonnenuntergang bei freiem Horizont; im Wald, in Schluchten und hinter Bergen wird es früher dunkel." : "Sunset at a free horizon; in forests, gorges and behind mountains it gets dark earlier." }
    func afterSunset(_ d: String, _ set: String) -> String { de ? "Das ist \(d) nach Sonnenuntergang (\(set)). Stirnlampe nötig." : "That is \(d) after sunset (\(set)). You will need a headlamp." }
    func reserve(_ set: String, _ d: String) -> String { de ? "Sonnenuntergang \(set), also \(d) Reserve." : "Sunset \(set), so \(d) to spare." }
    func thinReserve(_ min: Int) -> String { de ? " Das ist weniger als die geplanten \(min) min Reserve." : " That is less than the planned \(min) min reserve." }
    func hazard(_ from: Double, _ to: Double, _ title: String, _ danger: Bool, _ source: String) -> String {
        "km \(n(from))–\(n(to)): \(title) (\(danger ? (de ? "Gefahr" : "danger") : de ? "Vorsicht" : "caution"), \(de ? "Quelle" : "source"): \(source))"
    }
    func savedState(_ when: String) -> String { de ? "Stand beim Speichern (\(when)). Was sich seither geändert hat, ist nicht bekannt." : "As saved (\(when)). Anything that changed since is not known." }
    var plannedPace: String { de ? "Gerechnet mit dem geplanten Tempo ab hier." : "Computed at the planned pace from here." }

    // ways
    func wayOn(_ end: String) -> String { de ? "weiter nach \(end)" : "on to \(end)" }
    func wayBack(_ start: String) -> String { de ? "zurück nach \(start)" : "back to \(start)" }
    func wayDown(_ name: String, _ behind: Bool) -> String { de ? "Abstieg \(name)\(behind ? " (ein Stück zurück)" : "")" : "way down \(name)\(behind ? " (a bit back)" : "")" }
    func wayLine(_ k: Int, _ name: String, _ d: String, _ t: String, _ up: Int, _ down: Int, _ at: String) -> String {
        de ? "\(k). \(name): \(d), \(t), \(up) m hinauf, \(down) m hinunter, an um \(at)." : "\(k). \(name): \(d), \(t), \(up) m up, \(down) m down, arriving \(at)."
    }
    func lastMissed(_ at: String) -> String { de ? " Die letzte Abfahrt um \(at) ist bei diesem Tempo nicht mehr zu schaffen." : " At this pace you miss the last departure at \(at)." }
    func waySpots(_ k: Int) -> String { de ? " \(k) gespeicherte \(k == 1 ? "Stelle" : "Stellen") auf dem Stück." : " \(k) saved \(k == 1 ? "spot" : "spots") on this part." }
    var waysNotSaved: String { de ? "Abstiege abseits der Route sind nicht gespeichert; es kann kürzere geben." : "Ways down off the route are not saved; there may be shorter ones." }
    var waysMeasured: String { de ? "Abstiege wurden beim Planen gemessen; ob sie heute begehbar sind, ist nicht bekannt." : "Ways down were measured when planning; whether they are passable today is not known." }

    // delay and pause
    var scheduleTitle: String { de ? "Zeitplan" : "Schedule" }
    func plannedWas(_ end: String, _ at: String, _ d: String, _ late: Bool, _ now: String) -> String {
        de ? "Geplant war \(end) um \(at). Mit \(d) \(late ? "Verspätung" : "Vorsprung"): gegen \(now)." : "\(end) was planned for \(at). With \(d) \(late ? "delay" : "ahead"): around \(now)."
    }
    func byGps(_ at: String, _ diff: Double) -> String {
        let rel = abs(diff) < 5 ? (de ? "im Plan" : "on schedule") : "\(dur(abs(diff))) \(diff > 0 ? (de ? "später" : "later") : (de ? "früher" : "earlier")) \(de ? "als geplant" : "than planned")"
        return de ? "Nach Standort und Uhrzeit: an gegen \(at) (\(rel))." : "By position and time: arriving around \(at) (\(rel))."
    }
    var askMinutes: String { de ? "Sag, um wie viele Minuten ihr verschoben seid, oder schalte GPS ein." : "Say how many minutes you are off, or turn on GPS." }
    var waysFromHere: String { de ? "Wege von hier:" : "Ways from here:" }
    var weatherForPlan: String { de ? "Das gespeicherte Wetter gilt für die geplanten Zeiten, nicht für die neuen." : "The saved weather is for the planned times, not the new ones." }
    var pauseTitle: String { de ? "Pause" : "Break" }
    var pauseDefault: String { de ? "Ohne Angabe gerechnet mit 15 min." : "No length given, using 15 min." }
    func pauseLine(_ d: String, _ at: String, _ end: String) -> String { de ? "Mit \(d) Pause seid ihr gegen \(at) in \(end)." : "With a \(d) break you reach \(end) around \(at)." }
    func breaksIncluded(_ m: Double) -> String { de ? "Übliche Pausen (\(Int(m)) min je Stunde) sind in der Gehzeit schon enthalten." : "Usual breaks (\(Int(m)) min per hour) are already in the walking time." }
    var noBreaks: String { de ? "Die gespeicherte Gehzeit enthält keine Pausen; jede weitere Pause kommt dazu." : "The saved walking time has no breaks; every break adds to it." }

    // descent and turning back
    var quickestDown: String { de ? "Schnellster Weg hinunter" : "Quickest way down" }
    var gentlestDown: String { de ? "Weg mit dem wenigsten Abstieg" : "Way with the least descent" }
    var noWay: String { de ? "Kein Weg gespeichert." : "No way saved." }
    var slower: String { de ? "Zeiten gelten für normales Tempo; rechnet mit deutlich mehr." : "Times are for a normal pace; expect much longer." }
    var cannotWalk: String { de ? "Wenn jemand nicht mehr gehen kann: Notruf 112." : "If someone cannot walk any more: call 112." }
    var turnTitle: String { de ? "Umkehren" : "Turning back" }
    func backLine(_ start: String, _ d: String, _ t: String, _ at: String) -> String { de ? "Zurück nach \(start): \(d), \(t), an um \(at)." : "Back to \(start): \(d), \(t), arriving \(at)." }
    func turnBy(_ at: String) -> String { de ? "Um vor Sonnenuntergang zurück zu sein, spätestens um \(at) umkehren." : "To be back before sunset, turn around by \(at) at the latest." }
    var noDaylightBack: String { de ? "Für den ganzen Rückweg reicht das Tageslicht nicht mehr." : "There is not enough daylight left for the whole way back." }
    var onWayBack: String { de ? "Auf dem Rückweg gespeichert:" : "Saved on the way back:" }

    // daylight and arrival
    var sunriseTitle: String { de ? "Sonnenaufgang" : "Sunrise" }
    func sunriseLine(_ at: String) -> String { de ? "Die Sonne geht um \(at) auf." : "The sun rises at \(at)." }
    var daylightTitle: String { de ? "Tageslicht" : "Daylight" }
    var beforeDarkTitle: String { de ? "Ankunft vor Dunkelheit" : "Arriving before dark" }
    func atPace(_ at: String, _ end: String) -> String { de ? "Im geplanten Tempo seid ihr gegen \(at) in \(end)." : "At the planned pace you reach \(end) around \(at)." }
    func sunsetIn(_ at: String, _ d: String) -> String { de ? "Sonnenuntergang um \(at), also in \(d)." : "Sunset at \(at), so in \(d)." }
    func sunsetAgo(_ at: String, _ d: String) -> String { de ? "Sonnenuntergang um \(at), vor \(d)." : "Sunset was at \(at), \(d) ago." }
    var arrivalTitle: String { de ? "Ankunft" : "Arrival" }
    func arriveAt(_ name: String, _ at: String) -> String { de ? "\(name): gegen \(at)." : "\(name): around \(at)." }
    func arriveIn(_ name: String, _ d: String, _ at: String) -> String { de ? "\(name): in \(d), gegen \(at)." : "\(name): in \(d), around \(at)." }
    func near(_ name: String) -> String { de ? " bei \(name)" : " near \(name)" }
    func highest(_ ele: Int, _ km: Double) -> String { de ? "Höchster Punkt (\(ele) m, km \(n(km)))" : "Highest point (\(ele) m, km \(n(km)))" }
    var hutsNotSaved: String { de ? "Hütten wurden für diese Tour nicht gespeichert." : "Huts were not saved for this tour." }
    var noHutAhead: String { de ? "Auf dem weiteren Weg ist keine Hütte gespeichert." : "No hut is saved on the way ahead." }
    func behind(_ name: String) -> String { de ? "\(name): liegt schon hinter euch." : "\(name): already behind you." }

    // finding places
    func poi(_ kind: String) -> (one: String, many: String) {
        let t: [String: (String, String)] = de
            ? ["water": ("Wasserstelle", "Wasserstellen"), "hut": ("Hütte", "Hütten"), "food": ("Einkehr", "Einkehrmöglichkeiten"), "shelter": ("Unterstand", "Unterstände"), "stop": ("Haltestelle", "Haltestellen"), "wc": ("WC", "WCs")]
            : ["water": ("Water", "water points"), "hut": ("Hut", "huts"), "food": ("Food and drink", "places to eat"), "shelter": ("Shelter", "shelters"), "stop": ("Stop", "stops"), "wc": ("Toilet", "toilets")]
        let x = t[kind] ?? (kind, kind)
        return (x.0, x.1)
    }
    func poisNotSaved(_ many: String) -> String { de ? "\(many) wurden für diese Tour nicht gespeichert." : "No \(many) were saved for this tour." }
    func noneSaved(_ many: String, _ w: String) -> String {
        de ? "Keine \(many)\(w == "voraus" ? " auf dem weiteren Weg" : w == "zurueck" ? " auf dem Weg hinter euch" : "") gespeichert."
            : "No \(many) saved\(w == "voraus" ? " on the way ahead" : w == "zurueck" ? " on the way behind you" : "")."
    }
    var absenceIsNotProof: String { de ? "Das heißt nicht, dass es keine gibt." : "That does not mean there are none." }
    var waterUnknown: String { de ? "Ob dort heute Wasser fließt und ob es trinkbar ist, ist nicht bekannt." : "Whether water flows there today and whether it is drinkable is not known." }
    var openUnknown: String { de ? "Ob heute geöffnet ist, ist nicht bekannt." : "Whether it is open today is not known." }
    var mapState: String { de ? "Stand der Karte beim Speichern, nicht vor Ort geprüft." : "Map as saved, not checked on site." }
    func poiLine(_ name: String, _ along: String, _ ahead: Bool, _ t: String, _ side: String?, _ crow: String?, _ dir: String, _ note: String, _ source: String) -> String {
        if de {
            return "\(name): auf der Route \(along) \(ahead ? "voraus" : "zurück") (etwa \(t))\(side.map { ", dann \($0) abseits" } ?? "").\(crow.map { " Luftlinie \($0) Richtung \(dir)." } ?? " Ihr seid praktisch dort.")\(note) (Quelle: \(source))"
        }
        return "\(name): \(along) \(ahead ? "ahead" : "back") along the route (about \(t))\(side.map { ", then \($0) off the route" } ?? "").\(crow.map { " \($0) as the crow flies to the \(dir)." } ?? " You are practically there.")\(note) (source: \(source))"
    }

    // rest and position
    var restTitle: String { de ? "Rest der Tour" : "Rest of the tour" }
    func restDist(_ d: String, _ end: String) -> String { de ? "Noch \(d) bis \(end)." : "\(d) left to \(end)." }
    func restTime(_ d: String, _ end: String, _ breaks: Bool) -> String { de ? "Noch \(d) bis \(end)\(breaks ? ", Pausen eingerechnet" : ", ohne Pausen")." : "\(d) left to \(end)\(breaks ? ", breaks included" : ", without breaks")." }
    func restUp(_ m: Int, _ end: String) -> String { de ? "Noch \(m) m hinauf bis \(end)." : "\(m) m of climbing left to \(end)." }
    func restDown(_ m: Int, _ end: String) -> String { de ? "Noch \(m) m hinunter bis \(end)." : "\(m) m of descent left to \(end)." }
    func nextMark(_ name: String, _ ele: Int?, _ d: String, _ t: String) -> String {
        let h = ele.map { " (\($0) m)" } ?? ""
        return de ? "Als Nächstes: \(name)\(h) in \(d), etwa \(t)." : "Next: \(name)\(h) in \(d), about \(t)."
    }
    func between(_ a: String, _ b: String) -> String { de ? "Zwischen \(a) und \(b)." : "Between \(a) and \(b)." }
    func departures(_ stop: String, _ note: String) -> String { de ? "Ab \(stop): \(note)" : "From \(stop): \(note)" }
    func lastDeparture(_ at: String, _ spare: String) -> String { de ? "Die ersten letzten Abfahrten sind um \(at), \(spare) nach eurer Ankunft." : "The last trains start leaving at \(at), \(spare) after you arrive." }
    func lastGone(_ at: String) -> String { de ? "Die letzte Abfahrt um \(at) ist bei diesem Tempo nicht zu schaffen." : "At this pace you miss the last departure at \(at)." }
    func restExtra(_ t: String, _ up: Int, _ down: Int) -> String { de ? "Etwa \(t), \(up) m hinauf, \(down) m hinunter." : "About \(t), \(up) m up, \(down) m down." }
    var positionTitle: String { de ? "Standort" : "Position" }
    func heightHere(_ m: Int) -> String { de ? "Die Route liegt hier auf etwa \(m) m." : "The route is at about \(m) m here." }
    func kmOf(_ km: Double, _ total: Double, _ start: String, _ end: String) -> String { de ? "Kilometer \(n(km)) von \(n(total)) (\(start) → \(end))." : "Kilometre \(n(km)) of \(n(total)) (\(start) → \(end))." }
    func measured(_ c: String, _ note: String) -> String { de ? "Gemessen: \(c) (\(note))." : "Measured: \(c) (\(note))." }
    func nearest(_ name: String, _ d: String, _ dir: String) -> String { de ? "Nächster gespeicherter Ort: \(name), \(d) Richtung \(dir)." : "Nearest saved place: \(name), \(d) to the \(dir)." }
    var heightFromDem: String { de ? "Höhe aus dem Geländemodell der Route, nicht vom GPS." : "Height from the terrain model of the route, not from GPS." }

    // weather
    var weatherTitle: String { de ? "Wetter" : "Weather" }
    var noForecast: String { de ? "Für diese Tour ist keine Vorhersage gespeichert." : "No forecast is saved for this tour." }
    func forecastSource(_ models: String, _ when: String) -> String {
        de ? "Vorhersage von \(models), geladen \(when), für die geplanten Zeiten. Neuere Warnungen sind nicht bekannt." : "Forecast from \(models), loaded \(when), for the planned times. Newer warnings are not known."
    }
    func noForecastAt(_ w: String) -> String { de ? "\(w): keine Vorhersage gespeichert." : "\(w): no forecast saved." }
    func weatherAt(_ w: String, _ at: String, _ temp: String, _ feels: String, _ gust: String, _ rain: String, _ prob: String?, _ thunder: Bool) -> String {
        de ? "\(w) (geplant \(at)): \(temp), gefühlt \(feels), Böen \(gust), Niederschlag \(rain)\(prob.map { " (\($0))" } ?? "")\(thunder ? ", Gewitter in mindestens einem Modell" : "")."
            : "\(w) (planned \(at)): \(temp), feels like \(feels), gusts \(gust), precipitation \(rain)\(prob.map { " (\($0))" } ?? "")\(thunder ? ", thunderstorms in at least one model" : "")."
    }
    var here: String { de ? "Hier" : "Here" }
    var highestPoint: String { de ? "Höchster Punkt" : "Highest point" }
    var noForecastAhead: String { de ? "Für den weiteren Weg ist keine Vorhersage gespeichert." : "No forecast is saved for the way ahead." }
    func kmPlanned(_ km: Double, _ at: String) -> String { de ? "km \(n(km)), geplant \(at)" : "km \(n(km)), planned \(at)" }
    func strongestGusts(_ v: String, _ w: String) -> String { de ? "Stärkste Böen: \(v) (\(w))." : "Strongest gusts: \(v) (\(w))." }
    func heaviestRain(_ v: String, _ w: String) -> String { de ? "Stärkster Niederschlag: \(v) (\(w))." : "Heaviest precipitation: \(v) (\(w))." }
    var noRain: String { de ? "Kein Niederschlag in der gespeicherten Vorhersage." : "No precipitation in the saved forecast." }
    func coldest(_ v: String, _ w: String) -> String { de ? "Kälteste gefühlte Temperatur: \(v) (\(w))." : "Coldest feels-like temperature: \(v) (\(w))." }
    func thunderAt(_ w: String) -> String { de ? "Gewitter in der Vorhersage: \(w)." : "Thunderstorms in the forecast: \(w)." }
    var partMissing: String { de ? "Für einen Teil des Weges fehlt die Vorhersage." : "Part of the way has no forecast." }
    func spread(_ k: Int) -> String { de ? "Spannen zeigen die Unterschiede zwischen \(k) Modellen." : "Ranges show the differences between \(k) models." }

    // spots, judgement, help
    var spotsTitle: String { de ? "Gespeicherte Stellen voraus" : "Saved spots ahead" }
    var noSpotAhead: String { de ? "Auf dem weiteren Weg ist keine Stelle gespeichert." : "No spot is saved on the way ahead." }
    var judgeTitle: String { de ? "Das beurteile ich nicht" : "I don't judge that" }
    var judgeLine: String { de ? "Ob etwas geht, entscheidet ihr vor Ort. Im Zweifel umkehren." : "Whether it is possible is your decision on site. If in doubt, turn back." }
    var savedAhead: String { de ? "Gespeichert auf dem weiteren Weg:" : "Saved on the way ahead:" }
    var help: String {
        de ? "Frag nach Reststrecke, Ankunft, Tageslicht, Wegen hinunter, Umkehren, Wasser, Hütten, Haltestellen, Wetter oder gespeicherten Stellen."
            : "Ask about distance left, arrival, daylight, ways down, turning back, water, huts, stops, weather or saved spots."
    }
    var outsideTitle: String { de ? "Dafür bin ich nicht da" : "That is not what I am for" }
    var notUnderstoodTitle: String { de ? "Nicht verstanden" : "Not understood" }
    var noTourTitle: String { de ? "Keine Tour gespeichert" : "No tour saved" }
    var noTourLine: String { de ? "Ohne gespeicherte Tour kann ich das nicht ausrechnen." : "Without a saved tour I cannot compute that." }
}
