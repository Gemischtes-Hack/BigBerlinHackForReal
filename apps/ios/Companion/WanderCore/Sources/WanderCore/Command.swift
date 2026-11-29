import Foundation

// The 13 commands, as in tools/companion-training/src/schema.ts. The model (or the rules)
// maps one sentence to exactly one of them.

public enum Lang: String, Codable, Sendable { case de, en }

public enum Value: Equatable, Sendable {
    case s(String), i(Int), null
    static func opt(_ n: Int?) -> Value { n.map(Value.i) ?? .null }
    var string: String? { if case .s(let x) = self { return x }; return nil }
    var int: Int? { if case .i(let x) = self { return x }; return nil }
}

public struct Command: Equatable, Sendable {
    public let befehl: String
    public let values: [String: Value]
    public init(_ befehl: String, _ values: [String: Value] = [:]) {
        self.befehl = befehl
        self.values = values
    }
    public subscript(_ k: String) -> String? { values[k]?.string }
    public func int(_ k: String) -> Int? { values[k]?.int }

    /** One line of JSON, keys in fixed order, so equal commands are equal text. */
    public var line: String {
        var parts = [#""befehl":"\#(befehl)""#]
        for f in Schema.fields[befehl] ?? [] {
            switch values[f] ?? .null {
            case .s(let x): parts.append(#""\#(f)":"\#(x)""#)
            case .i(let n): parts.append(#""\#(f)":\#(n)"#)
            case .null: parts.append(#""\#(f)":null"#)
            }
        }
        return "{" + parts.joined(separator: ",") + "}"
    }
}

enum Schema {
    static let order = ["verspaetung", "pause", "abstieg", "umkehr", "tageslicht", "finde", "ankunft", "rest", "position", "wetter", "stellen", "notfall", "unklar"]
    static let fields: [String: [String]] = [
        "verspaetung": ["minuten", "richtung"], "pause": ["minuten"], "abstieg": ["grund", "art"], "umkehr": [],
        "tageslicht": ["frage"], "finde": ["was", "richtung"], "ankunft": ["ziel"], "rest": ["was"],
        "position": ["was"], "wetter": ["wann"], "stellen": [], "notfall": [], "unklar": ["grund"],
    ]
    /** allowed values per command and field; nil = minutes (1...1440 or null) */
    static let values: [String: [String: (values: [String]?, nullable: Bool)]] = [
        "verspaetung": ["minuten": (nil, true), "richtung": (["spaeter", "frueher"], false)],
        "pause": ["minuten": (nil, true)],
        "abstieg": ["grund": (["schmerz", "muede", "wetter", "zeit"], true), "art": (["kurz", "sanft"], false)],
        "tageslicht": ["frage": (["dunkel", "hell", "ankunft"], false)],
        "finde": ["was": (["wasser", "huette", "einkehr", "unterstand", "haltestelle", "wc"], false), "richtung": (["egal", "voraus", "zurueck"], false)],
        "ankunft": ["ziel": (["ende", "hoechster_punkt", "huette"], false)],
        "rest": ["was": (["strecke", "zeit", "aufstieg", "abstieg", "morgen"], false)],
        "position": ["was": (["ort", "hoehe", "empfang", "gipfel"], false)],
        "wetter": ["wann": (["jetzt", "spaeter", "hoechster_punkt", "ende", "lawinen"], false)],
        "unklar": ["grund": (["unverstaendlich", "ausserhalb", "beurteilung"], false)],
    ]
}

private func firstObject(_ text: String) -> Any?? {
    guard let start = text.firstIndex(of: "{") else { return .none }
    var end = text[start...].firstIndex(of: "}")
    while let e = end {
        if let data = String(text[start...e]).data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) {
            return .some(obj)
        }
        end = text[text.index(after: e)...].firstIndex(of: "}")
    }
    return .none
}

/**
 Reads a model answer. Anything that is not one valid command is nil, and the
 caller falls back to the rules. An emergency is never dropped over its form.
 */
public func parseCommand(_ text: String) -> Command? {
    let clean = text.replacingOccurrences(of: #"<think>[\s\S]*?</think>"#, with: "", options: .regularExpression)
    let found = firstObject(clean)
    let raw = found.flatMap { $0 } as? [String: Any]
    if raw?["befehl"] as? String == "notfall" { return Command("notfall") }
    if found == nil, clean.range(of: #""befehl"\s*:\s*"notfall""#, options: .regularExpression) != nil { return Command("notfall") }
    guard let raw, let name = raw["befehl"] as? String, let fields = Schema.fields[name] else { return nil }
    guard Set(raw.keys) == Set(["befehl"] + fields) else { return nil }
    var out: [String: Value] = [:]
    for f in fields {
        let spec = Schema.values[name]![f]!
        let v = raw[f]
        if v is NSNull {
            guard spec.nullable else { return nil }
            out[f] = .null
        } else if let allowed = spec.values {
            guard let s = v as? String, allowed.contains(s) else { return nil }
            out[f] = .s(s)
        } else {
            guard let n = v as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID(), n.doubleValue == n.doubleValue.rounded(), (1...1440).contains(n.intValue) else { return nil }
            out[f] = .i(n.intValue)
        }
    }
    return Command(name, out)
}
