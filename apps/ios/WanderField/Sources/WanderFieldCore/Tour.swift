import Foundation

// The subset of "wander.tour" 1.x (packages/contracts/src/tour.ts) the field client reads.
// Positions are [lon, lat]; distances are metres from the stage start; times are UTC.

public struct Place: Codable, Sendable { public var name: String; public var position: [Double] }

public struct ProfileSample: Codable, Sendable {
    public var distanceM: Double
    public var elevationM: Double?
    public var position: [Double]
    public var at: String?
}

public struct Stage: Codable, Sendable {
    public var id: String
    public var name: String
    public var from: Place
    public var to: Place
    public var distanceM: Double
    public var ascentM: Double
    public var descentM: Double
    public var profile: [ProfileSample]
}

public struct Hazard: Codable, Sendable {
    public var id, category, severity, title: String
    public var stageId: String
    public var fromM, toM: Double
}

public struct Unassessed: Codable, Sendable {
    public var stageId: String
    public var fromM, toM: Double
    public var reason: String
}

public struct Evidence: Codable, Sendable {
    public struct Valid: Codable, Sendable { public var from: String?; public var until: String? }
    public var id: String
    public var kind: String
    public var status: String
    public var valid: Valid?
}

public struct Tour: Codable, Sendable {
    public var schema: String
    public var schemaVersion: String
    public var id: String
    public var title: String
    public var synthetic: Bool?
    public var timeZone: String
    public var stages: [Stage]
    public var hazards: [Hazard]
    public var unassessed: [Unassessed]
    public var evidence: [Evidence]

    public static func parse(_ data: Data) throws -> Tour {
        struct Header: Decodable { var schema: String?; var schemaVersion: String? }
        let h = try JSONDecoder().decode(Header.self, from: data)
        guard h.schema == "wander.tour", let v = h.schemaVersion, majorVersion(v) == 1 else {
            throw PackError.incompatible("\(h.schema ?? "kein Schema") \(h.schemaVersion ?? ""), diese App liest wander.tour 1.x")
        }
        let t = try JSONDecoder().decode(Tour.self, from: data)
        guard !t.stages.isEmpty, t.stages.allSatisfy({ !$0.profile.isEmpty }) else { throw PackError.incompatible("Tour ohne Etappen oder Profil") }
        return t
    }

    public var totalDistanceM: Double { stages.reduce(0) { $0 + $1.distanceM } }
}

let isoParser: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    return f
}()

func parseInstant(_ s: String?) -> Date? { s.flatMap { isoParser.date(from: $0) } }

/** Same rule as evidenceStatusAt in @wander/contracts: ok turns stale once the valid interval ended. */
public func evidenceStatus(_ e: Evidence, now: Date) -> String {
    if e.status == "ok", let until = parseInstant(e.valid?.until), until <= now { return "stale" }
    return e.status
}
