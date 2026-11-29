import Foundation

// Stored tour, same JSON as src/lib/offline/tour.ts (format "wander.tour", v1).

public struct TourPoint: Codable, Sendable {
    public var km, lat, lon, ele: Double
    /** minutes from the start, rests included */
    public var t: Double
    /** minutes back to the start on the same way */
    public var tBack: Double
}

public struct WeatherSample: Codable, Sendable {
    public var tempC, feelsC, precipMm: Double
    public var precipProb: Double?
    public var gustKmh: Double
    /** WMO weather code, nil if the source gives none */
    public var code: Int?
}

public struct WeatherRun: Codable, Sendable {
    public var model: String
    public var issuedAt: String?
    public var fetchedAt: String
    public var samples: [WeatherSample?]
}

public struct Hazard: Codable, Sendable {
    public var id, kind, title, severity: String
    public var fromKm, toKm: Double
    public var detail: String?
    public var source: String
}

public struct Gap: Codable, Sendable { public var title, detail: String }

public struct Poi: Codable, Sendable {
    public var kind, name: String
    public var lat, lon, km, offRouteM: Double
    public var note: String?
    public var source: String
    /** a stop: last departure on the tour day, minutes after local midnight */
    public var lastMin: Double?
}

/** [fromKm, toKm, label] as stored: a coverage class or an avalanche region along the route. */
public struct Span: Codable, Sendable {
    public var from, to: Double
    public var label: String
    public init(from: Double, to: Double, label: String) { self.from = from; self.to = to; self.label = label }
    public init(from d: Decoder) throws {
        var c = try d.unkeyedContainer()
        from = try c.decode(Double.self); to = try c.decode(Double.self); label = try c.decode(String.self)
    }
    public func encode(to e: Encoder) throws { var c = e.unkeyedContainer(); try c.encode(from); try c.encode(to); try c.encode(label) }
}

/** A peak or lake around the route, for "which peak is that". */
public struct Sight: Codable, Sendable {
    public var name, kind: String
    public var lat, lon: Double
    public var ele: Double?
}

public struct Glacier: Codable, Sendable {
    public var name: String
    public var km, offRouteM: Double
}

/** A signpost, defibrillator ("aed") or hospital near the route. */
public struct Mark: Codable, Sendable {
    public var kind, name: String
    public var km, offRouteM, lat, lon: Double
}

/** The SLF avalanche bulletin as saved with the tour. */
public struct Avalanche: Codable, Sendable {
    public var validFrom, validUntil: String
    public var retrievedAt: String?
    public var source: String
    /** low, moderate, considerable, high, very_high */
    public var rating: String?
    /** minus, neutral, plus */
    public var subdivision: String?
    public var problems: [Problem]
    public var regions: [Span]
    public struct Problem: Codable, Sendable {
        public var type: String
        public var lowerBound: Double?
        public var aspects: [String]
        public var comment: String
    }
}

/** A pass or lake on the way, named in the answers ("next: Scalettapass"). */
public struct Landmark: Codable, Sendable {
    public var name, kind: String
    public var km: Double
    public var ele: Double?
}

public struct WayDown: Codable, Sendable {
    public var name: String
    public var km, lengthKm, upM, downM, minutes: Double
    public var note: String?
    public var source: String
    /** [lon, lat] pairs from the route to the end of the way, for the map */
    public var line: [[Double]]?
    /** last departure (train or bus) at the end of the way on the tour day, minutes after local midnight */
    public var lastMin: Double?
    /** true: a train or bus leaves there during the day; false: none or night only; nil: not known */
    public var daytime: Bool?
}

public struct PhoneNumber: Codable, Sendable { public var number, label: String }

public struct StoredTour: Codable, Sendable {
    public struct Route: Codable, Sendable { public var points: [TourPoint]; public var distanceKm, upM, downM: Double; public var source: String? }
    public struct TimeModel: Codable, Sendable { public var method: String; public var restMinPerHour, paceFactor: Double }
    public struct Sun: Codable, Sendable { public var sunriseMin, sunsetMin: Double; public var source: String }
    public struct Weather: Codable, Sendable { public var runs: [WeatherRun] }

    public var format: String
    public var version: Int
    public var id, title, startName, endName: String
    /** YYYY-MM-DD, nil if undated */
    public var date: String?
    public var timezone: String
    /** planned start, minutes after local midnight */
    public var startMin: Double
    public var savedAt: String
    public var route: Route
    public var timeModel: TimeModel
    public var sun: Sun?
    public var weather: Weather?
    public var hazards: [Hazard]
    public var gaps: [Gap]
    public var pois: [Poi]?
    public var waysDown: [WayDown]?
    public var landmarks: [Landmark]?
    /** 4G coverage along the route: label all3, lt3 or none */
    public var coverage: [Span]?
    public var sights: [Sight]?
    public var glaciers: [Glacier]?
    public var marks: [Mark]?
    public var avalanche: Avalanche?
    /** set on a stage: the next one, for "tomorrow" */
    public var nextStage: NextStage?
    /** [fromKm, toKm] stretches without mobile coverage on the coverage map */
    public var noCoverage: [[Double]]?
    /** emergency numbers for the tour's country, first one first; nil: the general list */
    public var emergencyNumbers: [PhoneNumber]?
    /** a tour over several days, one entry per day; nil for a day tour */
    public var stages: [Stage]?

    public struct Stage: Codable, Sendable {
        public var id, name, startName, endName: String
        public var fromKm, toKm: Double
        public var date: String?
        /** departure, minutes after local midnight */
        public var startMin: Double
        /** departure in minutes from the tour start (the nights in between included) */
        public var startT: Double?
        public var sun: Sun?
        public var officialTime: String?
    }

    /** The stage after the current one, in short. */
    public struct NextStage: Codable, Sendable {
        public var name, startName, endName: String
        public var date: String?
        public var startMin, distanceKm, upM, downM, minutes: Double
        public var officialTime: String?
        public var highestEle, highestKm, highestT: Double
        public var highestName: String?
        public var sun: Sun?
        public var steep30, steep35, avalancheStretches, waysDown: Int
        public var last: Bool
    }

    /**
     One stage as a tour of its own: km and minutes count from the stage start, places,
     hazards and ways down of that stretch only. Answers then refer to today's stage.
     */
    public func stage(_ i: Int) -> StoredTour {
        guard let st = stages?[safe: i] else { return self }
        let pts = route.points
        let a = pts.lastIndex { $0.km <= st.fromKm + 0.001 } ?? 0
        let b = pts.firstIndex { $0.km >= st.toKm - 0.001 } ?? pts.count - 1
        let first = pts[a]
        var t = self
        t.title = "\(title) · \(st.name)"
        t.startName = st.startName
        t.endName = st.endName
        t.date = st.date
        t.startMin = st.startMin
        if let sun = st.sun { t.sun = sun }
        // the first point carries the arrival of the day before; the stage starts at its departure
        let t0 = st.startT ?? first.t
        let part = pts[a...b].map { p -> TourPoint in
            var q = p
            q.km = p.km - first.km; q.t = max(0, p.t - t0); q.tBack = p.tBack - first.tBack
            return q
        }
        t.route = Route(points: Array(part), distanceKm: pts[b].km - first.km,
                        upM: zip(part, part.dropFirst()).reduce(0) { $0 + max(0, $1.1.ele - $1.0.ele) },
                        downM: zip(part, part.dropFirst()).reduce(0) { $0 + max(0, $1.0.ele - $1.1.ele) }, source: route.source)
        if var w = weather {
            w.runs = w.runs.map { var r = $0; r.samples = Array(r.samples[a...b]); return r }
            t.weather = w
        }
        let lo = first.km, hi = pts[b].km
        t.hazards = hazards.filter { $0.toKm > lo + 0.05 && $0.fromKm < hi - 0.05 }.map { var h = $0; h.fromKm = max(0, h.fromKm - lo); h.toKm = min(hi, h.toKm) - lo; return h }
        t.pois = pois?.filter { $0.km >= lo - 0.05 && $0.km <= hi + 0.05 }.map { var p = $0; p.km = min(max(0, p.km - lo), hi - lo); return p }
        t.waysDown = waysDown?.filter { $0.km >= lo - 0.05 && $0.km <= hi + 0.05 }.map { var w = $0; w.km = min(max(0, w.km - lo), hi - lo); return w }
        func shift(_ x: [Span]?) -> [Span]? { x?.filter { $0.to > lo && $0.from < hi }.map { Span(from: max(0, $0.from - lo), to: min(hi, $0.to) - lo, label: $0.label) } }
        t.coverage = shift(coverage)
        t.avalanche?.regions = shift(avalanche?.regions) ?? []
        t.marks = marks?.filter { $0.km >= lo - 0.05 && $0.km <= hi + 0.05 }.map { var m = $0; m.km = min(max(0, m.km - lo), hi - lo); return m }
        t.glaciers = glaciers?.filter { $0.km >= lo && $0.km <= hi }.map { var g = $0; g.km -= lo; return g }
        if let all = stages, i + 1 < all.count {
            var next = self
            next.stages = all
            let n = next.stage(i + 1)
            let pts = n.route.points
            let top = pts.max { $0.ele < $1.ele }!
            let mark = (n.landmarks ?? []).first { abs($0.km - top.km) < 0.4 }
            t.nextStage = NextStage(name: all[i + 1].name, startName: n.startName, endName: n.endName, date: n.date, startMin: n.startMin,
                                    distanceKm: n.route.distanceKm, upM: n.route.upM, downM: n.route.downM, minutes: pts.last!.t,
                                    officialTime: all[i + 1].officialTime, highestEle: top.ele, highestKm: top.km, highestT: top.t, highestName: mark?.name,
                                    sun: n.sun, steep30: n.hazards.filter { $0.title.contains("30°") }.count, steep35: n.hazards.filter { $0.title.contains("35°") }.count,
                                    avalancheStretches: n.hazards.filter { $0.kind == "recent_snow" }.count, waysDown: n.waysDown?.count ?? 0, last: i + 2 == all.count)
        }
        // notes that name another stage belong to that day
        let others = (stages ?? []).filter { $0.id != st.id }.map(\.name)
        t.gaps = gaps.filter { g in !others.contains { g.title.contains("(\($0))") } }
        t.landmarks = landmarks?.filter { $0.km > lo + 0.05 && $0.km < hi - 0.05 }.map { var l = $0; l.km -= lo; return l }
        t.noCoverage = noCoverage?.filter { $0[1] > lo && $0[0] < hi }.map { [max(0, $0[0] - lo), min(hi, $0[1]) - lo] }
        t.stages = nil
        return t
    }

    /** A tour bundled with WanderCore, as saved (not moved to today). */
    public static func bundled(_ name: String) -> StoredTour? {
        guard let url = Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Resources"),
              let data = try? Data(contentsOf: url) else { return nil }
        return try? parse(data)
    }

    public static func parse(_ data: Data) throws -> StoredTour {
        let t = try JSONDecoder().decode(StoredTour.self, from: data)
        guard t.format == "wander.tour" else { throw TourError.bad("unbekanntes Format") }
        guard t.version <= 1 else { throw TourError.bad("Version \(t.version) ist neuer als diese App") }
        guard t.route.points.count >= 2 else { throw TourError.bad("Route braucht mindestens 2 Punkte") }
        for r in t.weather?.runs ?? [] where r.samples.count != t.route.points.count {
            throw TourError.bad("Wetterlauf \(r.model): Länge passt nicht zur Route")
        }
        return t
    }

    /** The bundled example tour, moved to today with a start 90 minutes ago, like demoTour() on the web. */
    public static func example(now: Date = Date()) -> StoredTour { bundled("example-tour", now: now, keepSavedAt: false) }

    /**
     Zermatt → Schwarzsee from packages/contracts (scripts/contracts-tour.py), on its planned
     day (Sat 10 Oct 2026, 08:00), or moved to today with `now`. Keeps the time it was saved,
     so answers show how old the data is.
     */
    public static func zermatt(now: Date? = nil) -> StoredTour { bundled("zermatt-tour", now: now, keepSavedAt: true) }

    /** A clock on the Zermatt tour day: planned start plus `minutes`. */
    public static func zermattClock(minutes: Double) -> Date {
        ISO8601DateFormatter().date(from: "2026-10-10T06:00:00Z")!.addingTimeInterval(minutes * 60)
    }

    private static func bundled(_ name: String, now: Date?, keepSavedAt: Bool) -> StoredTour {
        let url = Bundle.module.url(forResource: name, withExtension: "json", subdirectory: "Resources")!
        var t = try! parse(Data(contentsOf: url))
        guard let now else { return t }
        let local = localTime(now, t.timezone)
        let shift = t.date.map { daysBetween($0, local.date) } ?? 0
        t.date = local.date
        t.startMin = max(0, ((local.min - 90) / 15).rounded(.down) * 15)
        if let sun = t.sun, shift != 0, let p = t.route.points.first, let s = sunTimes(lat: p.lat, lon: p.lon, date: local.date, timezone: t.timezone) {
            t.sun = .init(sunriseMin: s.rise, sunsetMin: s.set, source: sun.source)
        }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if !keepSavedAt { t.savedAt = f.string(from: now) }
        return t
    }
}

public enum TourError: Error, LocalizedError {
    case bad(String)
    public var errorDescription: String? { if case .bad(let s) = self { return s }; return nil }
}

private func daysBetween(_ a: String, _ b: String) -> Int {
    let f = DateFormatter()
    f.dateFormat = "yyyy-MM-dd"
    f.timeZone = TimeZone(identifier: "UTC")
    guard let x = f.date(from: a), let y = f.date(from: b) else { return 0 }
    return Int((y.timeIntervalSince(x) / 86400).rounded())
}

/** Local date (YYYY-MM-DD) and minutes after midnight in the tour's time zone. */
public func localTime(_ d: Date, _ timezone: String) -> (date: String, min: Double) {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: timezone) ?? .current
    let c = cal.dateComponents([.year, .month, .day, .hour, .minute], from: d)
    return (String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!), Double(c.hour! * 60 + c.minute!))
}

/** Sunrise/sunset from the sunrise equation, free horizon, a few minutes off. */
public func sunTimes(lat: Double, lon: Double, date: String, timezone: String) -> (rise: Double, set: Double)? {
    let f = ISO8601DateFormatter()
    guard let noon = f.date(from: "\(date)T12:00:00Z") else { return nil }
    let rad = Double.pi / 180
    let jd = noon.timeIntervalSince1970 / 86400 + 2440587.5
    let n = (jd - 2451545.0 + 0.0008).rounded()
    let meanNoon = n - lon / 360
    let M = (357.5291 + 0.98560028 * meanNoon).truncatingRemainder(dividingBy: 360)
    let C = 1.9148 * sin(M * rad) + 0.02 * sin(2 * M * rad) + 0.0003 * sin(3 * M * rad)
    let lambda = (M + C + 180 + 102.9372).truncatingRemainder(dividingBy: 360)
    let transit = 2451545.0 + meanNoon + 0.0053 * sin(M * rad) - 0.0069 * sin(2 * lambda * rad)
    let decl = asin(sin(lambda * rad) * sin(23.4397 * rad))
    let cosH = (sin(-0.833 * rad) - sin(lat * rad) * sin(decl)) / (cos(lat * rad) * cos(decl))
    if cosH < -1 || cosH > 1 { return nil }
    let H = acos(cosH) / rad
    let tz = TimeZone(identifier: timezone) ?? .current
    func toLocal(_ j: Double) -> Double {
        let d = Date(timeIntervalSince1970: (j - 2440587.5) * 86400)
        let utcMin = ((d.timeIntervalSince1970 / 60).truncatingRemainder(dividingBy: 1440) + 1440).truncatingRemainder(dividingBy: 1440)
        return (utcMin + Double(tz.secondsFromGMT(for: d)) / 60).rounded()
    }
    return (toLocal(transit - H / 360), toLocal(transit + H / 360))
}

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
