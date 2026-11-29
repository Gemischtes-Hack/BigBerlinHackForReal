import Foundation
import WanderCore

// Quick check on the Mac:  swift run wander-cli [--model path.gguf] [--zermatt] [--en] "Wie weit ist es noch?" ...
// Without sentences it reads one per line from stdin.

var args = Array(CommandLine.arguments.dropFirst())
var engine: LlamaEngine?
func flag(_ f: String) -> Bool { defer { args.removeAll { $0 == f } }; return args.contains(f) }
let zermatt = flag("--zermatt"), english = flag("--en")
if let i = args.firstIndex(of: "--model"), i + 1 < args.count {
    let short = args.contains("--short")
    args.removeAll { $0 == "--short" }
    engine = try LlamaEngine(path: args[i + 1], systemPrompt: short ? Resources.shortTaskDescription : Resources.taskDescription, grammar: Resources.grammar)
    print("model \(engine!.name): load \(Int(engine!.loadMs)) ms, warm-up \(Int(engine!.warmupMs)) ms, prefix \(engine!.prefixTokens) tokens")
    args.removeSubrange(i...i + 1)
    if let g = args.firstIndex(of: "--grammar") { engine!.useGrammar = true; args.remove(at: g) }
}
let sentences = args.isEmpty ? (readLine(strippingNewline: true).map { first in [first] + Array(sequence(state: ()) { _ in readLine() }) } ?? []) : args
// WANDER_NOW=2026-11-29T10:30:00Z pins the clock, for comparing with the web answers
let clock = ProcessInfo.processInfo.environment["WANDER_NOW"].flatMap { ISO8601DateFormatter().date(from: $0) } ?? Date()
// --zermatt, or WANDER_TOUR=kesch-trek WANDER_STAGE=1: answers on the (stage) day,
// WANDER_MIN minutes after the planned start (default 150)
let env = ProcessInfo.processInfo.environment
let named = env["WANDER_TOUR"].flatMap(StoredTour.bundled).map { $0.stage(Int(env["WANDER_STAGE"] ?? "0") ?? 0) }
let tour = named ?? (zermatt ? StoredTour.zermatt() : StoredTour.example(now: clock))
func start(_ t: StoredTour) -> Date {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: t.timezone)!
    let d = t.date!.split(separator: "-").map { Int($0)! }
    return cal.date(from: DateComponents(year: d[0], month: d[1], day: d[2], hour: Int(t.startMin) / 60, minute: Int(t.startMin) % 60))!
}
let now = named != nil || zermatt ? start(tour).addingTimeInterval(60 * (Double(env["WANDER_MIN"] ?? "150") ?? 150)) : clock
for s in sentences where !s.isEmpty {
    let r = reply(to: s, engine: engine, tour: tour, situation: Situation(now: now), lang: english ? .en : nil)
    let g = r.generation.map { String(format: " first %.0f ms, %d tok, prefill %d tok", $0.firstTokenMs, $0.tokens, $0.prefillTokens) } ?? ""
    print(String(format: "%@\t%@\t%@\t%.0f ms%@", s, r.command.line, r.source, r.totalMs, g))
    if ProcessInfo.processInfo.environment["ANSWER"] != nil { print("  " + (r.answer.lines + r.answer.gaps.map { "| " + $0 }).joined(separator: "\n  ")) }
}
engine = nil
