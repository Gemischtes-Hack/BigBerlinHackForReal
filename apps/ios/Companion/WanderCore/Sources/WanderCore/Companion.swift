import Foundation

// Sentence -> command -> answer. The emergency rules run first and always win;
// on an emergency the model is skipped. Without a model, or when it gives no
// valid command, the keyword rules answer.

public struct Reply: Sendable {
    public var command: Command
    public var answer: Answer
    public var lang: Lang
    public var source: String  // "modell" | "regeln"
    /** what the model said, as is */
    public var raw: String?
    /** the model proposed something else, but emergency words were found */
    public var overridden: Command?
    public var note: String?
    public var totalMs: Double
    public var generation: Generation?
    public var emergency: Bool { command.befehl == "notfall" }

    /** The WatchConnectivity reply. */
    public var message: [String: Any] {
        ["command": command.line, "answer": answer.text, "title": answer.title, "lines": answer.lines, "gaps": answer.gaps,
         "lang": lang.rawValue, "emergency": emergency, "source": source, "ms": Int(totalMs.rounded())]
    }
}

public enum Resources {
    static func text(_ name: String, _ ext: String) -> String {
        let url = Bundle.module.url(forResource: name, withExtension: ext, subdirectory: "Resources")!
        return try! String(contentsOf: url, encoding: .utf8)
    }
    /** Trained system prompt (TASK_DESCRIPTION), synced by scripts/sync-prompt.sh. */
    public static var taskDescription: String { text("task_description", "txt") }
    public static var shortTaskDescription: String { text("short_task_description", "txt") }
    public static var grammar: String { text("command", "gbnf") }
    public static var promptSource: String { text("prompt_source", "txt").trimmingCharacters(in: .whitespacesAndNewlines) }
}

/**
 "wir haben uns nicht verlaufen", "no one is hurt": the model says notfall, but every emergency word
 the rules found is negated, so the negation wins and the rules answer. A real emergency next to a
 negation ("niemand ist verletzt aber er atmet nicht") never gets here: the rules already called it.
 */
public func negationWins(_ model: Command, _ emergency: EmergencyCheck) -> Bool {
    model.befehl == "notfall" && !emergency.emergency && !emergency.negated.isEmpty
}

private let DAYLIGHT_WORDS = Re(#"\b(dark|darkness|sunset|sundown|nightfall|daylight|before night|dunkel\w*|finster|sonnenuntergang|tageslicht)\b"#)
private let DAYLIGHT_ARRIVAL = Re(#"\b(before|by) (it gets |its |it is |the )?(dark|darkness|sunset|sundown|nightfall|night)\b|\bin (the )?daylight\b|\b(make it|get there|arrive|reach|be there|be back|get back|be down)\b.*\b(dark|sunset|sundown|night)\b|\bvor (der )?dunkelheit\b|\bvor sonnenuntergang\b|\bbevor?s? (es )?dunkel|\bim hellen\b|\bbei tageslicht\b"#)
/** another question that only mentions the dark: left to the model */
private let DAYLIGHT_OTHER = Re(#"\b(way down|get down|descend|descent|bail out|abort|quickest|fastest|shortest|turn back|turn around|go back|weather|forecast|rain|storm|avalanche|hut|water|train|bus|station|headlamp|torch|runter|abstieg|umkehr|zurueck|wetter|huette|wasser|zug|stirnlampe)\b"#)

/**
 "are we gonna make it before sunset": the 1.2B r13s7 sends this to the arrival. A question with a
 daylight word (dark, sunset, daylight, before night) and no other subject goes to the daylight
 answer before the model: "before dark" and "make it ... sunset" ask about arriving in daylight.
 */
public func daylightFirst(_ sentence: String) -> Command? {
    let s = normalize(sentence)
    guard DAYLIGHT_WORDS.test(s), !DAYLIGHT_OTHER.test(s) else { return nil }
    return Command("tageslicht", ["frage": .s(DAYLIGHT_ARRIVAL.test(s) ? "ankunft" : "dunkel")])
}

public func understand(_ sentence: String, engine: LlamaEngine?, lang: Lang? = nil) -> (command: Command, source: String, raw: String?, overridden: Command?, note: String?, gen: Generation?) {
    let emergency = checkEmergency(sentence)
    if emergency.emergency { return (Command("notfall"), "regeln", nil, nil, "Notfallwörter erkannt: \(emergency.hits.joined(separator: ", "))", nil) }
    if let d = daylightFirst(sentence) { return (d, "regeln", nil, nil, "Daylight words, fixed rules.", nil) }
    guard let engine else { return (ruleParser(sentence), "regeln", nil, nil, "Kein Sprachmodell, feste Regeln.", nil) }
    do {
        let g = try engine.generate(sentence)
        guard let c = parseCommand(g.text) else { return (ruleParser(sentence), "regeln", g.text, nil, "Modell gab keinen gültigen Befehl, feste Regeln.", g) }
        if negationWins(c, emergency) { return (ruleParser(sentence), "regeln", g.text, nil, "Notfallwort verneint, feste Regeln.", g) }
        return (c, "modell", g.text, nil, nil, g)
    } catch {
        return (ruleParser(sentence), "regeln", nil, nil, "Modell fehlgeschlagen, feste Regeln.", nil)
    }
}

public func reply(to sentence: String, engine: LlamaEngine?, tour: StoredTour?, situation: Situation, lang: Lang? = nil) -> Reply {
    let t0 = DispatchTime.now().uptimeNanoseconds
    let l = lang ?? detectLang(sentence)
    let u = understand(sentence, engine: engine)
    var s = situation
    s.lang = l
    let a = answer(u.command, tour: tour, s)
    return Reply(command: u.command, answer: a, lang: l, source: u.source, raw: u.raw, overridden: u.overridden, note: u.note,
                 totalMs: Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6, generation: u.gen)
}
