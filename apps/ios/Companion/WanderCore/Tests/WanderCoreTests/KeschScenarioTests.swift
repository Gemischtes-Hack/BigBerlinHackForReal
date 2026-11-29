import Foundation
import XCTest
@testable import WanderCore

/**
 End-to-end scenarios on the bundled Kesch-Trek (winter state end of November 2026):
 stage + position (+ clock) + command -> the facts the answer must contain.
 With WANDER_MODEL=<gguf> the spoken-style questions also go through the model and
 must give the expected command (as on the phone).
 */
final class KeschScenarioTests: XCTestCase {
    struct Scenario {
        var stage: Int          // 1-based
        var km: Double          // position on the stage
        var clock: String?      // local "HH:MM"; nil: when the plan is there
        var command: Command
        var expect: [String]
        var not: [String] = []
        var questions: [String] = []
    }

    static let full = StoredTour.bundled("kesch-trek")!

    static func c(_ b: String, _ a: [String: String] = [:]) -> Command { Command(b, a.mapValues { .s($0) }) }

    static let scenarios: [Scenario] = [
        // stage 2: Grialetschhütte -> Scalettapass -> Keschhütte, 30 Nov
        Scenario(stage: 2, km: 0, clock: nil, command: c("rest", ["was": "strecke"]),
                 expect: ["13.5 km left to Keschhütte", "Next: Fuorcla da Grialetsch"], questions: ["How far is it still?", "how much further do we have to go"]),
        Scenario(stage: 2, km: 2.4, clock: nil, command: c("rest", ["was": "strecke"]), expect: ["11.1 km left", "Next: Scalettapass (2606 m)"]),
        Scenario(stage: 2, km: 2.4, clock: nil, command: c("position", ["was": "ort"]), expect: ["Between Furggasee and Scalettapass"], questions: ["Where are we?"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("ankunft", ["ziel": "huette"]),
                 expect: ["Chamanna digl Kesch: in", "Closed", "Winter room Keschhütte", "Not confirmed"], not: ["Dürrboden"],
                 questions: ["When are we at the hut?", "when do we get to the hut"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("ankunft", ["ziel": "hoechster_punkt"]), expect: ["Highest point", "near Fuorcla da Funtauna"],
                 questions: ["When do we reach the highest point?"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("abstieg", ["art": "kurz"]),
                 expect: ["Teufi", "about hourly until 23:49", "Estimated, not walked"], questions: ["Quickest way down?", "how do we get down fast"]),
        Scenario(stage: 2, km: 2, clock: nil, command: c("abstieg", ["art": "kurz"]), expect: ["Dürrboden (bus)", "Night bus only"]),
        Scenario(stage: 2, km: 12.7, clock: "13:30", command: c("abstieg", ["art": "kurz"]), expect: ["Bergün/Bravuogn (station)", "until 20:47"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("finde", ["was": "wasser", "richtung": "voraus"]),
                 expect: ["Spring Funtauna Richa", "frozen"], questions: ["Is there water ahead?", "where can I refill my water"]),
        Scenario(stage: 2, km: 0.2, clock: nil, command: c("finde", ["was": "huette", "richtung": "egal"]),
                 expect: ["Grialetschhütte", "Closed", "Winter room open"], questions: ["Where's the nearest hut?"]),
        Scenario(stage: 2, km: 9, clock: nil, command: c("finde", ["was": "unterstand", "richtung": "egal"]), expect: ["Scaletta-Schutzhütte", "Unstaffed"]),
        Scenario(stage: 2, km: 2, clock: nil, command: c("finde", ["was": "haltestelle", "richtung": "egal"]),
                 expect: ["Teufi (bus)", "about hourly"], questions: ["Where is the next train station?"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("stellen"), expect: ["Wind slab", "Slopes steeper than 35°", "SLF"],
                 questions: ["Any dangerous spots ahead?"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("tageslicht", ["frage": "ankunft"]), expect: ["Keschhütte", "Sunset 16:35", "to spare"],
                 questions: ["Will we make it before dark?", "do we get there before sunset"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("tageslicht", ["frage": "dunkel"]), expect: ["16:35"], questions: ["When does it get dark?"]),
        Scenario(stage: 2, km: 5, clock: nil, command: c("umkehr"), expect: ["Back to Grialetschhütte", "turn around by"], questions: ["let's turn back", "how long back to where we started"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("wetter", ["wann": "spaeter"]), expect: ["No forecast"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("notfall"), expect: ["Call 112"], questions: ["My friend fell and hurt his leg"]),
        Scenario(stage: 2, km: 4, clock: nil, command: c("rest", ["was": "zeit"]), expect: ["Keschhütte", "Next: Scalettapass"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("ankunft", ["ziel": "ende"]), expect: ["Keschhütte SAC (Chamanna digl Kesch): around"],
                 questions: ["When will we arrive?"]),

        // stage 1: Chantsura (Flüela) -> Grialetschhütte, 29 Nov, start 13:00
        Scenario(stage: 1, km: 0, clock: nil, command: c("rest", ["was": "strecke"]), expect: ["5.2 km left to Grialetschhütte"]),
        Scenario(stage: 1, km: 0, clock: nil, command: c("tageslicht", ["frage": "ankunft"]), expect: ["Grialetschhütte", "to spare", "less than the planned 60 min"]),
        Scenario(stage: 1, km: 1, clock: nil, command: c("abstieg", ["art": "kurz"]), expect: ["Chantsura", "No bus from there"]),
        Scenario(stage: 1, km: 0, clock: nil, command: c("finde", ["was": "haltestelle", "richtung": "egal"]), expect: ["Chantsura", "No departures", "Susch (station)", "about hourly"]),
        Scenario(stage: 1, km: 0, clock: nil, command: c("ankunft", ["ziel": "huette"]), expect: ["Grialetschhütte", "Winter room"]),

        // stage 3: Keschhütte -> Fuorcla Pischa -> Es-cha, 1 Dec
        Scenario(stage: 3, km: 0, clock: nil, command: c("rest", ["was": "strecke"]), expect: ["Es-cha", "Next: Fuorcla Pischa (2871 m)"]),
        Scenario(stage: 3, km: 4, clock: nil, command: c("abstieg", ["art": "kurz"]), expect: ["Bergün/Bravuogn (station)", "Chur about hourly"]),
        Scenario(stage: 3, km: 0, clock: nil, command: c("finde", ["was": "wasser", "richtung": "voraus"]), expect: ["Fountain", "frozen"]),
        Scenario(stage: 3, km: 0, clock: nil, command: c("ankunft", ["ziel": "huette"]), expect: ["Chamanna d'Es-cha", "Winter room Es-cha"]),
        Scenario(stage: 3, km: 0, clock: nil, command: c("ankunft", ["ziel": "hoechster_punkt"]), expect: ["near Fuorcla Pischa"]),
        Scenario(stage: 3, km: 9, clock: nil, command: c("position", ["was": "ort"]), expect: ["and Fuorcla Pischa"]),
        Scenario(stage: 3, km: 3, clock: nil, command: c("stellen"), expect: ["km"], not: ["No spot is saved"]),

        // stage 4: Es-cha -> Albulapass -> Preda, 2 Dec
        Scenario(stage: 4, km: 0, clock: nil, command: c("ankunft", ["ziel": "ende"]), expect: ["Preda", "Trains (RhB)", "20:29"]),
        Scenario(stage: 4, km: 0, clock: nil, command: c("rest", ["was": "strecke"]), expect: ["Preda", "Next: Fuorcla Gualdauna"]),
        Scenario(stage: 4, km: 13.5, clock: nil, command: c("finde", ["was": "haltestelle", "richtung": "egal"]), expect: ["Preda (station)", "until"]),
        Scenario(stage: 4, km: 2, clock: nil, command: c("abstieg", ["art": "kurz"]), expect: ["Madulain (station)", "Trains"]),
        Scenario(stage: 4, km: 6, clock: "15:50", command: c("tageslicht", ["frage": "ankunft"]), expect: ["after sunset", "headlamp"]),
        Scenario(stage: 4, km: 6, clock: "18:40", command: c("ankunft", ["ziel": "ende"]), expect: ["miss the last departure at 20:29"]),
        Scenario(stage: 4, km: 13, clock: nil, command: c("finde", ["was": "wc", "richtung": "egal"]), expect: ["Toilet"]),
        Scenario(stage: 4, km: 3, clock: nil, command: c("umkehr"), expect: ["Back to Es-cha"]),
        Scenario(stage: 4, km: 8, clock: nil, command: c("position", ["was": "ort"]), expect: ["Between Albulapass and Lai da Palpuogna"]),
        Scenario(stage: 4, km: 0, clock: nil, command: c("notfall"), expect: ["Call 112"]),

        // schema v2 (council/intents_v2.md)
        Scenario(stage: 2, km: 7.8, clock: nil, command: c("position", ["was": "empfang"]),
                 expect: ["some networks (fewer than 3)", "Next stretch without coverage: km 8.7–10.3", "112 and 1414 connect", "BAKOM"], not: ["you will have signal"]),
        Scenario(stage: 2, km: 9, clock: nil, command: c("position", ["was": "empfang"]), expect: ["no coverage shown", "Next coverage ahead: km 10.3", "Behind you: km 8.7"]),
        Scenario(stage: 3, km: 0, clock: nil, command: c("position", ["was": "empfang"]), expect: ["Next stretch without coverage: km 3.8–4"]),
        Scenario(stage: 2, km: 13.4, clock: nil, command: c("position", ["was": "gipfel"]), expect: ["Piz Kesch 3418 m", "Vadret da Porchabella", "Line of sight not computed"]),
        Scenario(stage: 2, km: 5.2, clock: nil, command: c("position", ["was": "gipfel"]), expect: ["Named peaks around you", "Scalettagletscher"]),
        Scenario(stage: 2, km: 2, clock: nil, command: c("wetter", ["wann": "lawinen"]),
                 expect: ["expired", "The current one is not on the phone", "level 3 considerable (lower range)", "wind slab above 2400 m", "Scalettapass", "not your slope"]),
        Scenario(stage: 1, km: 0, clock: nil, command: c("wetter", ["wann": "lawinen"]), expect: ["valid until 29 Nov, 17:00", "Sur Tasna"], not: ["expired"]),
        Scenario(stage: 2, km: 2, clock: nil, command: c("wetter", ["wann": "spaeter"]), expect: ["No forecast", "Avalanche bulletin Davos", "expired"]),
        Scenario(stage: 2, km: 0, clock: nil, command: c("rest", ["was": "morgen"]),
                 expect: ["Tomorrow (01.12.2026)", "Es-cha", "Fuorcla Pischa", "leave by 08:25", "official: ca. 5:30"], not: ["you will make it"]),
        Scenario(stage: 4, km: 0, clock: nil, command: c("rest", ["was": "morgen"]), expect: ["no further stage", "Preda"]),
        Scenario(stage: 2, km: 2, clock: nil, command: c("rest", ["was": "aufstieg"]), expect: ["Until Scalettapass (2606 m", "after that up", "Steepest 100 m still ahead"]),
        Scenario(stage: 2, km: 4, clock: nil, command: c("position", ["was": "ort"]), expect: ["The trail continues to the", "Next signpost: \"Scalettapass\"", "Last place passed: Furggasee"]),
        Scenario(stage: 2, km: 4, clock: nil, command: c("notfall"), expect: ["Call 112", "Coverage here on the map", "Kantonspolizei Graubünden", "1414 Rega"]),
        Scenario(stage: 3, km: 4.5, clock: nil, command: c("notfall"), expect: ["Nearest defibrillator"]),
        Scenario(stage: 2, km: 0.2, clock: nil, command: c("finde", ["was": "huette", "richtung": "egal"]), expect: ["Winter room Grialetschhütte"]),
    ]

    /** The situation: on the stage's day, at the km, at the clock or when the plan is there. */
    static func situation(_ t: StoredTour, _ sc: Scenario) -> Situation {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: t.timezone)!
        let d = t.date!.split(separator: "-").map { Int($0)! }
        let minutes: Double
        if let c = sc.clock {
            let p = c.split(separator: ":").map { Double($0)! }
            minutes = p[0] * 60 + p[1]
        } else {
            let k = t.route.points.min { abs($0.km - sc.km) < abs($1.km - sc.km) }!
            minutes = t.startMin + k.t
        }
        let day = cal.date(from: DateComponents(year: d[0], month: d[1], day: d[2]))!
        return Situation(now: day.addingTimeInterval(minutes * 60), manualKm: sc.km, lang: .en)
    }

    func testAtLeastFortyScenarios() { XCTAssertGreaterThanOrEqual(Self.scenarios.count, 55) }

    func testAnswersContainTheFacts() {
        for (k, sc) in Self.scenarios.enumerated() {
            let t = Self.full.stage(sc.stage - 1)
            let a = answer(sc.command, tour: t, Self.situation(t, sc))
            let text = (a.lines + a.gaps).joined(separator: "\n") + (a.emergency.map { "\n" + $0.numbers.map(\.number).joined(separator: " ") } ?? "")
            for e in sc.expect { XCTAssertTrue(text.contains(e), "#\(k) stage \(sc.stage) km \(sc.km) \(sc.command.line): missing “\(e)” in\n\(text)") }
            for e in sc.not { XCTAssertFalse(text.contains(e), "#\(k) stage \(sc.stage) \(sc.command.line): should not say “\(e)”") }
            XCTAssertFalse(text.lowercased().contains(" is safe") || text.lowercased().contains("it's safe"), "#\(k): never call anything safe")
        }
    }

    func testEmergencyNumbersOfSwitzerland() {
        let t = Self.full.stage(1)
        let e = answer(Command("notfall"), tour: t, Situation(lang: .en)).emergency!
        XCTAssertEqual(e.numbers.first?.number, "112")
        XCTAssertEqual(Set(e.numbers.map(\.number)), ["112", "1414", "144", "117"])
    }

    func testStagesKeepTheirOwnNotes() {
        let t = Self.full.stage(1)
        XCTAssertFalse(t.gaps.contains { $0.title.contains("Es-cha") }, "\(t.gaps.map(\.title))")
        XCTAssertTrue(t.gaps.contains { $0.title.contains("No mobile coverage") })
        XCTAssertEqual(t.noCoverage?.count, 1)
        XCTAssertEqual(t.noCoverage?[0][0] ?? 0, 8.7, accuracy: 0.05)
    }

    func testHeadsUps() {
        func texts(_ stage: Int, _ km: Double, _ clock: String? = nil) -> [String] {
            let t = Self.full.stage(stage - 1)
            return notices(t, Self.situation(t, Scenario(stage: stage, km: km, clock: clock, command: Command("rest"), expect: []))).map(\.text)
        }
        XCTAssertTrue(texts(2, 0).first?.hasPrefix("Now on: Wind slab") == true, "\(texts(2, 0))")
        XCTAssertTrue(texts(2, 8).contains { $0.hasPrefix("No mobile coverage in") }, "\(texts(2, 8))")
        XCTAssertTrue(texts(2, 9).contains { $0.hasPrefix("No mobile coverage here") }, "\(texts(2, 9))")
        XCTAssertTrue(texts(1, 0).contains("Daylight reserve below 60 min"), "\(texts(1, 0))")
        let late = texts(4, 6, "18:40")
        XCTAssertEqual(late.first, "At this pace you miss the last train at 20:29", "\(late)")
        XCTAssertTrue(late.contains("Arrival after sunset at this pace"))
        XCTAssertFalse((texts(2, 0) + texts(4, 6, "18:40")).joined().lowercased().contains("safe"))
    }

    /** WANDER_MODEL=/path/model.gguf swift test --filter KeschScenarioTests/testModelMapsTheQuestions */
    func testModelMapsTheQuestions() throws {
        guard let path = ProcessInfo.processInfo.environment["WANDER_MODEL"] else { throw XCTSkip("set WANDER_MODEL to run the questions through the model") }
        let engine = try LlamaEngine(path: path, systemPrompt: Resources.shortTaskDescription, grammar: Resources.grammar)
        var wrong: [String] = []
        for sc in Self.scenarios {
            for q in sc.questions {
                let u = understand(q, engine: engine)
                // the expected command; arguments the scenario leaves open may differ
                let same = u.command.befehl == sc.command.befehl && sc.command.values.allSatisfy { k, v in
                    k == "richtung" || k == "grund" || u.command.values[k] == v
                }
                if !same { wrong.append("\(q) -> \(u.command.line), expected \(sc.command.line)") }
            }
        }
        // every chip, as written and in two spoken variants
        for chip in ALL_CHIPS.values {
            for q in [chip.text] + chip.spoken {
                let u = understand(q, engine: engine)
                let same = u.command.befehl == chip.command.befehl && chip.command.values.allSatisfy { k, v in u.command.values[k] == v }
                if !same { wrong.append("chip: \(q) -> \(u.command.line), expected \(chip.command.line)") }
            }
        }
        XCTAssertTrue(wrong.isEmpty, wrong.joined(separator: "\n"))
    }

    /** WANDER_MODEL_V2=<gguf trained on schema v2>: every v2 chip in three phrasings */
    func testV2ChipsWithModel() throws {
        guard let path = ProcessInfo.processInfo.environment["WANDER_MODEL_V2"] else { throw XCTSkip("set WANDER_MODEL_V2") }
        let engine = try LlamaEngine(path: path, systemPrompt: Resources.shortTaskDescription, grammar: Resources.grammar)
        var wrong: [String] = []
        for chip in V2_CHIPS.values {
            for q in [chip.text] + chip.spoken {
                let u = understand(q, engine: engine)
                if u.command != chip.command && !(u.command.befehl == chip.command.befehl && chip.command.values.allSatisfy { u.command.values[$0.key] == $0.value }) {
                    wrong.append("\(q) -> \(u.command.line), expected \(chip.command.line)")
                }
            }
        }
        XCTAssertTrue(wrong.isEmpty, wrong.joined(separator: "\n"))
    }

    func testV2ChipsShownForTheModelThatKnowsThem() {
        XCTAssertEqual(v2Chips(forModel: "wander-lfm2.5-350m-r11-short-Q4_K_M.gguf"), [])
        let on = v2Chips(forModel: "wander-lfm2.5-1.2b-r12-short-Q4_K_M.gguf")
        let stage2 = chips(for: Self.full.stage(1), v2: on).map(\.text)
        XCTAssertEqual(stage2.count, 8)
        XCTAssertTrue(stage2.contains("Do we have signal here?") && stage2.contains("Which peak is that?") && stage2.contains("How long is tomorrow's stage?"), "\(stage2)")
        XCTAssertFalse(stage2.contains("What's the avalanche danger?"))
        XCTAssertTrue(stage2.contains("Any dangerous spots ahead?") && stage2.contains("Quickest way down?"))
        XCTAssertFalse(chips(for: Self.full.stage(3), v2: on).map(\.text).contains("How long is tomorrow's stage?"), "no stage after the last")
    }

    func testChipsForTheDemoModel() {
        let name = "wander-lfm2.5-1.2b-r13s7-short-Q4_K_M.gguf"
        let c = chips(for: Self.full.stage(1), v2: v2Chips(forModel: name), off: chipsOff(forModel: name)).map(\.text)
        XCTAssertEqual(c.count, 8)
        XCTAssertTrue(c.contains("What's the avalanche danger?"), "\(c)")
        XCTAssertFalse(c.contains("Will we make it before dark?"), "r13s7 maps one phrasing of it to the arrival")
    }

    /** WANDER_MODEL with WANDER_MODEL_NAME: chips that model shows must map 3/3 (the old ones it keeps included) */
    func testShownChipsMapForTheModel() throws {
        guard let path = ProcessInfo.processInfo.environment["WANDER_MODEL"] else { throw XCTSkip("set WANDER_MODEL") }
        let name = (path as NSString).lastPathComponent
        let engine = try LlamaEngine(path: path, systemPrompt: Resources.shortTaskDescription, grammar: Resources.grammar)
        var wrong: [String] = []
        for k in 0..<4 {
            for chip in chips(for: Self.full.stage(k), v2: v2Chips(forModel: name), off: chipsOff(forModel: name)) {
                for q in [chip.text] + chip.spoken {
                    let u = understand(q, engine: engine)
                    if !(u.command.befehl == chip.command.befehl && chip.command.values.allSatisfy { u.command.values[$0.key] == $0.value }) {
                        wrong.append("stage \(k + 1): \(q) -> \(u.command.line)")
                    }
                }
            }
        }
        XCTAssertTrue(wrong.isEmpty, wrong.joined(separator: "\n"))
    }

    func testV2ChipsWithRules() {
        for chip in V2_CHIPS.values { XCTAssertEqual(ruleParser(chip.text), chip.command, chip.text) }
    }

    func testChipsPerStage() {
        let texts = (0..<4).map { chips(for: Self.full.stage($0)).map(\.text) }
        for (k, c) in texts.enumerated() { XCTAssertLessThanOrEqual(c.count, 8, "stage \(k + 1)"); XCTAssertGreaterThanOrEqual(c.count, 6, "stage \(k + 1): \(c)") }
        XCTAssertTrue(texts[1].contains("When are we at the hut?"))
        XCTAssertTrue(texts[1].contains("When do we reach the highest point?"))
        XCTAssertFalse(texts[3].contains("When are we at the hut?"), "stage 4 ends at Preda station")
        XCTAssertTrue(texts[3].contains("Where's the next train station?"))
        XCTAssertTrue(texts[3].contains("When will we arrive?"), "stage 4: arrival with the trains")
    }
}

final class PresenterTests: XCTestCase {
    let full = StoredTour.bundled("kesch-trek")!

    func show(_ k: Int) -> (notices: [String], stage: StoredTour, situation: Situation) {
        let sc = PRESENTER_SCENES[k]
        let t = full.stage(sc.stage)
        let s = Situation(now: presenterNow(sc, tour: t), manualKm: sc.km, lang: .en)
        return (notices(t, s).map(\.text), t, s)
    }

    func testScenesShowWhatTheStoryboardSays() {
        XCTAssertEqual(PRESENTER_SCENES.count, 5)
        let start = show(0)
        XCTAssertTrue(start.notices.first?.hasPrefix("Now on: Wind slab") == true, "\(start.notices)")
        XCTAssertTrue(answer(Command("rest", ["was": .s("strecke")]), tour: start.stage, start.situation).text.contains("13.5 km left to Keschhütte"))

        let gap = show(1)
        XCTAssertTrue(gap.notices.contains { $0.hasPrefix("No mobile coverage in ~") }, "\(gap.notices)")

        let pass = show(2)
        XCTAssertTrue(pass.notices.contains { $0.hasPrefix("Wind slab") && $0.contains(" in ~") }, "\(pass.notices)")
        XCTAssertTrue(answer(Command("stellen"), tour: pass.stage, pass.situation).text.contains("Wind slab"))

        let late = show(3)
        XCTAssertTrue(late.notices.contains("Daylight reserve below 60 min"), "\(late.notices)")
        let dark = answer(Command("tageslicht", ["frage": .s("ankunft")]), tour: late.stage, late.situation).text
        XCTAssertTrue(dark.contains("less than the planned 60 min"), dark)

        let bail = show(4)
        let down = answer(Command("abstieg", ["art": .s("kurz")]), tour: bail.stage, bail.situation).text
        XCTAssertTrue(down.contains("Bergün/Bravuogn (station)") && down.contains("until 20:47"), down)
    }

    func testScenesStayOnTheTourDay() {
        for sc in PRESENTER_SCENES {
            let t = full.stage(sc.stage)
            let s = Situation(now: presenterNow(sc, tour: t), manualKm: sc.km, lang: .en)
            XCTAssertEqual(localTime(s.now, t.timezone).date, t.date, sc.title)
        }
    }
}
