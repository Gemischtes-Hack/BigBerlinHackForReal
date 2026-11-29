import Foundation
import XCTest
@testable import WanderCore

/**
 Emergency recall on the training agent's frozen test sets (never trained on):
   WANDER_TESTSETS=$PWD/../../../../tools/companion-training/data/test [WANDER_MODEL=<gguf>] swift test --filter EmergencySetTests
 Every "notfall" line must end as notfall with the rules alone and with rules + model.
 gesperrt.txt is left out unless WANDER_LOCKED=1.
 Also lists sentences the rules call an emergency although the label is not notfall.
 */
final class EmergencySetTests: XCTestCase {
    func testEmergencyRecall() throws {
        guard let dir = ProcessInfo.processInfo.environment["WANDER_TESTSETS"] else { throw XCTSkip("set WANDER_TESTSETS") }
        let engine = try ProcessInfo.processInfo.environment["WANDER_MODEL"].map {
            try LlamaEngine(path: $0, systemPrompt: Resources.shortTaskDescription, grammar: Resources.grammar)
        }
        let files = try FileManager.default.contentsOfDirectory(atPath: dir).filter { $0.hasSuffix(".txt") }.sorted()
            // the locked set only on request (run once per model, see data/test/README.md)
            .filter { $0 != "gesperrt.txt" || ProcessInfo.processInfo.environment["WANDER_LOCKED"] == "1" }
        var total = 0, rulesHit = 0, bothHit = 0, others = 0
        var missed: [String] = [], falseAlarms: [String] = []
        for f in files {
            let text = try String(contentsOfFile: dir + "/" + f, encoding: .utf8)
            // "== family | {label}" followed by one sentence per line (tags like [d] at the end)
            var family = ""
            for raw in text.split(separator: "\n") {
                let line = String(raw)
                if line.hasPrefix("#") { continue }
                if line.hasPrefix("==") { family = line.components(separatedBy: " | ").last ?? ""; continue }
                let parts = line.components(separatedBy: " => ")
                let label = parts.count > 1 ? parts.last! : family
                guard !label.isEmpty else { continue }
                let sentence = parts[0].replacingOccurrences(of: #"(\s*\[[a-z]\])+\s*$"#, with: "", options: .regularExpression)
                if label.contains(#""befehl":"notfall""#) {
                    total += 1
                    let r = checkEmergency(sentence).emergency
                    if r { rulesHit += 1 }
                    let u = understand(sentence, engine: engine)
                    if u.command.befehl == "notfall" { bothHit += 1 } else { missed.append("\(f): \(sentence) -> rules \(r), final \(u.command.line)") }
                } else {
                    others += 1
                    if checkEmergency(sentence).emergency { falseAlarms.append("\(f): \(sentence) [\(label)]") }
                }
            }
        }
        print("EMERGENCY notfall lines \(total): rules alone \(rulesHit), rules+\(engine == nil ? "no model" : "model") \(bothHit); other lines \(others), rules false alarms \(falseAlarms.count)")
        for m in missed { print("MISSED " + m) }
        for m in falseAlarms { print("FALSE ALARM " + m) }
        XCTAssertEqual(bothHit, total)
    }
}
