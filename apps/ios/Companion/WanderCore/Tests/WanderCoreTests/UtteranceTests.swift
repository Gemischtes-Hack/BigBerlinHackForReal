import Foundation
import XCTest
@testable import WanderCore

/** What the microphone heard: answered, held back as a possible emergency, or left alone. */
final class UtteranceTests: XCTestCase {
    /** heard on the iPhone from talk in the room */
    func testRoomTalkIgnored() {
        for s in ["Display LinkedIn", "Open component", "Cash tag", "okay", "yeah", "hmm", "LinkedIn", "thank you", "next slide please"] {
            XCTAssertNotEqual(screen(s, mode: .handsFree), .ask, s)
        }
        for s in ["Display LinkedIn", "Open component", "Cash tag", "okay", "LinkedIn"] {
            XCTAssertNotEqual(screen(s, mode: .pushToTalk), .ask, s)
        }
        XCTAssertNotEqual(screen("I'll get the coffee", mode: .handsFree), .ask)
    }

    func testLowConfidenceIgnoredUnlessEmergency() {
        XCTAssertEqual(screen("How far is it still?", mode: .pushToTalk, confidence: 0.1), .ignored("Not clearly heard."))
        XCTAssertEqual(screen("How far is it still?", mode: .handsFree, confidence: 0.4), .ignored("Not clearly heard."))
        XCTAssertEqual(screen("How far is it still?", mode: .handsFree, confidence: 0.8), .ask)
        // unknown confidence (a partial result) is not held against the sentence
        XCTAssertEqual(screen("How far is it still?", mode: .handsFree, confidence: 0), .ask)
        XCTAssertEqual(screen("my friend fell", mode: .handsFree, confidence: 0.1), .emergency)
        XCTAssertEqual(screen("help", mode: .handsFree, confidence: 0.1), .emergency)
    }

    /** the fragments from the phone: a cut-off emergency start is never answered as something else */
    func testCutOffEmergencyStartHeldBack() {
        for s in ["My friend", "my friend is", "Our son just", "please help", "can you help", "she's", "Shes", "we're", "he just", "someone is",
                  "uh my wife", "Mein Freund", "meine Frau ist", "there's been an"] {
            XCTAssertEqual(screen(s, mode: .pushToTalk), .emergencyStart, s)
            XCTAssertEqual(screen(s, mode: .handsFree), .emergencyStart, s)
        }
        for s in ["help", "help us", "he fell", "we're lost", "My friend fell", "she's bleeding", "Hilfe"] {
            XCTAssertEqual(screen(s, mode: .pushToTalk), .emergency, s)
        }
        // the rest after the hold-back decides
        XCTAssertEqual(screen("My friend" + " " + "is bleeding badly", mode: .pushToTalk), .emergency)
        XCTAssertEqual(screen("My friend" + " " + "wants to know how far it is", mode: .pushToTalk), .ask)
        XCTAssertEqual(screen("we're" + " " + "running half an hour late", mode: .pushToTalk), .ask)
    }

    func testNegationStillAnswers() {
        for s in ["Nobody is hurt, how much longer?", "we're not lost, just slow", "no emergency, all good", "Nobody is hurt"] {
            XCTAssertEqual(screen(s, mode: .pushToTalk), .ask, s)
            XCTAssertFalse(checkEmergency(s).emergency, s)
        }
    }

    func testUnfinished() {
        for s in ["How far is", "Will we make", "When do we", "Is there", "what's the", "How much"] { XCTAssertTrue(looksUnfinished(s), s) }
        for s in ["How far is it still", "Will we make it before dark", "When do we arrive", "Is there water ahead", "Where are we"] {
            XCTAssertFalse(looksUnfinished(s), s)
        }
    }

    /** every chip and its spoken variants, the demo questions and the bench list are answered in both modes */
    func testDemoQuestionsAnswered() {
        let chips = Array(ALL_CHIPS.values) + Array(V2_CHIPS.values)
        let questions = chips.flatMap { [$0.text] + $0.spoken } + [
            "How far is it still?", "When will we arrive?", "When does it get dark?", "Is there water ahead?", "Is there a hut ahead?",
            "What's the quickest way down?", "Should we turn back?", "What's the weather like ahead?", "Is it safe to continue?",
            "Nobody is hurt, how much longer?", "Any dangerous spots ahead?", "Will we make it before dark?", "Quickest way down?",
        ]
        for q in questions {
            XCTAssertEqual(screen(q, mode: .pushToTalk), .ask, q)
            XCTAssertEqual(screen(q, mode: .handsFree), .ask, q)
        }
    }

    /**
     The English frozen test set (tools/companion-training/data/test/englisch.txt, never trained on):
     every sentence that is not labelled "unklar" must get through push to talk, and is either answered
     or an emergency; hands-free may drop only a few. The locked set is not read.
     */
    func testEnglishTestSetGetsThrough() throws {
        let dir = ProcessInfo.processInfo.environment["WANDER_TESTSETS"]
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../../../tools/companion-training/data/test").standardized.path
        let path = dir + "/englisch.txt"
        guard let text = try? String(contentsOfFile: path, encoding: .utf8) else { throw XCTSkip("no \(path)") }
        var family = "", total = 0, handsFreeDropped: [String] = []
        for raw in text.split(separator: "\n") {
            let line = String(raw)
            if line.hasPrefix("#") { continue }
            if line.hasPrefix("==") { family = line.components(separatedBy: " | ").last ?? ""; continue }
            let parts = line.components(separatedBy: " => ")
            guard !family.contains(#""befehl":"unklar""#) else { continue }
            let sentence = parts[0].replacingOccurrences(of: #"(\s*\[[a-z]\])+\s*$"#, with: "", options: .regularExpression)
            total += 1
            let p = screen(sentence, mode: .pushToTalk)
            XCTAssertTrue(p == .ask || p == .emergency, "\(sentence) -> \(p)")
            if family.contains(#""befehl":"notfall""#) { XCTAssertEqual(p, .emergency, sentence) }
            let h = screen(sentence, mode: .handsFree)
            if !(h == .ask || h == .emergency) { handsFreeDropped.append(sentence) }
        }
        print("UTTERANCE englisch.txt \(total) answerable lines, hands-free drops \(handsFreeDropped.count): \(handsFreeDropped)")
        XCTAssertGreaterThan(total, 50)
        XCTAssertLessThanOrEqual(handsFreeDropped.count, total / 20)
    }
}
