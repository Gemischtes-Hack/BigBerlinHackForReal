import Foundation

// Sentences for the schema v2 answers (Answer2.swift), German and English.
extension Msg {
    // reception
    var receptionTitle: String { de ? "Handyempfang" : "Mobile reception" }
    var noCoverageData: String { de ? "Für diese Tour ist keine Abdeckungskarte gespeichert." : "No coverage map is saved for this tour." }
    func coverageClass(_ c: String) -> String {
        switch c {
        case "all3": return de ? "alle drei Netze" : "all three networks"
        case "lt3": return de ? "einzelne Netze (weniger als 3)" : "some networks (fewer than 3)"
        default: return de ? "keine Abdeckung" : "no coverage"
        }
    }
    func coverageHere(_ km: String, _ c: String) -> String { de ? "Hier (km \(km)): \(c) auf der 4G-Abdeckungskarte." : "Here (km \(km)): \(c) shown on the 4G coverage map." }
    func coverageHereShort(_ c: String) -> String { de ? "Abdeckung hier laut Karte: \(c)." : "Coverage here on the map: \(c)." }
    func coverageAgain(_ km: String, _ d: String, _ t: String) -> String { de ? "Nächste Abdeckung voraus: km \(km) (\(d), etwa \(t) im geplanten Tempo)." : "Next coverage ahead: km \(km) (\(d), about \(t) at planned pace)." }
    func coverageBehind(_ km: String, _ d: String, _ t: String) -> String { de ? "Hinter euch: km \(km) (\(d), etwa \(t) zurück)." : "Behind you: km \(km) (\(d), about \(t) back)." }
    func nextNoCoverage(_ a: String, _ b: String, _ len: Int, _ t: String) -> String { de ? "Nächstes Stück ohne Abdeckung: km \(a)–\(b), \(len) m, in etwa \(t)." : "Next stretch without coverage: km \(a)–\(b), \(len) m, in about \(t)." }
    var noGapAhead: String { de ? "Auf dem Rest der Etappe ist kein Stück ohne Abdeckung gespeichert." : "No stretch without coverage is stored on the rest of today's stage." }
    var call112Any: String { de ? "112 und 1414 verbinden über jedes verfügbare Netz. Wo kein Netz angezeigt wird, kann ein Anruf trotzdem klappen oder scheitern. Die Rega-App sendet den Standort, braucht aber Netz." : "112 and 1414 connect over any available network. Where no network is shown, a call may still work or fail. The Rega app sends your position but needs a signal." }
    var coverageModel: String { de ? "Abdeckungskarte BAKOM, Stand 30.04.2026: ein Modell für draussen, ohne Abschattung im Gelände und ohne Netzlast. Ohne Gewähr." : "Coverage map BAKOM, data as of 30.04.2026: a model for outdoors, without terrain shading or network load. No guarantee." }
    var noEmergencyPhones: String { de ? "Notruftelefone sind nicht gespeichert (keine in OpenStreetMap im Umkreis von 3 km)." : "No emergency phones are stored (none in OpenStreetMap within 3 km)." }

    // peaks
    var peaksTitle: String { de ? "Berge ringsum" : "Peaks around you" }
    var noPeaks: String { de ? "Im Umkreis von 12 km sind keine benannten Gipfel gespeichert." : "No named peaks are saved within 12 km." }
    func peaksAround(_ list: String) -> String { de ? "Benannte Gipfel ringsum: \(list)." : "Named peaks around you: \(list)." }
    func peakDetail(_ n: String, _ ele: Int, _ d: String, _ dir: String, _ deg: Int, _ above: Int) -> String {
        de ? "\(n) (\(ele) m): \(d) Richtung \(dir) (\(deg)°), etwa \(abs(above)) m \(above >= 0 ? "über" : "unter") euch."
           : "\(n) (\(ele) m): \(d) to the \(dir) (\(deg)°), about \(abs(above)) m \(above >= 0 ? "above" : "below") you."
    }
    func glacierNear(_ n: String, _ d: String, _ km: String) -> String { de ? "Gletscher: \(n), etwa \(d) neben der Route bei km \(km)." : "Glacier: \(n), about \(d) from the route near km \(km)." }
    func lakeNear(_ n: String, _ d: String, _ dir: String) -> String { de ? "See: \(n), \(d) Richtung \(dir)." : "Lake: \(n), \(d) \(dir)." }
    var lineOfSight: String { de ? "Sichtlinie nicht berechnet: ein Gipfel der Liste kann hinter einem Grat verborgen sein." : "Line of sight not computed: a peak in this list can be hidden behind a ridge." }
    var peaksSource: String { de ? "Namen aus OpenStreetMap, Gipfel bis 12 km." : "Names from OpenStreetMap, peaks within 12 km." }

    // avalanche bulletin
    var avalancheTitle: String { de ? "Lawinenbulletin" : "Avalanche bulletin" }
    var noBulletin: String { de ? "Für diese Tour ist kein Lawinenbulletin gespeichert." : "No avalanche bulletin is saved for this tour." }
    func level(_ r: String?, _ sub: String?) -> String {
        let n = ["low": 1, "moderate": 2, "considerable": 3, "high": 4, "very_high": 5][r ?? ""]
        guard let n else { return de ? "Stufe unbekannt" : "level unknown" }
        let word = de ? ["gering", "mässig", "erheblich", "gross", "sehr gross"][n - 1] : ["low", "moderate", "considerable", "high", "very high"][n - 1]
        let part = sub == "minus" ? (de ? " (unterer Bereich)" : " (lower range)") : sub == "plus" ? (de ? " (oberer Bereich)" : " (upper range)") : ""
        return de ? "Stufe \(n) \(word)\(part)" : "level \(n) \(word)\(part)"
    }
    func bulletinExpired(_ ago: String, _ until: String) -> String { de ? "Dieses Lawinenbulletin ist seit \(ago) abgelaufen (\(until)). Das aktuelle ist nicht auf dem Handy." : "This avalanche bulletin expired \(ago) ago (\(until)). The current one is not on the phone." }
    func bulletinIssued(_ from: String, _ until: String) -> String { de ? "SLF-Lawinenbulletin, herausgegeben \(from), gültig bis \(until)." : "SLF avalanche bulletin, issued \(from), valid until \(until)." }
    func bulletinRegion(_ r: String, _ a: String, _ b: String, _ lvl: String) -> String { de ? "\(r) (km \(a)–\(b)): \(lvl)." : "\(r) (km \(a)–\(b)): \(lvl)." }
    func problemName(_ t: String) -> String {
        let en = ["wind_slab": "wind slab", "persistent_weak_layers": "persistent weak layers", "new_snow": "new snow", "wet_snow": "wet snow", "gliding_snow": "gliding snow"]
        let dt = ["wind_slab": "Triebschnee", "persistent_weak_layers": "Altschnee", "new_snow": "Neuschnee", "wet_snow": "Nassschnee", "gliding_snow": "Gleitschnee"]
        return (de ? dt[t] : en[t]) ?? t
    }
    func problem(_ n: String, _ low: Int?, _ aspects: String) -> String {
        let above = low.map { de ? " über \($0) m" : " above \($0) m" } ?? ""
        return de ? "Problem: \(n)\(above), Expositionen \(aspects)." : "Problem: \(n)\(above) on \(aspects) slopes."
    }
    func notAbove(_ low: Int) -> String { de ? "Der Rest der Etappe bleibt laut Profil unter \(low) m." : "The rest of the stage stays below \(low) m in the profile." }
    func onYourWayAbove(_ low: Int, _ spans: String, _ names: String, _ steep: Int) -> String {
        let n = names.isEmpty ? "" : " (\(names))"
        return de ? "Auf eurem Weg über \(low) m: \(spans)\(n). Gespeichertes Gelände steiler als 30° dort: \(steep) Stücke."
                  : "On your way above \(low) m: \(spans)\(n). Stored terrain steeper than 30° there: \(steep) \(steep == 1 ? "stretch" : "stretches")."
    }
    func slfText(_ c: String) -> String { de ? "SLF-Text: „\(c)“" : "SLF text (German): \"\(c)\"" }
    var bulletinRegions: String { de ? "Das Bulletin beschreibt Regionen, nicht euren Hang. Hänge oberhalb des Wegs sind nicht beurteilt." : "The bulletin describes regions, not your slope. Slopes above the trail are not assessed." }
    func bulletinSnapshot(_ at: String) -> String { de ? "Stand gespeichert \(at); online lädt die App das aktuelle Bulletin." : "Snapshot saved \(at); the app loads the current bulletin when online." }
    func bulletinShort(_ region: String, _ lvl: String, _ until: String, _ expired: Bool) -> String {
        de ? "Lawinenbulletin \(region): \(lvl), gültig bis \(until)\(expired ? " – abgelaufen" : "")."
           : "Avalanche bulletin \(region): \(lvl), valid until \(until)\(expired ? " — expired" : "")."
    }

    // tomorrow
    var tomorrowTitle: String { de ? "Nächste Etappe" : "Next stage" }
    func noNextStage(_ end: String) -> String { de ? "Es gibt keine weitere Etappe: \(end) ist das Ende der Tour." : "There is no further stage: \(end) is the end of the tour." }
    func tomorrowLine(_ date: String, _ from: String, _ to: String, _ km: String, _ up: Int, _ down: Int, _ t: String, _ official: String?) -> String {
        let o = official.map { de ? " (offiziell \($0))" : " (official: \($0))" } ?? ""
        let d = date.split(separator: "-").reversed().joined(separator: ".")
        return de ? "Morgen (\(d)): \(from) → \(to): \(km) km, \(up) m hinauf, \(down) m hinunter, etwa \(t) im geplanten Tempo\(o)."
                  : "Tomorrow (\(d)): \(from) → \(to): \(km) km, up \(up) m, down \(down) m, about \(t) walking at the planned pace\(o)."
    }
    func tomorrowTop(_ top: String, _ km: String, _ start: String, _ at: String) -> String { de ? "Höchster Punkt: \(top) bei km \(km). Mit dem geplanten Start um \(start) etwa um \(at) dort." : "Highest point: \(top) at km \(km). With the planned start at \(start) you'd be there around \(at)." }
    func tomorrowSun(_ rise: String, _ set: String, _ latest: String, _ verdict: String) -> String { de ? "Sonnenaufgang \(rise), Sonnenuntergang \(set). Um 60 min vor Sonnenuntergang anzukommen, spätestens um \(latest) los; \(verdict)" : "Sunrise \(rise), sunset \(set). To arrive 60 min before sunset, leave by \(latest); \(verdict)" }
    func plannedLeaves(_ start: String, _ spare: String) -> String { de ? "der geplante Start um \(start) lässt \(spare) Reserve." : "the planned start at \(start) leaves \(spare) to spare." }
    func plannedTooLate(_ start: String) -> String { de ? "der geplante Start um \(start) ist später." : "the planned start at \(start) is later than that." }
    func evenAtSunrise(_ at: String) -> String { de ? "selbst bei Sonnenaufgang los wärt ihr erst um \(at) da." : "even leaving at sunrise you'd arrive at \(at)." }
    func tomorrowStored(_ steep: Int, _ av: Int) -> String { de ? "Gespeichert auf der Etappe: \(steep) Stücke steiler als 30°, \(av) mit dem Lawinenbulletin über 2400 m. Fragt nach „gefährlichen Stellen“ für die Liste." : "Stored on that stage: \(steep) stretches steeper than 30°, \(av) with the avalanche bulletin above 2400 m. Ask \"dangerous spots\" for the list." }
    func tomorrowWays(_ n: Int) -> String { de ? "Abstiege von dieser Etappe gespeichert: \(n) (geschätzt, nicht begangen)." : "Ways down saved for that stage: \(n) (estimated, not walked)." }
    func lastStageNext(_ end: String) -> String { de ? "Danach ist \(end) das Ende der Tour." : "After that, \(end) is the end of the tour." }
    var dinNoBreaks: String { de ? "Gehzeit nach DIN 33466 ohne Pausen; Tourenberichte brauchen auf diesem Trek länger." : "Walking time DIN 33466 without breaks; trip reports add time on this trek." }
    var noWeatherTomorrow: String { de ? "Das Wetter für morgen ist nicht auf dem Handy." : "Weather for tomorrow is not on the phone." }

    // climbing to the pass, orientation
    func untilPass(_ n: String, _ ele: Int?, _ km: String, _ m: Int, _ up: Bool, _ d: String, _ t: String, _ after: Int, _ end: String) -> String {
        let e = ele.map { "\($0) m, " } ?? ""
        return de ? "Bis \(n) (\(e)km \(km)): \(m) m \(up ? "hinauf" : "hinunter") auf \(d), etwa \(t); danach noch \(after) m hinauf bis \(end)."
                  : "Until \(n) (\(e)km \(km)): \(up ? "up" : "down") \(m) m in \(d), about \(t); after that up \(after) m to \(end)."
    }
    func steepest(_ pct: Int, _ km: String) -> String { de ? "Steilste 100 m vor euch: \(pct) % bei km \(km)." : "Steepest 100 m still ahead: \(pct) % at km \(km)." }
    func trailGoes(_ dir: String) -> String { de ? "Der Weg führt weiter Richtung \(dir) (nächste 200 m)." : "The trail continues to the \(dir) (next 200 m)." }
    func nextSign(_ n: String, _ d: String) -> String { de ? "Nächster Wegweiser: „\(n)“ in \(d)." : "Next signpost: \"\(n)\" in \(d)." }
    func lastPassed(_ n: String, _ d: String) -> String { de ? "Zuletzt passiert: \(n), \(d) zurück." : "Last place passed: \(n), \(d) back." }
    func offTheRoute(_ m: Int, _ dir: String, _ km: String, _ back: String) -> String { de ? "Ihr seid \(m) m \(dir) der gespeicherten Route; der nächste Routenpunkt (km \(km)) liegt Richtung \(back)." : "You are \(m) m \(dir) of the saved route; the nearest route point, km \(km), is to the \(back)." }
    var fogLine: String { de ? "Im Nebel: anhalten, Gruppe zusammenhalten, zum letzten sicheren Punkt zurück (DAV)." : "In fog: stop, keep the group together, go back to the last point you are sure of (DAV)." }

    // emergency extras
    var call112Routing: String { de ? "112 vom Handy geht hier an die Kantonspolizei Graubünden, Chur." : "112 from a mobile here goes to Kantonspolizei Graubünden, Chur." }
    func nearestAed(_ d: String, _ dir: String) -> String { de ? "Nächster Defibrillator: \(d) Richtung \(dir)." : "Nearest defibrillator: \(d) to the \(dir)." }
    func nearestHospital(_ n: String, _ d: String) -> String { de ? "Spital mit Notfallstation: \(n), \(d) Luftlinie." : "Hospital with emergency department: \(n), \(d) as the crow flies." }
    var regaLine: String { de ? "1414 Rega funktioniert auch, wenn das Handy „Nur Notrufe“ zeigt." : "1414 Rega also works when the phone shows \"emergency calls only\"." }
    func winterRoom(_ n: String, _ note: String) -> String { "\(n): \(note)" }
}
