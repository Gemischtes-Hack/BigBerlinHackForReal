import Foundation

// Answers from the stored tour (port of src/lib/companion/answer.ts).
// No network, no model. Never judges a danger.

public struct Position: Sendable {
    public var lat, lon: Double
    public var accuracyM: Double?
    public var at: Date?
    public init(lat: Double, lon: Double, accuracyM: Double? = nil, at: Date? = nil) {
        self.lat = lat; self.lon = lon; self.accuracyM = accuracyM; self.at = at
    }
}

public struct Situation: Sendable {
    public var now: Date
    public var position: Position?
    /** set by hand; wins over GPS */
    public var manualKm: Double?
    public var lang: Lang
    public init(now: Date = Date(), position: Position? = nil, manualKm: Double? = nil, lang: Lang = .de) {
        self.now = now; self.position = position; self.manualKm = manualKm; self.lang = lang
    }
}

public struct EmergencyInfo: Sendable {
    public var numbers: [(number: String, label: String)]
    /** measured position only, never the planned one */
    public var coords: String?
    public var coordsNote: String
}

public struct Answer: Sendable {
    public var title: String
    public var lines: [String]
    /** what is missing or unchecked; always shown */
    public var gaps: [String]
    public var emergency: EmergencyInfo?
    public var text: String { ([title] + lines).joined(separator: "\n") }
}

private let RESERVE_MIN = 60.0
private let OFF_ROUTE_M = 150.0
private let NOT_ON_TOUR_M = 1000.0
private let rad = Double.pi / 180

private func uniq(_ xs: [String]) -> [String] { var seen = Set<String>(); return xs.filter { seen.insert($0).inserted } }

public func distanceM(_ aLat: Double, _ aLon: Double, _ bLat: Double, _ bLon: Double) -> Double {
    let x = (bLon - aLon) * rad * cos((aLat + bLat) / 2 * rad)
    let y = (bLat - aLat) * rad
    return hypot(x, y) * 6371000
}

private func compass(_ fLat: Double, _ fLon: Double, _ tLat: Double, _ tLon: Double, _ m: Msg) -> String {
    let y = sin((tLon - fLon) * rad) * cos(tLat * rad)
    let x = cos(fLat * rad) * sin(tLat * rad) - sin(fLat * rad) * cos(tLat * rad) * cos((tLon - fLon) * rad)
    let deg = (atan2(y, x) / rad + 360).truncatingRemainder(dividingBy: 360)
    return m.compass[Int((deg / 45).rounded()) % 8]
}

// MARK: - emergency

/** Needs no model; the tour only adds its country's numbers (112 stays first). */
public func emergencyInfo(_ s: Situation, _ t: StoredTour? = nil) -> EmergencyInfo {
    let m = Msg(lang: s.lang)
    let own = (t?.emergencyNumbers ?? []).sorted { a, _ in a.number == "112" }.map { (number: $0.number, label: $0.label) }
    let numbers = own.contains { $0.number == "112" } ? own : m.numbers
    guard let p = s.position else { return EmergencyInfo(numbers: numbers, coords: nil, coordsNote: m.noGps) }
    var note = [m.latLon]
    if let a = p.accuracyM { note.append(m.accuracy(Int(a.rounded()))) }
    if let at = p.at {
        let age = (s.now.timeIntervalSince(at) / 60).rounded()
        note.append(age <= 1 ? m.justMeasured : m.measuredAgo(dur(age)))
    }
    return EmergencyInfo(numbers: numbers, coords: String(format: "%.5f, %.5f", p.lat, p.lon), coordsNote: note.joined(separator: ", "))
}

private func emergency(_ s: Situation, _ m: Msg, _ t: StoredTour? = nil) -> Answer {
    let e = emergencyInfo(s, t)
    // never before "Call 112 now": what the tour knows about this spot
    let extras = t.map { emergencyExtras($0, locate($0, s, m).p, m) } ?? []
    return Answer(title: m.emergencyTitle, lines: [m.call112, e.coords.map { m.yourPosition($0, e.coordsNote) } ?? e.coordsNote] + extras, gaps: [m.noSignal], emergency: e)
}

// MARK: - where and when

private struct Here { var i: Int; var p: TourPoint; var nowMin: Double; var measured: Bool; var gaps: [String] }
private struct Ctx { let t: StoredTour; let h: Here; let m: Msg; let s: Situation }

private func locate(_ t: StoredTour, _ s: Situation, _ m: Msg) -> Here {
    let pts = t.route.points
    let local = localTime(s.now, t.timezone)
    var gaps: [String] = []
    if let d = t.date, local.date != d { gaps.append(m.otherDay(d, local.date)) }
    let elapsed = local.min - t.startMin
    var planned = 0
    while planned < pts.count - 1 && pts[planned + 1].t <= elapsed { planned += 1 }
    if let km = s.manualKm {
        var k = 0
        while k < pts.count - 1 && abs(pts[k + 1].km - km) <= abs(pts[k].km - km) { k += 1 }
        gaps.append(m.manualKm(pts[k].km))
        return Here(i: k, p: pts[k], nowMin: local.min, measured: true, gaps: gaps)
    }
    guard let pos = s.position else {
        gaps.append(m.plannedSpot)
        return Here(i: planned, p: pts[planned], nowMin: local.min, measured: false, gaps: gaps)
    }
    var best = 0
    var score = Double.infinity
    for (k, q) in pts.enumerated() {
        // a loop passes a spot twice; the planned time breaks the tie
        let v = distanceM(pos.lat, pos.lon, q.lat, q.lon) + Double(abs(k - planned)) * 0.5
        if v < score { score = v; best = k }
    }
    let off = distanceM(pos.lat, pos.lon, pts[best].lat, pts[best].lon)
    if off > NOT_ON_TOUR_M {
        gaps.insert(m.notOnTour(m.dist(off / 1000)), at: 0)
        return Here(i: 0, p: pts[0], nowMin: local.min, measured: true, gaps: gaps)
    }
    if off > OFF_ROUTE_M { gaps.append(m.offRoute(m.dist(off / 1000))) }
    return Here(i: best, p: pts[best], nowMin: local.min, measured: true, gaps: gaps)
}

/** Where the hiker is on the tour now: index into the route points, the point, measured or by the plan. */
public func whereOnTour(_ t: StoredTour, _ s: Situation) -> (index: Int, point: TourPoint, measured: Bool) {
    let h = locate(t, s, Msg(lang: s.lang))
    return (h.i, h.p, h.measured)
}

private func sun(_ t: StoredTour, _ m: Msg) -> (rise: Double?, set: Double?, gap: String?) {
    if let s = t.sun { return (s.sunriseMin, s.sunsetMin, s.source == "computed" ? m.sunComputed : nil) }
    guard let d = t.date else { return (nil, nil, m.sunNoDate) }
    let p = t.route.points[0]
    if let r = sunTimes(lat: p.lat, lon: p.lon, date: d, timezone: t.timezone) { return (r.rise, r.set, m.sunOnDevice) }
    return (nil, nil, m.sunUnknown)
}

private func last(_ t: StoredTour) -> TourPoint { t.route.points[t.route.points.count - 1] }
private func remainingMin(_ t: StoredTour, _ h: Here) -> Double { max(0, last(t).t - h.p.t) }

/** Arrival at the end from here and now, at the planned pace; before the start as planned. */
private func arrivalAtEnd(_ t: StoredTour, _ h: Here) -> Double {
    if !h.measured && h.nowMin < t.startMin { return t.startMin + last(t).t }
    return h.nowMin + remainingMin(t, h)
}

private func versusSunset(_ t: StoredTour, _ arrive: Double, _ m: Msg) -> (line: String?, gaps: [String]) {
    let s = sun(t, m)
    guard let set = s.set else { return (nil, [s.gap ?? m.sunUnknown]) }
    let reserve = set - arrive
    let gaps = (s.gap.map { [$0] } ?? []) + [m.horizon]
    if reserve < 0 { return (m.afterSunset(dur(-reserve), m.clock(set)), gaps) }
    return (m.reserve(m.clock(set), dur(reserve)) + (reserve < RESERVE_MIN ? m.thinReserve(Int(RESERVE_MIN)) : ""), gaps)
}

private func hazardsBetween(_ t: StoredTour, _ from: Double, _ to: Double, _ m: Msg) -> [String] {
    t.hazards.filter { $0.toKm >= from && $0.fromKm <= to }.sorted { $0.fromKm < $1.fromKm }
        .map { m.hazard($0.fromKm, $0.toKm, $0.title, $0.severity == "danger", $0.source) }
}

private func stamp(_ iso: String, _ t: StoredTour, _ m: Msg) -> String {
    let p = ISO8601DateFormatter()
    p.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let d = p.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) ?? Date()
    let f = DateFormatter()
    f.locale = Locale(identifier: m.stampLocale)
    f.timeZone = TimeZone(identifier: t.timezone)
    f.setLocalizedDateFormatFromTemplate("ddMMHHmm")
    return f.string(from: d)
}

private func storedGaps(_ t: StoredTour, _ m: Msg) -> [String] {
    t.gaps.map { "\($0.title): \($0.detail)" } + [m.savedState(stamp(t.savedAt, t, m))]
}

// MARK: - ways off

private struct Way { var name: String; var km: Double; var up: Int; var down: Int; var minutes: Double; var maxGrade: Double; var fromKm: Double; var toKm: Double; var note: String?; var lastMin: Double? = nil; var daytime: Bool? = nil }

private func climb(_ pts: [TourPoint], _ a: Int, _ b: Int) -> (up: Int, down: Int, maxGrade: Double) {
    var up = 0.0, down = 0.0, maxGrade = 0.0
    if b > a {
        for k in (a + 1)...b {
            let d = pts[k].ele - pts[k - 1].ele
            if d > 0 { up += d } else { down -= d }
            let run = (pts[k].km - pts[k - 1].km) * 1000
            if run > 0 { maxGrade = max(maxGrade, abs(d) / run * 100) }
        }
    }
    return (Int(up.rounded()), Int(down.rounded()), maxGrade)
}

private func nearestIndex(_ pts: [TourPoint], _ km: Double) -> Int {
    var best = 0
    for (k, p) in pts.enumerated() where abs(p.km - km) < abs(pts[best].km - km) { best = k }
    return best
}

private func ways(_ c: Ctx) -> [Way] {
    let (t, h, m) = (c.t, c.h, c.m)
    let pts = t.route.points
    let fwd = climb(pts, h.i, pts.count - 1)
    let back = climb(pts, 0, h.i)
    var out = [
        Way(name: m.wayOn(t.endName), km: last(t).km - h.p.km, up: fwd.up, down: fwd.down, minutes: remainingMin(t, h), maxGrade: fwd.maxGrade, fromKm: h.p.km, toKm: last(t).km),
        Way(name: m.wayBack(t.startName), km: h.p.km, up: back.down, down: back.up, minutes: h.p.tBack, maxGrade: back.maxGrade, fromKm: 0, toKm: h.p.km),
    ]
    for w in t.waysDown ?? [] {
        let j = nearestIndex(pts, w.km)
        let ahead = j >= h.i
        let leg = ahead ? climb(pts, h.i, j) : climb(pts, j, h.i)
        out.append(Way(
            name: m.wayDown(w.name, !ahead),
            km: abs(pts[j].km - h.p.km) + w.lengthKm,
            up: (ahead ? leg.up : leg.down) + Int(w.upM),
            down: (ahead ? leg.down : leg.up) + Int(w.downM),
            minutes: (ahead ? pts[j].t - h.p.t : h.p.tBack - pts[j].tBack) + w.minutes,
            maxGrade: max(leg.maxGrade, w.lengthKm > 0 ? w.downM / (w.lengthKm * 10) : 0),
            fromKm: min(pts[j].km, h.p.km), toKm: max(pts[j].km, h.p.km), note: w.note, lastMin: w.lastMin, daytime: w.daytime))
    }
    return out.filter { $0.km >= 0.05 }
}

private func wayLines(_ c: Ctx, _ kind: String) -> (lines: [String], gaps: [String]) {
    var seen = Set<String>()
    // one line per destination: the best way there
    let list = ways(c).sorted { kind == "kurz" ? $0.minutes < $1.minutes : ($0.down != $1.down ? $0.down < $1.down : $0.maxGrade < $1.maxGrade) }
        .filter { seen.insert($0.name.replacingOccurrences(of: #"\s*\((a bit back|ein Stück zurück|back along the route|on along the route)\)"#, with: "", options: .regularExpression)).inserted }
    var top = Array(list.prefix(3))
    // the quickest list also names the quickest way to a train or bus that runs during the day
    if kind == "kurz", !top.contains(where: { $0.daytime == true }),
       let out = list.first(where: { w in
           guard w.daytime == true else { return false }
           guard let lastDep = w.lastMin else { return true }
           return c.h.nowMin + w.minutes <= lastDep
       }) {
        top = Array(top.prefix(2)) + [out]
    }
    let lines = top.enumerated().map { k, w -> String in
        let hz = hazardsBetween(c.t, w.fromKm, w.toKm, c.m).count
        let name = w.name.prefix(1).uppercased() + w.name.dropFirst()
        let arrive = c.h.nowMin + w.minutes
        var missed = ""
        if let lastDep = w.lastMin, arrive > lastDep + 1 { missed = c.m.lastMissed(c.m.clock(lastDep)) }
        return c.m.wayLine(k + 1, name, c.m.dist(w.km), dur(w.minutes), w.up, w.down, c.m.clock(arrive)) + (hz > 0 ? c.m.waySpots(hz) : "") + (w.note.map { " \($0)" } ?? "") + missed
    }
    return (lines, [c.t.waysDown == nil ? c.m.waysNotSaved : c.m.waysMeasured])
}

/** The position notes (planned spot, set by hand, off the route) come first in the gaps. */
private func withHere(_ a: Answer, _ c: Ctx) -> Answer { var a = a; a.gaps = uniq(c.h.gaps + a.gaps); return a }
/** GPS when there is one (and not set by hand), else the point on the route. */
private func here(_ c: Ctx) -> (lat: Double, lon: Double) {
    c.s.position != nil && c.s.manualKm == nil ? (c.s.position!.lat, c.s.position!.lon) : (c.h.p.lat, c.h.p.lon)
}

// MARK: - names on the way

/** The next pass or lake ahead, before the end of the tour (stage). */
private func nextMark(_ c: Ctx) -> String? {
    let (t, h, m) = (c.t, c.h, c.m)
    let pts = t.route.points
    guard let l = (t.landmarks ?? []).first(where: { $0.km > h.p.km + 0.05 && $0.km < last(t).km - 0.2 }) else { return nil }
    let j = nearestIndex(pts, l.km)
    return m.nextMark(l.name, l.ele.map { Int($0.rounded()) }, m.dist(l.km - h.p.km), dur(max(1, pts[j].t - h.p.t)))
}

/** The train or bus at the end of the tour (stage): departures and whether the last one is reached. */
private func endDepartures(_ c: Ctx, _ arrive: Double) -> [String] {
    let (t, m) = (c.t, c.m)
    guard let stop = (t.pois ?? []).filter({ $0.kind == "stop" && abs($0.km - last(t).km) < 0.3 && $0.offRouteM < 300 && $0.lastMin != nil })
        .min(by: { $0.offRouteM < $1.offRouteM }), let note = stop.note, let lastDep = stop.lastMin else { return [] }
    let spare = lastDep - arrive
    return [m.departures(stop.name, note), spare >= 0 ? m.lastDeparture(m.clock(lastDep), dur(spare)) : m.lastGone(m.clock(lastDep))]
}

// MARK: - commands

private func delay(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    var lines: [String] = []
    var gaps = h.gaps
    let planned = t.startMin + last(t).t
    let later = cmd["richtung"] == "spaeter"
    var arrive: Double?
    if let mins = cmd.int("minuten") {
        let a = planned + (later ? Double(mins) : -Double(mins))
        arrive = a
        lines.append(m.plannedWas(t.endName, m.clock(planned), dur(Double(mins)), later, m.clock(a)))
    }
    if h.measured {
        let real = h.nowMin + remainingMin(t, h)
        lines.append(m.byGps(m.clock(real), real - planned))
        arrive = arrive.map { max($0, real) } ?? real
    }
    guard let arrive else { return Answer(title: m.scheduleTitle, lines: [m.askMinutes], gaps: gaps) }
    let v = versusSunset(t, arrive, m)
    if let l = v.line { lines.append(l) }
    gaps += v.gaps
    if later {
        if let set = sun(t, m).set, set - arrive < RESERVE_MIN {
            let w = wayLines(c, "kurz")
            lines += [m.waysFromHere] + w.lines
            gaps += w.gaps
        }
        if t.weather != nil { gaps.append(m.weatherForPlan) }
    }
    return Answer(title: m.scheduleTitle, lines: lines, gaps: uniq(gaps))
}

private func pause(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let mins = Double(cmd.int("minuten") ?? 15)
    let arrive = arrivalAtEnd(t, h) + mins
    let v = versusSunset(t, arrive, m)
    return Answer(
        title: m.pauseTitle,
        lines: (cmd.int("minuten") == nil ? [m.pauseDefault] : []) + [m.pauseLine(dur(mins), m.clock(arrive), t.endName)] + (v.line.map { [$0] } ?? []),
        gaps: uniq(h.gaps + [t.timeModel.restMinPerHour > 0 ? m.breaksIncluded(t.timeModel.restMinPerHour) : m.noBreaks] + v.gaps))
}

private func descent(_ cmd: Command, _ c: Ctx) -> Answer {
    let art = cmd["art"] ?? "kurz"
    let w = wayLines(c, art)
    let tired = cmd["grund"] == "schmerz" || cmd["grund"] == "muede"
    return Answer(
        title: art == "kurz" ? c.m.quickestDown : c.m.gentlestDown,
        lines: w.lines.isEmpty ? [c.m.noWay] : w.lines,
        gaps: uniq(c.h.gaps + (tired ? [c.m.slower] : []) + [c.m.cannotWalk] + w.gaps + storedGaps(c.t, c.m)))
}

private func turnBack(_ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let arrive = h.nowMin + h.p.tBack
    let v = versusSunset(t, arrive, m)
    var lines = [m.backLine(t.startName, m.dist(h.p.km), dur(h.p.tBack), m.clock(arrive))] + (v.line.map { [$0] } ?? [])
    if let set = sun(t, m).set {
        let latest = set - h.p.tBack
        lines.append(latest > h.nowMin ? m.turnBy(m.clock(latest)) : m.noDaylightBack)
    }
    let hz = hazardsBetween(t, 0, h.p.km, m)
    if !hz.isEmpty { lines += [m.onWayBack] + hz }
    return Answer(title: m.turnTitle, lines: lines, gaps: uniq(h.gaps + v.gaps + storedGaps(t, m)))
}

private func daylight(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let s = sun(t, m)
    let gaps = h.gaps + (s.gap.map { [$0] } ?? [])
    if cmd["frage"] == "hell" { return Answer(title: m.sunriseTitle, lines: [s.rise.map { m.sunriseLine(m.clock($0)) } ?? m.sunriseUnknown], gaps: uniq(gaps)) }
    guard let set = s.set else { return Answer(title: m.daylightTitle, lines: [m.sunUnknown], gaps: uniq(gaps)) }
    if cmd["frage"] == "ankunft" {
        let arrive = arrivalAtEnd(t, h)
        return Answer(title: m.beforeDarkTitle, lines: [m.atPace(m.clock(arrive), t.endName), versusSunset(t, arrive, m).line ?? m.sunUnknown] + endDepartures(c, arrive),
                      gaps: uniq(gaps + [m.plannedPace, m.horizon]))
    }
    let left = set - h.nowMin
    return Answer(title: m.daylightTitle, lines: [left > 0 ? m.sunsetIn(m.clock(set), dur(left)) : m.sunsetAgo(m.clock(set), dur(-left))], gaps: uniq(gaps + [m.horizon]))
}

private let POI_KIND = ["wasser": "water", "huette": "hut", "einkehr": "food", "unterstand": "shelter", "haltestelle": "stop", "wc": "wc"]

private func find(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m, s) = (c.t, c.h, c.m, c.s)
    let kind = POI_KIND[cmd["was"] ?? ""] ?? "water"
    let w = m.poi(kind)
    let dir = cmd["richtung"] ?? "egal"
    guard let pois = t.pois else { return Answer(title: w.one, lines: [m.poisNotSaved(w.many)], gaps: h.gaps) }
    let from: (lat: Double, lon: Double) = s.position != nil && s.manualKm == nil ? (s.position!.lat, s.position!.lon) : (h.p.lat, h.p.lon)
    // an inn or hut also answers "where can we eat"
    // a stop where nothing leaves today counts as 5 km further
    func cost(_ p: Poi) -> Double {
        abs(p.km - h.p.km) + p.offRouteM / 1000 + (p.kind == "stop" && p.lastMin == nil ? 5 : 0)
    }
    let all = pois.filter { $0.kind == kind || (kind == "food" && $0.kind == "hut") }
    var hits = all.filter { dir == "voraus" ? $0.km >= h.p.km : dir == "zurueck" ? $0.km <= h.p.km : true }
    // no stop with departures that way: show the ones the other way too
    if kind == "stop", !hits.contains(where: { $0.lastMin != nil }) { hits = all }
    hits = Array(hits.sorted { cost($0) < cost($1) }.prefix(3))
    if hits.isEmpty { return Answer(title: w.one, lines: [m.noneSaved(w.many, dir)], gaps: h.gaps + [m.absenceIsNotProof]) }
    let caveat = kind == "water" ? m.waterUnknown : kind == "hut" || kind == "food" ? m.openUnknown : m.mapState
    let lines = hits.map { p -> String in
        let ahead = p.km >= h.p.km
        let j = nearestIndex(t.route.points, p.km)
        let mins = ahead ? t.route.points[j].t - h.p.t : h.p.tBack - t.route.points[j].tBack
        let crow = distanceM(from.lat, from.lon, p.lat, p.lon)
        return m.poiLine(p.name, m.dist(abs(p.km - h.p.km)), ahead, dur(abs(mins)), p.offRouteM >= 30 ? m.dist(p.offRouteM / 1000) : nil,
                         crow >= 30 ? m.dist(crow / 1000) : nil, compass(from.lat, from.lon, p.lat, p.lon, m), p.note.map { " \($0)" } ?? "", p.source)
    }
    var out = lines
    // the hut card: the winter room next to the first hut
    if kind == "hut" || kind == "food", let first = hits.first, first.kind == "hut" {
        for r in pois where r.kind == "shelter" && abs(r.km - first.km) < 0.1 && r.offRouteM < 300 { out.insert(m.winterRoom(r.name, r.note ?? ""), at: 1) }
    }
    return Answer(title: w.one, lines: out, gaps: uniq(h.gaps + [caveat]))
}

private func highestIndex(_ pts: [TourPoint]) -> Int {
    var b = 0
    for (k, q) in pts.enumerated() where q.ele > pts[b].ele { b = k }
    return b
}

private func arrival(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let pts = t.route.points
    if cmd["ziel"] == "ende" {
        let a = arrivalAtEnd(t, h)
        let v = versusSunset(t, a, m)
        return Answer(title: m.arrivalTitle, lines: [m.arriveAt(t.endName, m.clock(a))] + (v.line.map { [$0] } ?? []) + endDepartures(c, a),
                      gaps: uniq(h.gaps + [m.plannedPace] + v.gaps))
    }
    var notes: [String] = []
    let j: Int
    let name: String
    if cmd["ziel"] == "hoechster_punkt" {
        j = highestIndex(pts)
        let mark = (t.landmarks ?? []).first { abs($0.km - pts[j].km) < 0.4 }
        name = m.highest(Int(pts[j].ele.rounded()), pts[j].km) + (mark.map { m.near($0.name) } ?? "")
    } else {
        // a hut on the way first; one far off the route only if there is none
        // not the one you are standing at (the stage start)
        let ahead = (t.pois ?? []).filter { $0.kind == "hut" && $0.km > h.p.km + 0.3 }
        guard let hut = (ahead.filter { $0.offRouteM < 300 }.min(by: { $0.km < $1.km }) ?? ahead.min(by: { $0.km < $1.km })) else {
            return Answer(title: m.arrivalTitle, lines: [t.pois == nil ? m.hutsNotSaved : m.noHutAhead], gaps: h.gaps)
        }
        j = nearestIndex(pts, hut.km)
        name = hut.name
        // whether it is open, and the winter room next to it
        notes = [hut.note].compactMap { $0 } + (t.pois ?? []).filter { $0.kind == "shelter" && abs($0.km - hut.km) < 0.1 && $0.offRouteM < 300 }.map { "\($0.name): \($0.note ?? "")" }
    }
    if j < h.i { return Answer(title: m.arrivalTitle, lines: [m.behind(name)], gaps: h.gaps) }
    let start = !h.measured && h.nowMin < t.startMin ? t.startMin : h.nowMin
    let a = start + pts[j].t - h.p.t
    let v = versusSunset(t, a, m)
    return Answer(title: m.arrivalTitle, lines: [m.arriveIn(name, dur(pts[j].t - h.p.t), m.clock(a))] + (v.line.map { [$0] } ?? []) + notes,
                  gaps: uniq(h.gaps + [m.plannedPace] + v.gaps))
}

private func rest(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let c2 = climb(t.route.points, h.i, t.route.points.count - 1)
    let left = dur(remainingMin(t, h))
    let was = cmd["was"] ?? "strecke"
    let line: String
    switch was {
    case "zeit": line = m.restTime(left, t.endName, t.timeModel.restMinPerHour > 0)
    case "aufstieg": line = m.restUp(c2.up, t.endName)
    case "abstieg": line = m.restDown(c2.down, t.endName)
    default: line = m.restDist(m.dist(last(t).km - h.p.km), t.endName)
    }
    var lines = [line] + (was == "strecke" ? [m.restExtra(left, c2.up, c2.down)] : [])
    if was == "aufstieg" || was == "abstieg" { lines += climbToPass(t, h.i, m, up: was == "aufstieg") }
    if was == "strecke" || was == "zeit" {
        if let n = nextMark(c) { lines.append(n) }
        lines += endDepartures(c, arrivalAtEnd(t, h))
    }
    return Answer(title: m.restTitle, lines: lines, gaps: h.gaps)
}

private func position(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m, s) = (c.t, c.h, c.m, c.s)
    var lines: [String] = []
    if cmd["was"] == "hoehe" { lines.append(m.heightHere(Int(h.p.ele.rounded()))) }
    lines.append(m.kmOf(h.p.km, last(t).km, t.startName, t.endName))
    let marks = t.landmarks ?? []
    let before = marks.last { $0.km <= h.p.km }?.name ?? t.startName
    let after = marks.first { $0.km > h.p.km }?.name ?? t.endName
    if before != t.startName || after != t.endName { lines.append(m.between(before, after)) }
    if s.position != nil {
        let e = emergencyInfo(s)
        lines.append(m.measured(e.coords!, e.coordsNote))
    }
    let from: (lat: Double, lon: Double) = s.position != nil && s.manualKm == nil ? (s.position!.lat, s.position!.lon) : (h.p.lat, h.p.lon)
    if let near = (t.pois ?? []).map({ ($0, distanceM(from.lat, from.lon, $0.lat, $0.lon)) }).min(by: { $0.1 < $1.1 }), near.1 < 3000 {
        lines.append(m.nearest(near.0.name, m.dist(near.1 / 1000), compass(from.lat, from.lon, near.0.lat, near.0.lon, m)))
    }
    if cmd["was"] != "hoehe" { lines += orientation(t, h.i, s, m) }
    return Answer(title: m.positionTitle, lines: lines, gaps: uniq(h.gaps + (cmd["was"] == "hoehe" ? [m.heightFromDem] : [])))
}

private func weather(_ cmd: Command, _ c: Ctx) -> Answer {
    let (t, h, m) = (c.t, c.h, c.m)
    let pts = t.route.points
    guard let runs = t.weather?.runs, !runs.isEmpty else { return Answer(title: m.weatherTitle, lines: [m.noForecast], gaps: h.gaps) }
    let when = stamp(runs.map(\.fetchedAt).sorted()[0], t, m)
    func at(_ k: Int) -> [WeatherSample] { runs.compactMap { $0.samples[k] } }
    func span(_ xs: [Double], _ unit: String, _ d: Int = 0) -> String { m.span(xs.min()!, xs.max()!, unit, d) }
    func one(_ k: Int, _ w: String) -> String {
        let ss = at(k)
        if ss.isEmpty { return m.noForecastAt(w) }
        let prob = ss.compactMap(\.precipProb)
        return m.weatherAt(w, m.clock(t.startMin + pts[k].t), span(ss.map(\.tempC), "°C"), span(ss.map(\.feelsC), "°C"), span(ss.map(\.gustKmh), "km/h"),
                           span(ss.map(\.precipMm), "mm/h", 1), prob.isEmpty ? nil : span(prob, "%"), ss.contains { ($0.code ?? 0) >= 95 })
    }
    var lines: [String]
    var gaps = h.gaps
    switch cmd["wann"] {
    case "jetzt": lines = [one(h.i, m.here)]
    case "ende": lines = [one(pts.count - 1, t.endName)]
    case "hoechster_punkt": lines = [one(highestIndex(pts), m.highestPoint)]
    default:
        let idx = pts.indices.filter { $0 >= h.i && !at($0).isEmpty }
        if idx.isEmpty { lines = [m.noForecastAhead] } else {
            func worst(_ f: (WeatherSample) -> Double) -> Int { idx.reduce(idx[0]) { b, k in at(k).map(f).max()! > at(b).map(f).max()! ? k : b } }
            let wind = worst(\.gustKmh), wet = worst(\.precipMm), cold = worst { -$0.feelsC }
            func where_(_ k: Int) -> String { m.kmPlanned(pts[k].km, m.clock(t.startMin + pts[k].t)) }
            let thunder = idx.first { at($0).contains { ($0.code ?? 0) >= 95 } }
            lines = [
                m.strongestGusts(span(at(wind).map(\.gustKmh), "km/h"), where_(wind)),
                at(wet).map(\.precipMm).max()! > 0 ? m.heaviestRain(span(at(wet).map(\.precipMm), "mm/h", 1), where_(wet)) : m.noRain,
                m.coldest(span(at(cold).map(\.feelsC), "°C"), where_(cold)),
            ] + (thunder.map { [m.thunderAt(where_($0))] } ?? [])
            if idx.count < pts.count - h.i { gaps.append(m.partMissing) }
        }
    }
    if runs.count > 1 { gaps.append(m.spread(runs.count)) }
    return Answer(title: m.weatherTitle, lines: lines, gaps: uniq(gaps + [m.forecastSource(runs.map(\.model).joined(separator: ", "), when)]))
}

private func spots(_ c: Ctx) -> Answer {
    let hz = hazardsBetween(c.t, c.h.p.km, .infinity, c.m)
    return Answer(title: c.m.spotsTitle, lines: hz.isEmpty ? [c.m.noSpotAhead] : hz, gaps: uniq(c.h.gaps + (hz.isEmpty ? [c.m.absenceIsNotProof] : []) + storedGaps(c.t, c.m)))
}

private func judgement(_ c: Ctx?, _ m: Msg) -> Answer {
    let hz = c.map { hazardsBetween($0.t, $0.h.p.km, .infinity, m) } ?? []
    return Answer(title: m.judgeTitle, lines: [m.judgeLine] + (!hz.isEmpty ? [m.savedAhead] + hz : c != nil ? [m.noSpotAhead] : []),
                  gaps: c.map { uniq($0.h.gaps + storedGaps($0.t, m)) } ?? [])
}

public func answer(_ cmd: Command, tour t: StoredTour?, _ s: Situation) -> Answer {
    let m = Msg(lang: s.lang)
    if cmd.befehl == "notfall" { return emergency(s, m, t) }
    if cmd.befehl == "unklar" && cmd["grund"] != "beurteilung" {
        // a missed emergency most likely lands here, so the numbers are shown too
        return Answer(title: cmd["grund"] == "ausserhalb" ? m.outsideTitle : m.notUnderstoodTitle, lines: [m.help], gaps: [], emergency: emergencyInfo(s, t))
    }
    guard let t else {
        if cmd.befehl == "unklar" { return judgement(nil, m) }
        return Answer(title: m.noTourTitle, lines: [m.noTourLine], gaps: [])
    }
    let c = Ctx(t: t, h: locate(t, s, m), m: m, s: s)
    switch cmd.befehl {
    case "verspaetung": return delay(cmd, c)
    case "pause": return pause(cmd, c)
    case "abstieg": return descent(cmd, c)
    case "umkehr": return turnBack(c)
    case "tageslicht": return daylight(cmd, c)
    case "finde": return find(cmd, c)
    case "ankunft": return arrival(cmd, c)
    case "rest": return cmd["was"] == "morgen" ? tomorrow(c.t, c.m) : rest(cmd, c)
    case "position":
        if cmd["was"] == "empfang" { return withHere(reception(c.t, c.h.p, c.m), c) }
        if cmd["was"] == "gipfel" { return withHere(peaks(c.t, c.h.p, from: here(c), c.m), c) }
        return position(cmd, c)
    case "wetter":
        if cmd["wann"] == "lawinen" { return withHere(avalancheAnswer(c.t, c.s.now, c.h.p, c.m), c) }
        // every weather answer also carries the bulletin line (E10)
        var w = weather(cmd, c)
        if let b = bulletinLine(c.t, c.s.now, c.h.p, c.m) { w.lines.append(b) }
        return w
    case "stellen": return spots(c)
    default: return judgement(c, m)
    }
}
