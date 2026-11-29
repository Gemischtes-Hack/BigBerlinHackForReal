import Foundation

// Schema v2 answers (council/intents_v2.md): reception, peaks, avalanche bulletin, tomorrow,
// climbing to the next pass, orientation, emergency extras. English and German.
// Never "safe", never "you will have signal"; what is a model or stale is said in the gaps.

private let rad2 = Double.pi / 180

func bearing(_ fLat: Double, _ fLon: Double, _ tLat: Double, _ tLon: Double) -> Double {
    let y = sin((tLon - fLon) * rad2) * cos(tLat * rad2)
    let x = cos(fLat * rad2) * sin(tLat * rad2) - sin(fLat * rad2) * cos(tLat * rad2) * cos((tLon - fLon) * rad2)
    return (atan2(y, x) / rad2 + 360).truncatingRemainder(dividingBy: 360)
}

private func short(_ deg: Double) -> String { ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Int((deg / 45).rounded()) % 8] }

private func clockOf(_ iso: String, _ tz: String, _ de: Bool) -> String {
    let p = ISO8601DateFormatter()
    guard let d = p.date(from: iso) else { return iso }
    let f = DateFormatter()
    f.locale = Locale(identifier: de ? "de_DE" : "en_GB")
    f.timeZone = TimeZone(identifier: tz)
    f.dateFormat = de ? "d. MMM, HH:mm" : "d MMM, HH:mm"
    return f.string(from: d)
}

// MARK: - helpers the map uses too

/** Stretches without coverage on the coverage map, from here on. */
public func coverageGaps(_ t: StoredTour, from km: Double = 0) -> [Span] {
    (t.coverage ?? []).filter { $0.label == "none" && $0.to > km }
}

/** Named peaks around a point, highest elevation angle first: (sight, metres, bearing). */
public func namedPeaks(_ t: StoredTour, lat: Double, lon: Double, ele: Double, within: Double = 12000) -> [(sight: Sight, m: Double, deg: Double)] {
    (t.sights ?? []).filter { $0.kind == "peak" && $0.ele != nil }
        .map { ($0, distanceM(lat, lon, $0.lat, $0.lon), bearing(lat, lon, $0.lat, $0.lon)) }
        .filter { $0.1 <= within && $0.1 > 50 }
        .sorted { atan2($0.0.ele! - ele, $0.1) > atan2($1.0.ele! - ele, $1.1) }
}

/** Route stretches ahead above an elevation, [fromKm, toKm]. */
public func stretchesAbove(_ t: StoredTour, from km: Double, ele: Double) -> [(from: Double, to: Double)] {
    var out: [(Double, Double)] = []
    var open: Double?
    for p in t.route.points where p.km >= km {
        if p.ele >= ele { if open == nil { open = p.km } } else if let o = open { out.append((o, p.km)); open = nil }
    }
    if let o = open { out.append((o, t.route.points.last!.km)) }
    return out.filter { $0.1 - $0.0 >= 0.1 }
}

// MARK: - answers

func reception(_ t: StoredTour, _ here: TourPoint, _ m: Msg) -> Answer {
    let pts = t.route.points
    guard let runs = t.coverage, !runs.isEmpty else { return Answer(title: m.receptionTitle, lines: [m.noCoverageData, m.call112Any], gaps: []) }
    let cur = runs.first { $0.from <= here.km && here.km < $0.to } ?? runs.min { abs($0.from - here.km) < abs($1.from - here.km) }!
    var lines = [m.coverageHere(m.n(here.km), m.coverageClass(cur.label))]
    func minutes(_ k: Double) -> Double {
        let j = pts.firstIndex { $0.km >= k } ?? pts.count - 1
        return abs(pts[j].t - here.t)
    }
    if cur.label == "none" {
        if let next = runs.first(where: { $0.from >= cur.to - 0.001 && $0.label != "none" }) {
            lines.append(m.coverageAgain(m.n(next.from), m.dist(next.from - here.km), dur(minutes(next.from))))
        }
        if let prev = runs.last(where: { $0.to <= cur.from + 0.001 && $0.label != "none" }) {
            lines.append(m.coverageBehind(m.n(prev.to), m.dist(here.km - prev.to), dur(minutes(prev.to))))
        }
    } else if let gap = runs.first(where: { $0.label == "none" && $0.from > here.km }) {
        lines.append(m.nextNoCoverage(m.n(gap.from), m.n(gap.to), Int(((gap.to - gap.from) * 1000).rounded()), dur(minutes(gap.from))))
    } else {
        lines.append(m.noGapAhead)
    }
    lines.append(m.call112Any)
    return Answer(title: m.receptionTitle, lines: lines, gaps: [m.coverageModel, m.noEmergencyPhones])
}

func peaks(_ t: StoredTour, _ here: TourPoint, from: (lat: Double, lon: Double), _ m: Msg) -> Answer {
    let list = namedPeaks(t, lat: from.lat, lon: from.lon, ele: here.ele).prefix(3)
    guard !list.isEmpty else { return Answer(title: m.peaksTitle, lines: [m.noPeaks], gaps: [m.peaksSource]) }
    var lines = [m.peaksAround(list.map { "\($0.sight.name) \(Int($0.sight.ele!.rounded())) m, \(m.dist($0.m / 1000)) \(short($0.deg))" }.joined(separator: "; "))]
    if let top = list.first, let e = top.sight.ele {
        let above = Int((e - here.ele).rounded())
        lines.append(m.peakDetail(top.sight.name, Int(e.rounded()), m.dist(top.m / 1000), short(top.deg), Int(top.deg.rounded()), above))
    }
    for g in (t.glaciers ?? []) where abs(g.km - here.km) < 2.5 && g.offRouteM < 3000 { lines.append(m.glacierNear(g.name, m.dist(g.offRouteM / 1000), m.n(g.km))) }
    let lakes = (t.sights ?? []).filter { $0.kind == "lake" }.map { ($0, distanceM(from.lat, from.lon, $0.lat, $0.lon)) }.filter { $0.1 < 3000 }.sorted { $0.1 < $1.1 }
    if let l = lakes.first { lines.append(m.lakeNear(l.0.name, m.dist(l.1 / 1000), short(bearing(from.lat, from.lon, l.0.lat, l.0.lon)))) }
    return Answer(title: m.peaksTitle, lines: lines, gaps: [m.lineOfSight, m.peaksSource])
}

/** The bulletin in one line, for every weather answer (E10). */
func bulletinLine(_ t: StoredTour, _ now: Date, _ here: TourPoint, _ m: Msg) -> String? {
    guard let a = t.avalanche else { return nil }
    let region = a.regions.first { $0.from <= here.km && here.km < $0.to }?.label ?? a.regions.first?.label ?? ""
    let expired = (ISO8601DateFormatter().date(from: a.validUntil) ?? .distantFuture) < now
    return m.bulletinShort(region, m.level(a.rating, a.subdivision), clockOf(a.validUntil, t.timezone, m.de), expired)
}

func avalancheAnswer(_ t: StoredTour, _ now: Date, _ here: TourPoint, _ m: Msg) -> Answer {
    guard let a = t.avalanche else { return Answer(title: m.avalancheTitle, lines: [m.noBulletin], gaps: [m.absenceIsNotProof]) }
    var lines: [String] = []
    let until = ISO8601DateFormatter().date(from: a.validUntil) ?? .distantFuture
    if until < now { lines.append(m.bulletinExpired(dur(now.timeIntervalSince(until) / 60), clockOf(a.validUntil, t.timezone, m.de))) }
    lines.append(m.bulletinIssued(clockOf(a.validFrom, t.timezone, m.de), clockOf(a.validUntil, t.timezone, m.de)))
    var regionsSeen = Set<String>()
    for r in a.regions where r.to > here.km && regionsSeen.insert(r.label).inserted {
        lines.append(m.bulletinRegion(r.label, m.n(max(r.from, here.km)), m.n(r.to), m.level(a.rating, a.subdivision)))
    }
    var types = Set<String>()
    for p in a.problems where types.insert(p.type).inserted {
        lines.append(m.problem(m.problemName(p.type), p.lowerBound.map { Int($0) }, p.aspects.joined(separator: ", ")))
    }
    if let low = a.problems.compactMap(\.lowerBound).min() {
        let st = stretchesAbove(t, from: here.km, ele: low)
        if st.isEmpty { lines.append(m.notAbove(Int(low))) } else {
            let names = st.compactMap { s in (t.landmarks ?? []).first { $0.km >= s.from && $0.km <= s.to }?.name }
            let steep = t.hazards.filter { h in h.kind == "steep_trail" && st.contains { h.fromKm < $0.to && h.toKm > $0.from } }
            lines.append(m.onYourWayAbove(Int(low), st.map { "km \(m.n($0.from))–\(m.n($0.to))" }.joined(separator: ", "), names.joined(separator: ", "), steep.count))
        }
    }
    if let c = a.problems.first?.comment, !c.isEmpty { lines.append(m.slfText(c.count > 240 ? String(c.prefix(237)) + "…" : c)) }
    return Answer(title: m.avalancheTitle, lines: lines, gaps: [m.bulletinRegions, m.bulletinSnapshot(clockOf(a.retrievedAt ?? a.validFrom, t.timezone, m.de))])
}

func tomorrow(_ t: StoredTour, _ m: Msg) -> Answer {
    guard let n = t.nextStage else { return Answer(title: m.tomorrowTitle, lines: [t.stages == nil ? m.noNextStage(t.endName) : m.noNextStage(t.endName)], gaps: []) }
    var lines = [m.tomorrowLine(n.date ?? "", n.startName, n.endName, m.n(n.distanceKm), Int(n.upM.rounded()), Int(n.downM.rounded()), dur(n.minutes), n.officialTime)]
    lines.append(m.tomorrowTop((n.highestName.map { "\($0) " } ?? "") + "\(Int(n.highestEle.rounded())) m", m.n(n.highestKm), m.clock(n.startMin), m.clock(n.startMin + n.highestT)))
    if let s = n.sun {
        let latest = s.sunsetMin - 60 - n.minutes
        lines.append(m.tomorrowSun(m.clock(s.sunriseMin), m.clock(s.sunsetMin), m.clock(latest),
                                   latest >= n.startMin ? m.plannedLeaves(m.clock(n.startMin), dur(latest - n.startMin)) : latest >= s.sunriseMin ? m.plannedTooLate(m.clock(n.startMin)) : m.evenAtSunrise(m.clock(s.sunriseMin + n.minutes))))
    }
    lines.append(m.tomorrowStored(n.steep30 + n.steep35, n.avalancheStretches))
    if n.waysDown > 0 { lines.append(m.tomorrowWays(n.waysDown)) }
    if n.last { lines.append(m.lastStageNext(n.endName)) }
    return Answer(title: m.tomorrowTitle, lines: lines, gaps: [m.dinNoBreaks, m.noWeatherTomorrow])
}

/** E2: climbing until the next pass, and the steepest 100 m ahead. */
func climbToPass(_ t: StoredTour, _ i: Int, _ m: Msg, up: Bool) -> [String] {
    let pts = t.route.points
    let here = pts[i]
    var lines: [String] = []
    if let pass = (t.landmarks ?? []).first(where: { $0.kind == "pass" && $0.km > here.km + 0.05 }) {
        let j = pts.firstIndex { $0.km >= pass.km } ?? pts.count - 1
        var a = 0.0, b = 0.0
        for k in stride(from: i + 1, through: j, by: 1) { let d = pts[k].ele - pts[k - 1].ele; if d > 0 { a += d } else { b -= d } }
        var a2 = 0.0
        for k in stride(from: j + 1, to: pts.count, by: 1) { let d = pts[k].ele - pts[k - 1].ele; if d > 0 { a2 += d } }
        lines.append(m.untilPass(pass.name, pass.ele.map { Int($0) }, m.n(pass.km), up ? Int(a.rounded()) : Int(b.rounded()), up, m.dist(pass.km - here.km), dur(max(1, pts[j].t - here.t)), Int(a2.rounded()), t.endName))
    }
    var best = 0.0, at = here.km
    for k in i..<pts.count {
        guard let e = pts[k...].first(where: { $0.km >= pts[k].km + 0.1 }) else { break }
        let g = (e.ele - pts[k].ele) / ((e.km - pts[k].km) * 10)
        if g > best { best = g; at = pts[k].km }
    }
    if up && best >= 5 { lines.append(m.steepest(Int(best.rounded()), m.n(at))) }
    return lines
}

/** E4: which way, the next signpost, the last place passed; off the route: back to it. */
func orientation(_ t: StoredTour, _ i: Int, _ s: Situation, _ m: Msg) -> [String] {
    let pts = t.route.points
    let here = pts[i]
    var lines: [String] = []
    if let ahead = pts[i...].first(where: { $0.km >= here.km + 0.2 }) {
        lines.append(m.trailGoes(m.compass[Int((bearing(here.lat, here.lon, ahead.lat, ahead.lon) / 45).rounded()) % 8]))
    }
    if let sign = (t.marks ?? []).filter({ $0.kind == "guidepost" && $0.offRouteM < 100 && $0.km > here.km + 0.05 }).min(by: { $0.km < $1.km }) {
        lines.append(m.nextSign(sign.name, m.dist(sign.km - here.km)))
    }
    let passed = ((t.landmarks ?? []).map { ($0.name, $0.km) } + (t.marks ?? []).filter { $0.kind == "guidepost" && $0.offRouteM < 100 }.map { ($0.name, $0.km) })
        .filter { $0.1 < here.km - 0.05 }.max { $0.1 < $1.1 }
    if let p = passed { lines.append(m.lastPassed(p.0, m.dist(here.km - p.1))) }
    if let pos = s.position, s.manualKm == nil {
        let off = distanceM(pos.lat, pos.lon, here.lat, here.lon)
        if off > 150 {
            lines.append(m.offTheRoute(Int(off.rounded()), m.compass[Int((bearing(here.lat, here.lon, pos.lat, pos.lon) / 45).rounded()) % 8], m.n(here.km),
                                       m.compass[Int((bearing(pos.lat, pos.lon, here.lat, here.lon) / 45).rounded()) % 8]))
            lines.append(m.fogLine)
        }
    }
    return lines
}

/** E6: below "Call 112 now" — coverage here, where 112 goes, defibrillator, hospital, Rega. */
func emergencyExtras(_ t: StoredTour, _ here: TourPoint, _ m: Msg) -> [String] {
    var lines: [String] = []
    if let c = (t.coverage ?? []).first(where: { $0.from <= here.km && here.km < $0.to }) { lines.append(m.coverageHereShort(m.coverageClass(c.label))) }
    if t.emergencyNumbers?.contains(where: { $0.number == "1414" }) == true { lines.append(m.call112Routing) }
    let marks = t.marks ?? []
    func nearest(_ kind: String) -> (Mark, Double)? {
        marks.filter { $0.kind == kind }.map { ($0, distanceM(here.lat, here.lon, $0.lat, $0.lon)) }.min { $0.1 < $1.1 }
    }
    if let a = nearest("aed"), a.1 < 15000 { lines.append(m.nearestAed(m.dist(a.1 / 1000), m.compass[Int((bearing(here.lat, here.lon, a.0.lat, a.0.lon) / 45).rounded()) % 8])) }
    if let h = nearest("hospital") { lines.append(m.nearestHospital(h.0.name, m.dist(h.1 / 1000))) }
    if t.emergencyNumbers?.contains(where: { $0.number == "1414" }) == true { lines.append(m.regaLine) }
    return lines
}
