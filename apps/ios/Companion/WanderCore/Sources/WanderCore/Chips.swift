import Foundation

/**
 The question chips under the answer. Only questions the companion model maps reliably:
 each chip and two spoken variants must give the chip's command (KeschScenarioTests with
 WANDER_MODEL). Which ones show depends on the stage: no hut chip when the stage ends at a
 station, no water chip where none is saved.
 */
public struct Chip: Sendable {
    public var text: String
    public var command: Command
    /** other ways to say it, for the test */
    public var spoken: [String]
}

private func cmd(_ b: String, _ a: [String: String] = [:]) -> Command { Command(b, a.mapValues { .s($0) }) }

public let ALL_CHIPS: [String: Chip] = [
    "far": Chip(text: "How far is it still?", command: cmd("rest", ["was": "strecke"]), spoken: ["how much further is it", "uh how far do we still have to walk"]),
    "hut": Chip(text: "When are we at the hut?", command: cmd("ankunft", ["ziel": "huette"]), spoken: ["when do we get to the hut", "how long until we reach the hut tonight"]),
    "dark": Chip(text: "Will we make it before dark?", command: cmd("tageslicht", ["frage": "ankunft"]), spoken: ["do we get there before it gets dark", "are we gonna make it before sunset"]),
    "sunset": Chip(text: "When does it get dark?", command: cmd("tageslicht", ["frage": "dunkel"]), spoken: ["when's sunset", "how much daylight do we have left"]),
    "down": Chip(text: "Quickest way down?", command: cmd("abstieg", ["art": "kurz"]), spoken: ["how do we get down fast", "what's the fastest way off the mountain"]),
    "train": Chip(text: "Where's the next train station?", command: cmd("finde", ["was": "haltestelle"]), spoken: ["where can we catch a train", "is there a bus stop nearby"]),
    "water": Chip(text: "Is there water ahead?", command: cmd("finde", ["was": "wasser"]), spoken: ["where can I fill up my bottle", "any water on the way"]),
    "spots": Chip(text: "Any dangerous spots ahead?", command: cmd("stellen"), spoken: ["are there any tricky sections coming up", "anything dangerous coming up"]),
    "back": Chip(text: "How long back to where we started?", command: cmd("umkehr"), spoken: ["let's turn back", "we want to turn around"]),
    "arrive": Chip(text: "When will we arrive?", command: cmd("ankunft", ["ziel": "ende"]), spoken: ["what time do we get there", "when do we arrive at the end"]),
    "where": Chip(text: "Where are we?", command: cmd("position", ["was": "ort"]), spoken: ["where are we right now", "what's our position"]),
    "top": Chip(text: "When do we reach the highest point?", command: cmd("ankunft", ["ziel": "hoechster_punkt"]), spoken: ["how long to the top", "when are we at the highest point"]),
]

/**
 Chips for the schema v2 values. Shown only once a model trained on v2 maps all three
 phrasings (KeschScenarioTests with WANDER_MODEL_V2); until then the rules answer them.
 */
public let V2_CHIPS: [String: Chip] = [
    "signal": Chip(text: "Do we have signal here?", command: cmd("position", ["was": "empfang"]), spoken: ["uh no bars at all when do we get network again", "is there any reception up at the pass"]),
    "peak": Chip(text: "Which peak is that?", command: cmd("position", ["was": "gipfel"]), spoken: ["what's that big mountain over there", "what mountains can we see from here"]),
    "avalanche": Chip(text: "What's the avalanche danger?", command: cmd("wetter", ["wann": "lawinen"]), spoken: ["what does the SLF say about the slopes", "is the avalanche forecast still current"]),
    "tomorrow": Chip(text: "How long is tomorrow's stage?", command: cmd("rest", ["was": "morgen"]), spoken: ["when should we start in the morning", "how much climbing is there tomorrow"]),
]
/**
 Which v2 chips each model maps in all three phrasings (testV2ChipsWithModel), by GGUF name
 prefix. A model not listed shows none of them.
 1.2B r12: "what does the SLF say about the slopes" -> stellen, so no avalanche chip yet.
 */
public let V2_CHIPS_BY_MODEL: [String: Set<String>] = [
    "wander-lfm2.5-1.2b-r12": ["signal", "peak", "tomorrow"],
    "wander-lfm2.5-1.2b-r13s7": ["signal", "peak", "tomorrow", "avalanche"],
]

/**
 Older chips a model does not map in all three phrasings; they are left out for it.
 1.2B r13s7: "are we gonna make it before sunset" -> ankunft·ende.
 */
public let CHIPS_OFF_BY_MODEL: [String: Set<String>] = [
    "wander-lfm2.5-1.2b-r13s7": ["dark"],
]

public func chipsOff(forModel name: String?) -> Set<String> {
    guard let name else { return [] }
    return CHIPS_OFF_BY_MODEL.first { name.hasPrefix($0.key) }?.value ?? []
}

public func v2Chips(forModel name: String?) -> Set<String> {
    guard let name else { return [] }
    return V2_CHIPS_BY_MODEL.first { name.hasPrefix($0.key) }?.value ?? []
}

/** Up to 8 chips for this tour or stage; `v2` are the v2 chips the bundled model maps reliably. */
public func chips(for t: StoredTour, v2: Set<String> = [], off: Set<String> = []) -> [Chip] {
    let pts = t.route.points
    let end = pts[pts.count - 1].km
    let pois = t.pois ?? []
    let hutAtEnd = pois.contains { $0.kind == "hut" && abs($0.km - end) < 0.3 && $0.offRouteM < 300 }
    let water = pois.contains { $0.kind == "water" }
    let stations = pois.contains { $0.kind == "stop" && $0.lastMin != nil }
    // a pass on the way is worth its own chip (the answer names it)
    let pass = (t.landmarks ?? []).contains { $0.kind == "pass" } || (pts.map(\.ele).max() ?? 0) - max(pts[0].ele, pts[pts.count - 1].ele) > 80
    // a stage ending at a station: the arrival answer names the trains
    var keys = ["far", hutAtEnd ? "hut" : "arrive", pass ? "top" : "where", "dark", "down"]
    keys += [stations ? "train" : "back", water ? "water" : "where", "spots"]
    if !v2.isEmpty {
        // on this trek reception, the peaks and tomorrow matter more than water and the highest point
        var extra: [String] = []
        if v2.contains("avalanche"), t.avalanche != nil { extra.append("avalanche") }
        if v2.contains("signal"), t.coverage != nil { extra.append("signal") }
        if v2.contains("peak"), t.sights != nil { extra.append("peak") }
        if v2.contains("tomorrow"), t.nextStage != nil { extra.append("tomorrow") }
        let core = ["far", hutAtEnd ? "hut" : "arrive", "down", "spots"]
        let rest = [stations ? "train" : "back", "dark", pass ? "top" : "where", water ? "water" : "where"]
        keys = core + extra + rest
    }
    // what the model does not map reliably is left out; the next useful one takes its place
    keys = keys.filter { !off.contains($0) } + ["sunset", "where", "back", "water", "top"].filter { !off.contains($0) }
    var seen = Set<String>()
    return keys.filter { seen.insert($0).inserted }.prefix(8).compactMap { ALL_CHIPS[$0] ?? V2_CHIPS[$0] }
}
