import CoreLocation
import WanderCore

/**
 What the map shows for one answer: the part of the route that matters, pins,
 ways off the route and hazards, plus one short headline for the card.
 Built from the command and the stored tour, never from the answer text.
 */
struct MapScene {
    struct Line { var coords: [CLLocationCoordinate2D]; var kind: Kind; var label: String? }
    enum Kind: String { case remaining, back, way, estimated, caution, danger }
    struct Pin { var coord: CLLocationCoordinate2D; var name: String; var kind: String }
    struct Daylight { var nowMin: Double; var arriveMin: Double; var sunsetMin: Double }

    var here: CLLocationCoordinate2D
    var hereKm: Double
    var lines: [Line] = []
    var pins: [Pin] = []
    /** the camera fits these; empty: the whole route */
    var fit: [CLLocationCoordinate2D] = []
    var profile = false
    var daylight: Daylight?
    var headline: String

    static func coord(_ p: TourPoint) -> CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: p.lat, longitude: p.lon) }

    static func build(_ r: Reply, tour t: StoredTour, situation s: Situation) -> MapScene {
        let pts = t.route.points
        let w = whereOnTour(t, s)
        let last = pts[pts.count - 1]
        let nowMin = localTime(s.now, t.timezone).min
        let leftMin = max(0, last.t - w.point.t)
        let arrive = (!w.measured && nowMin < t.startMin ? t.startMin : nowMin) + leftMin
        var scene = MapScene(here: coord(w.point), hereKm: w.point.km, headline: r.answer.lines.first ?? r.answer.title)
        let ahead = Array(pts[w.index...]).map(coord), behind = Array(pts[...w.index]).map(coord)
        func km(_ x: Double) -> String { x < 1 ? "\(max(10, Int((x * 100).rounded()) * 10)) m" : String(format: "%.1f km", x) }
        func clock(_ m: Double) -> String { let r = ((Int(m.rounded()) % 1440) + 1440) % 1440; return String(format: "%02d:%02d", r / 60, r % 60) }
        func hazards(from: Double, to: Double) {
            for h in t.hazards where h.toKm >= from && h.fromKm <= to {
                let part = pts.filter { $0.km >= h.fromKm - 0.01 && $0.km <= h.toKm + 0.01 }.map(coord)
                if part.count > 1 { scene.lines.append(Line(coords: part, kind: h.severity == "danger" ? .danger : .caution, label: h.title)) }
            }
        }

        switch r.command.befehl {
        case "rest" where r.command["was"] == "morgen":
            scene.fit = pts.map(coord)
            if let n = t.nextStage { scene.headline = "Tomorrow: \(km(n.distanceKm)) · \(dur(n.minutes)) to \(n.endName)" } else { scene.headline = "Last stage" }
        case "rest", "ankunft", "verspaetung", "pause":
            scene.lines.append(Line(coords: ahead, kind: .remaining, label: nil))
            scene.fit = ahead
            scene.profile = true
            if r.command.befehl == "rest" {
                let up = zip(pts[w.index...], pts[(w.index + 1)...]).reduce(0.0) { $0 + max(0, $1.1.ele - $1.0.ele) }
                switch r.command["was"] {
                case "zeit": scene.headline = "\(dur(leftMin)) to \(t.endName)"
                case "aufstieg": scene.headline = "\(Int(up.rounded())) m of climbing left"
                case "abstieg":
                    let down = zip(pts[w.index...], pts[(w.index + 1)...]).reduce(0.0) { $0 + max(0, $1.0.ele - $1.1.ele) }
                    scene.headline = "\(Int(down.rounded())) m of descent left"
                default: scene.headline = "\(km(last.km - w.point.km)) · \(dur(leftMin)) left"
                }
            } else if r.command.befehl == "ankunft", r.command["ziel"] == "ende" {
                scene.headline = "\(t.endName) at about \(clock(arrive))"
            }
            if let set = t.sun?.sunsetMin, r.command.befehl != "rest" { scene.daylight = Daylight(nowMin: nowMin, arriveMin: arrive, sunsetMin: set) }
        case "tageslicht":
            if let set = t.sun?.sunsetMin {
                scene.daylight = Daylight(nowMin: nowMin, arriveMin: arrive, sunsetMin: set)
                scene.headline = r.command["frage"] == "ankunft"
                    ? (arrive <= set ? "Yes: \(clock(arrive)), \(dur(set - arrive)) before sunset" : "No: \(dur(arrive - set)) after sunset")
                    : set > nowMin ? "Sunset \(clock(set)) · in \(dur(set - nowMin))" : "Sunset was at \(clock(set))"
            }
            scene.lines.append(Line(coords: ahead, kind: .remaining, label: nil))
            scene.fit = ahead
        case "finde":
            let kinds: [String: [String]] = ["wasser": ["water"], "huette": ["hut"], "einkehr": ["food", "hut"], "unterstand": ["shelter"], "haltestelle": ["stop"], "wc": ["wc"]]
            let want = kinds[r.command["was"] ?? ""] ?? ["water"]
            let dir = r.command["richtung"] ?? "egal"
            let hits = (t.pois ?? []).filter { want.contains($0.kind) }
                .filter { dir == "voraus" ? $0.km >= w.point.km : dir == "zurueck" ? $0.km <= w.point.km : true }
                .sorted { abs($0.km - w.point.km) + $0.offRouteM / 1000 < abs($1.km - w.point.km) + $1.offRouteM / 1000 }
                .prefix(5)
            scene.pins = hits.map { Pin(coord: CLLocationCoordinate2D(latitude: $0.lat, longitude: $0.lon), name: $0.name, kind: $0.kind) }
            if let n = hits.first {
                scene.fit = [scene.here, CLLocationCoordinate2D(latitude: n.lat, longitude: n.lon)]
                let along = pts.filter { min(n.km, w.point.km) - 0.01 <= $0.km && $0.km <= max(n.km, w.point.km) + 0.01 }.map(coord)
                if along.count > 1 { scene.lines.append(Line(coords: along, kind: n.km >= w.point.km ? .remaining : .back, label: nil)) }
                scene.headline = "\(n.name) · \(km(abs(n.km - w.point.km))) \(n.km >= w.point.km ? "ahead" : "back")"
            } else {
                scene.fit = ahead
            }
        case "abstieg", "umkehr":
            scene.lines.append(Line(coords: behind.reversed(), kind: .back, label: "Back to \(t.startName)"))
            scene.fit = behind
            if r.command.befehl == "abstieg" {
                scene.lines.append(Line(coords: ahead, kind: .remaining, label: "On to \(t.endName)"))
                scene.fit = pts.map(coord)
                for way in t.waysDown ?? [] {
                    if let line = way.line, line.count > 1 {
                        let leg = pts.filter { min(way.km, w.point.km) - 0.01 <= $0.km && $0.km <= max(way.km, w.point.km) + 0.01 }.map(coord)
                        if leg.count > 1 { scene.lines.append(Line(coords: leg, kind: .way, label: nil)) }
                        let c = line.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
                        scene.lines.append(Line(coords: c, kind: .estimated, label: "\(way.name) · estimated, not walked"))
                        scene.fit += c
                    }
                }
                // the answer's first line is the quickest way
                if let first = r.answer.lines.first { scene.headline = first.replacingOccurrences(of: #"^1\. "#, with: "", options: .regularExpression).components(separatedBy: ",").prefix(3).joined(separator: ",") }
            } else {
                scene.headline = "Back to \(t.startName): \(km(w.point.km)) · \(dur(w.point.tBack))"
            }
        case "wetter", "stellen", "unklar":
            hazards(from: w.point.km, to: .infinity)
            scene.lines.insert(Line(coords: ahead, kind: .remaining, label: nil), at: 0)
            scene.fit = ahead
            if r.command.befehl == "stellen" || r.command["grund"] == "beurteilung" {
                let n = t.hazards.filter { $0.toKm >= w.point.km }.count
                scene.headline = r.command["grund"] == "beurteilung"
                    ? "Your call on site · \(n) saved spot\(n == 1 ? "" : "s") ahead"
                    : n == 0 ? "No saved spots ahead" : "\(n) saved spot\(n == 1 ? "" : "s") ahead"
            }
        case "position" where r.command["was"] == "empfang":
            // stretches without coverage drawn as caution, the next one framed with you
            let gaps = coverageGaps(t)
            for g in gaps {
                let part = pts.filter { $0.km >= g.from - 0.01 && $0.km <= g.to + 0.01 }.map(coord)
                if part.count > 1 { scene.lines.append(Line(coords: part, kind: .caution, label: "No coverage")) }
            }
            scene.lines.insert(Line(coords: ahead, kind: .remaining, label: nil), at: 0)
            if let next = gaps.first(where: { $0.to > w.point.km }) {
                scene.fit = [scene.here] + pts.filter { $0.km >= next.from && $0.km <= next.to }.map(coord)
            } else { scene.fit = ahead }
        case "position" where r.command["was"] == "gipfel":
            // pins for the named peaks, the camera takes them in with you
            let list = namedPeaks(t, lat: w.point.lat, lon: w.point.lon, ele: w.point.ele).prefix(3)
            scene.pins = list.map { Pin(coord: CLLocationCoordinate2D(latitude: $0.sight.lat, longitude: $0.sight.lon), name: "\($0.sight.name) \(Int($0.sight.ele ?? 0)) m", kind: "peak") }
            scene.fit = [scene.here] + scene.pins.map(\.coord)
            if let top = list.first { scene.headline = "\(top.sight.name) · \(km(top.m / 1000)) \(["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Int((top.deg / 45).rounded()) % 8])" }
        case "wetter" where r.command["wann"] == "lawinen":
            // the route above the bulletin's elevation, ahead of you
            scene.lines.append(Line(coords: ahead, kind: .remaining, label: nil))
            if let low = t.avalanche?.problems.compactMap(\.lowerBound).min() {
                for st in stretchesAbove(t, from: w.point.km, ele: low) {
                    let part = pts.filter { $0.km >= st.from && $0.km <= st.to }.map(coord)
                    if part.count > 1 { scene.lines.append(Line(coords: part, kind: .danger, label: "Above \(Int(low)) m")) }
                }
            }
            scene.fit = ahead
            if let a = t.avalanche, let until = ISO8601DateFormatter().date(from: a.validUntil) {
                scene.headline = until < s.now ? "Bulletin expired · current one not on the phone" : "Avalanche bulletin: level \(["low": 1, "moderate": 2, "considerable": 3, "high": 4, "very_high": 5][a.rating ?? ""].map(String.init) ?? "?")"
            }
        case "position":
            scene.profile = true
            scene.fit = [scene.here]
            scene.headline = "km \(String(format: "%.1f", w.point.km)) of \(String(format: "%.1f", last.km)) · \(Int(w.point.ele.rounded())) m"
        case "notfall":
            scene.headline = "Call 112 now"
            scene.fit = [scene.here]
        default:
            break
        }
        return scene
    }

    /** The tour as it opens: whole route, you-are-here at the planned spot. */
    static func overview(tour t: StoredTour, situation s: Situation) -> MapScene {
        let w = whereOnTour(t, s)
        let ahead = Array(t.route.points[w.index...]).map(coord)
        return MapScene(here: coord(w.point), hereKm: w.point.km, lines: [Line(coords: ahead, kind: .remaining, label: nil)], profile: true, headline: "")
    }
}
