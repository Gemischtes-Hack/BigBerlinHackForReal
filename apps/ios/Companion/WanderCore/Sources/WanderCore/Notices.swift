import Foundation

/**
 Heads-ups from the saved tour, without the model: a hazard stretch now or soon at the
 planned pace, no mobile coverage ahead, the last train at the end, a thin daylight
 reserve. Most urgent first. They say what is saved, never that something is safe.
 */
public struct Notice: Sendable, Equatable {
    public var text: String
    public var danger: Bool
    public var fromKm: Double
    public var toKm: Double
    /** 0 most urgent */
    public var rank: Int
}

public func notices(_ t: StoredTour, _ s: Situation) -> [Notice] {
    let pts = t.route.points
    let w = whereOnTour(t, s)
    let here = w.point
    let end = pts[pts.count - 1]
    let now = localTime(s.now, t.timezone).min
    let arrive = (!w.measured && now < t.startMin ? t.startMin : now) + max(0, end.t - here.t)
    func km(_ x: Double) -> String { String(format: "%.1f", x) }
    func minutesTo(_ k: Double) -> Double {
        let j = pts.firstIndex { $0.km >= k } ?? pts.count - 1
        return max(0, pts[j].t - here.t)
    }
    var out: [Notice] = []

    // hazard stretches; pieces of the same kind close together count as one
    var merged: [Hazard] = []
    for h in t.hazards.sorted(by: { $0.fromKm < $1.fromKm }) where h.toKm >= here.km {
        if let l = merged.last, l.title == h.title, h.fromKm - l.toKm < 0.3 { merged[merged.count - 1].toKm = max(l.toKm, h.toKm) } else { merged.append(h) }
    }
    for h in merged {
        let danger = h.severity == "danger"
        let name = h.title.components(separatedBy: ",").first!.replacingOccurrences(of: #"\s*\(bulletin[^)]*\)"#, with: "", options: .regularExpression)
        let span = "km \(km(h.fromKm))–\(km(h.toKm))"
        if h.fromKm <= here.km {
            out.append(Notice(text: "Now on: \(name) (\(span))", danger: danger, fromKm: h.fromKm, toKm: h.toKm, rank: danger ? 1 : 4))
        } else {
            let m = minutesTo(h.fromKm)
            if m <= (danger ? 60 : 30) {
                out.append(Notice(text: "\(name) in ~\(dur(max(1, m))) (\(span))", danger: danger, fromKm: h.fromKm, toKm: h.toKm, rank: danger ? 1 : 4))
            }
        }
    }
    // no mobile coverage
    for g in t.noCoverage ?? [] where g.count == 2 && g[1] >= here.km {
        let m = minutesTo(g[0])
        if g[0] <= here.km {
            out.append(Notice(text: "No mobile coverage here (km \(km(g[0]))–\(km(g[1]))); 112 may still work", danger: false, fromKm: g[0], toKm: g[1], rank: 3))
        } else if m <= 60 {
            out.append(Notice(text: "No mobile coverage in ~\(dur(max(1, m))) (km \(km(g[0]))–\(km(g[1])))", danger: false, fromKm: g[0], toKm: g[1], rank: 3))
        }
    }
    // the last train at the end
    if let stop = (t.pois ?? []).filter({ $0.kind == "stop" && abs($0.km - end.km) < 0.3 && $0.offRouteM < 300 && $0.lastMin != nil }).min(by: { $0.offRouteM < $1.offRouteM }),
       let lastDep = stop.lastMin, lastDep - arrive < 60 {
        let at = String(format: "%02d:%02d", Int(lastDep) / 60, Int(lastDep) % 60)
        out.append(Notice(text: lastDep < arrive ? "At this pace you miss the last train at \(at)" : "Last train at \(at), less than an hour after you arrive",
                          danger: lastDep < arrive, fromKm: here.km, toKm: end.km, rank: lastDep < arrive ? 0 : 2))
    }
    // daylight
    if let set = t.sun?.sunsetMin, set - arrive < 60 {
        out.append(Notice(text: set < arrive ? "Arrival after sunset at this pace" : "Daylight reserve below 60 min",
                          danger: set < arrive, fromKm: here.km, toKm: end.km, rank: set < arrive ? 0 : 2))
    }
    return out.sorted { $0.rank < $1.rank }
}
