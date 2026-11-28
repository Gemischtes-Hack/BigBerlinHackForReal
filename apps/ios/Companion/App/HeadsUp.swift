import CoreLocation
import WanderCore

/**
 A heads-up from the saved tour, without the model: a hazard stretch coming up
 at the planned pace, or a thin daylight reserve. Says what is saved, never
 that something is safe.
 */
struct HeadsUp: Equatable {
    var text: String
    var danger: Bool
    var lines: [MapScene.Line]

    static func == (a: HeadsUp, b: HeadsUp) -> Bool { a.text == b.text }

    static func next(tour t: StoredTour, situation s: Situation) -> HeadsUp? {
        let pts = t.route.points
        let w = whereOnTour(t, s)
        func km(_ x: Double) -> String { String(format: "%.1f", x) }
        func part(_ from: Double, _ to: Double) -> [CLLocationCoordinate2D] {
            pts.filter { $0.km >= from - 0.01 && $0.km <= to + 0.01 }.map(MapScene.coord)
        }
        // a stretch we are on, or reach within the next 90 minutes
        if let h = t.hazards.filter({ $0.toKm >= w.point.km }).min(by: { $0.fromKm < $1.fromKm }) {
            // the banner gets the short name: "Wind slab", not the whole bulletin line
            let name = h.title.components(separatedBy: ",").first!.replacingOccurrences(of: #"\s*\(bulletin[^)]*\)"#, with: "", options: .regularExpression)
            let line = [MapScene.Line(coords: part(h.fromKm, h.toKm), kind: h.severity == "danger" ? .danger : .caution, label: h.title)]
            if h.fromKm <= w.point.km {
                return HeadsUp(text: "Now on: \(name) (km \(km(h.fromKm))–\(km(h.toKm)))", danger: h.severity == "danger", lines: line)
            }
            let j = pts.firstIndex { $0.km >= h.fromKm } ?? pts.count - 1
            let minutes = pts[j].t - w.point.t
            if minutes <= 90 {
                return HeadsUp(text: "\(name) in ~\(dur(max(1, minutes))) (km \(km(h.fromKm))–\(km(h.toKm)))", danger: h.severity == "danger", lines: line)
            }
        }
        if let set = t.sun?.sunsetMin {
            let now = localTime(s.now, t.timezone).min
            let arrive = now + max(0, pts[pts.count - 1].t - w.point.t)
            if set - arrive < 60 {
                return HeadsUp(text: set - arrive < 0 ? "Arrival after sunset at this pace" : "Daylight reserve below 60 min",
                               danger: set - arrive < 0, lines: [MapScene.Line(coords: Array(pts[w.index...]).map(MapScene.coord), kind: .remaining, label: nil)])
            }
        }
        return nil
    }
}
