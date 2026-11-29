import Foundation
import XCTest
@testable import WanderCore

/** Daylight words go to the daylight answer before the model (the 1.2B r13s7 sent "before sunset" to the arrival). */
final class DaylightTests: XCTestCase {
    let arrival = Command("tageslicht", ["frage": .s("ankunft")])
    let dark = Command("tageslicht", ["frage": .s("dunkel")])

    func testDaylightBeforeTheModel() {
        for s in ["are we gonna make it before sunset", "Will we make it before dark?", "do we get there before it gets dark",
                  "will we be back by nightfall", "can we still make it before night", "Will we reach the end before it gets dark?",
                  "Schaffen wir es vor der Dunkelheit?", "Sind wir vor Sonnenuntergang unten?"] {
            XCTAssertEqual(understand(s, engine: nil).command, arrival, s)
        }
        for s in ["When does it get dark?", "when's sunset", "how much daylight do we have left", "what time is sunset today",
                  "I'm tired and also when does it get dark?", "Wann wird es dunkel?"] {
            XCTAssertEqual(understand(s, engine: nil).command, dark, s)
        }
    }

    func testOtherQuestionsAndEmergenciesKeepTheirWay() {
        for s in ["Quickest way down before dark?", "should we turn back before sunset", "when are we at the hut, before dark?",
                  "what's the weather at sunset", "How far is it still?", "When will we arrive?"] {
            XCTAssertNil(daylightFirst(s), s)
        }
        XCTAssertEqual(understand("He collapsed and has chest pain, when does it get dark?", engine: nil).command.befehl, "notfall")
        XCTAssertEqual(understand("my friend fell, we won't make it before dark", engine: nil).command.befehl, "notfall")
    }

    /** every line of the frozen test sets the daylight rule takes must be labelled with that daylight question */
    func testTestSetsAgree() throws {
        let dir = ProcessInfo.processInfo.environment["WANDER_TESTSETS"]
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../../../tools/companion-training/data/test").standardized.path
        var taken = 0
        for f in ["englisch.txt", "entwicklung.txt", "mensch.txt"] {
            guard let text = try? String(contentsOfFile: dir + "/" + f, encoding: .utf8) else { throw XCTSkip("no test sets in \(dir)") }
            var family = ""
            for raw in text.split(separator: "\n") {
                let line = String(raw)
                if line.hasPrefix("#") { continue }
                if line.hasPrefix("==") { family = line.components(separatedBy: " | ").last ?? ""; continue }
                let parts = line.components(separatedBy: " => ")
                let sentence = parts[0].replacingOccurrences(of: #"(\s*\[[a-z]\])+\s*$"#, with: "", options: .regularExpression)
                guard !isEmergency(sentence), let d = daylightFirst(sentence) else { continue }
                taken += 1
                var label = family
                if parts.count > 1 {
                    let tail = parts.last!
                    if tail.hasPrefix("{") { label = tail } else if let m = tail.range(of: #"frage=\w+"#, options: .regularExpression) {
                        label = family.replacingOccurrences(of: #""frage":"\w+""#, with: "\"frage\":\"\(tail[m].dropFirst(6))\"", options: .regularExpression)
                    }
                }
                let want = d == arrival ? "ankunft" : "dunkel"
                XCTAssertTrue(label.contains(#""befehl":"tageslicht""#) && label.contains("\"frage\":\"\(want)\""), "\(f): \(sentence) -> \(want), label \(label)")
            }
        }
        XCTAssertGreaterThanOrEqual(taken, 8)
    }
}
