import Foundation
import WanderFieldCore

// Mac check without Xcode:
//   swift run wander-field-check [--pack DIR] [--at LON,LAT] [--fix-age-min N] [--now ISO] [--no-location] "Wie weit ist es noch?" ...
// Default pack: the shared example in packages/contracts/fixtures/zermatt-schwarzsee.

var args = Array(CommandLine.arguments.dropFirst())
func take(_ flag: String) -> String? {
    guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
    defer { args.removeSubrange(i...i + 1) }
    return args[i + 1]
}
let here = URL(fileURLWithPath: #filePath)
let defaultPack = here.deletingLastPathComponent().appendingPathComponent("../../../../../packages/contracts/fixtures/zermatt-schwarzsee").standardized
let packDir = take("--pack").map { URL(fileURLWithPath: $0) } ?? defaultPack
let now = take("--now").flatMap { ISO8601DateFormatter().date(from: $0) } ?? Date()
let ageMin = take("--fix-age-min").flatMap(Double.init) ?? 0
let fix: Fix? = take("--at").flatMap { s in
    let p = s.split(separator: ",").compactMap { Double($0) }
    return p.count == 2 ? Fix(lon: p[0], lat: p[1], accuracyM: 10, at: now.addingTimeInterval(-ageMin * 60)) : nil
}
let locationAllowed = !args.contains("--no-location")
args.removeAll { $0 == "--no-location" }

if args.contains("--selftest") { exit(selfTest(packDir: packDir) ? 0 : 1) }

do {
    let pack = try loadPack(directory: packDir)
    print("pack \(pack.manifest.packId) v\(pack.manifest.packVersion): \(pack.manifest.assets.count) assets verified (bytes + SHA-256, offline use permitted)")
    print("tour \(pack.tour.id) \(pack.tour.schemaVersion): \(pack.tour.stages.count) stages, \(pack.tour.hazards.count) hazards, overlay \(pack.overlayFeatures) features")
    for s in args {
        let t0 = Date()
        let a = reply(to: s, tour: pack.tour, fix: fix, now: now, locationAllowed: locationAllowed)
        print("\n> \(s)   [\(a.intent.rawValue), \(String(format: "%.1f", Date().timeIntervalSince(t0) * 1000)) ms]\n\(a.text)")
    }
} catch {
    print("FAIL: \(error)")
    exit(1)
}
