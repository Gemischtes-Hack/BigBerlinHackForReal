import Foundation

// Answers from the stored pack only. No network, no model, no danger judgement.

public struct Fix: Sendable {
    public var lon, lat: Double
    public var accuracyM: Double?
    public var at: Date
    public init(lon: Double, lat: Double, accuracyM: Double? = nil, at: Date) {
        self.lon = lon; self.lat = lat; self.accuracyM = accuracyM; self.at = at
    }
}

public struct Answer: Sendable {
    public var intent: Intent
    public var title: String
    public var lines: [String]
    /** what is missing, stale or unchecked; always shown */
    public var gaps: [String]
    public var text: String { ([title] + lines + gaps.map { "⚠︎ " + $0 }).joined(separator: "\n") }
}

/** A fix older than this is shown as stale, with its age. */
public let STALE_FIX_SECONDS: Double = 10 * 60
private let OFF_ROUTE_M = 150.0
private let NOT_ON_TOUR_M = 1000.0

func distanceM(_ a: [Double], _ lon: Double, _ lat: Double) -> Double {
    let rad = Double.pi / 180
    let x = (lon - a[0]) * rad * cos((lat + a[1]) / 2 * rad)
    let y = (lat - a[1]) * rad
    return hypot(x, y) * 6_371_000
}

func km(_ m: Double) -> String { String(format: "%.1f km", m / 1000).replacingOccurrences(of: ".", with: ",") }

func minutesText(_ seconds: Double) -> String {
    let m = Int((seconds / 60).rounded())
    return m < 60 ? "\(m) min" : "\(m / 60) h \(m % 60) min"
}

func emergencyAnswer(fix: Fix?, now: Date) -> Answer {
    var lines = ["Notruf 112 wählen (Schweiz: Rega 1414, Sanität 144).",
                 "Ohne Netz: 112 trotzdem versuchen, jedes verfügbare Netz wird genutzt."]
    var gaps: [String] = []
    if let f = fix {
        let age = now.timeIntervalSince(f.at)
        lines.append(String(format: "Deine gemessene Position: %.5f, %.5f", f.lat, f.lon) + (f.accuracyM.map { String(format: " (±%.0f m)", $0) } ?? ""))
        if age > STALE_FIX_SECONDS { gaps.append("Position ist \(minutesText(age)) alt.") }
    } else {
        gaps.append("Keine gemessene Position. Beschreibe den Ort mit der letzten Etappe und markanten Punkten.")
    }
    return Answer(intent: .emergency, title: "Notfall", lines: lines, gaps: gaps)
}

func remainingAnswer(tour: Tour, fix: Fix?, now: Date, locationAllowed: Bool) -> Answer {
    var gaps: [String] = []
    if tour.synthetic == true { gaps.append("Beispieldaten, nicht zur Navigation geeignet.") }
    if !locationAllowed { gaps.append("Standortfreigabe fehlt; die Antwort nutzt keine Messung.") }
    guard let f = fix, locationAllowed else {
        gaps.append("Position unbekannt.")
        return Answer(intent: .remainingDistance, title: "Gesamte Tour: \(km(tour.totalDistanceM))",
                      lines: tour.stages.map { "\($0.name): \(km($0.distanceM))" }, gaps: gaps)
    }
    let age = now.timeIntervalSince(f.at)
    if age > STALE_FIX_SECONDS { gaps.append("Position ist \(minutesText(age)) alt; du bist vermutlich weiter.") }

    // nearest profile sample over all stages
    var best = (stage: 0, sample: 0, off: Double.infinity)
    for (si, stage) in tour.stages.enumerated() {
        for (pi, p) in stage.profile.enumerated() {
            let d = distanceM(p.position, f.lon, f.lat)
            if d < best.off { best = (si, pi, d) }
        }
    }
    if best.off > NOT_ON_TOUR_M {
        gaps.append("Du bist \(km(best.off)) von der Tour entfernt.")
        return Answer(intent: .remainingDistance, title: "Nicht auf der Tour", lines: ["Gesamte Tour: \(km(tour.totalDistanceM))"], gaps: gaps)
    }
    if best.off > OFF_ROUTE_M { gaps.append(String(format: "%.0f m neben der Route.", best.off)) }

    let stage = tour.stages[best.stage]
    let along = stage.profile[best.sample].distanceM
    let restOfStage = max(0, stage.distanceM - along)
    let later = tour.stages[(best.stage + 1)...]
    let remaining = restOfStage + later.reduce(0) { $0 + $1.distanceM }
    var lines = ["Bis \(stage.to.name) (Etappenziel): \(km(restOfStage))"]
    if let end = tour.stages.last, best.stage < tour.stages.count - 1 { lines.append("Bis \(end.to.name) (Ziel): \(km(remaining))") }

    // hazards and unassessed stretches still ahead
    for (si, s) in tour.stages.enumerated() where si >= best.stage {
        let from = si == best.stage ? along : 0
        for h in tour.hazards where h.stageId == s.id && h.toM >= from {
            let ahead = (si == best.stage ? 0 : restOfStage + tour.stages[(best.stage + 1)..<si].reduce(0) { $0 + $1.distanceM }) + max(0, h.fromM - from)
            lines.append(ahead < 1 ? "Hier: \(h.title)" : "In \(km(ahead)): \(h.title)")
        }
        for u in tour.unassessed where u.stageId == s.id && u.toM >= from { gaps.append("\(s.name): \(u.reason)") }
    }
    for e in tour.evidence where e.kind == "weather" || e.kind == "forecast" {
        let st = evidenceStatus(e, now: now)
        if st == "stale" { gaps.append("Wetterdaten \(e.id) veraltet.") } else if st != "ok" { gaps.append("Wetterdaten \(e.id) nicht geprüft.") }
    }
    return Answer(intent: .remainingDistance, title: "Noch \(km(remaining))", lines: lines, gaps: gaps)
}

/** Entry point: emergency rules always run first, then the tour answer. */
public func reply(to sentence: String, tour: Tour, fix: Fix?, now: Date = Date(), locationAllowed: Bool = true) -> Answer {
    switch intent(of: sentence) {
    case .emergency: return emergencyAnswer(fix: locationAllowed ? fix : nil, now: now)
    case .remainingDistance: return remainingAnswer(tour: tour, fix: fix, now: now, locationAllowed: locationAllowed)
    case .unclear: return Answer(intent: .unclear, title: "Nicht verstanden", lines: ["Frag zum Beispiel: „Wie weit ist es noch?“"], gaps: [])
    }
}
