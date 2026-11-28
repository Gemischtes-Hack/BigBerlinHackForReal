import Foundation
import WanderFieldCore

// `wander-field-check --selftest`: acceptance checks that run with the Command Line Tools
// alone (no XCTest or swift-testing there). Exit code 1 on the first failed group.

func selfTest(packDir: URL) -> Bool {
    var failed = 0
    func expect(_ ok: Bool, _ what: String) { print((ok ? "pass " : "FAIL ") + what); if !ok { failed += 1 } }
    let now = ISO8601DateFormatter().date(from: "2026-10-10T08:00:00Z")!
    guard let pack = try? loadPack(directory: packDir) else { print("FAIL pack does not load"); return false }
    let tour = pack.tour
    expect(tour.id == "example-zermatt-schwarzsee" && tour.stages.count == 3 && pack.overlayFeatures == 11, "shared example pack loads and verifies")

    // tampered byte → SHA-256 rejection
    let fm = FileManager.default
    let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: dir) }
    for f in ["manifest.json", "tour.json", "route.geojson"] { try? fm.copyItem(at: packDir.appendingPathComponent(f), to: dir.appendingPathComponent(f)) }
    if var data = try? Data(contentsOf: dir.appendingPathComponent("route.geojson")) {
        data[10] = data[10] == 0x20 ? 0x09 : 0x20
        try? data.write(to: dir.appendingPathComponent("route.geojson"))
    }
    do { _ = try loadPack(directory: dir); expect(false, "tampered asset rejected") }
    catch { expect((error as? PackError) == .wrongHash("route.geojson"), "tampered asset rejected (\(error))") }

    // incompatible major version (variants fixture)
    let variant = packDir.appendingPathComponent("../variants/tour.incompatible-version.json").standardized
    if let data = try? Data(contentsOf: variant) {
        do { _ = try Tour.parse(data); expect(false, "future major version rejected") }
        catch { if case PackError.incompatible = error { expect(true, "future major version rejected (\(error))") } else { expect(false, "future major version rejected for the wrong reason: \(error)") } }
    }

    expect(reply(to: "Wie weit ist es noch, mein Freund ist gestürzt", tour: tour, fix: nil, now: now).intent == .emergency, "emergency wins over distance question")
    expect(reply(to: "Hilfe", tour: tour, fix: nil, now: now).lines[0].contains("112"), "emergency answer names 112")
    expect(intent(of: "Zum Glück ist keiner verletzt, wie weit noch?") == .remainingDistance, "negated injury is not an emergency")
    expect(intent(of: "Hab das Notfallset dabei") == .unclear, "Notfallset is not an emergency")

    let fix = Fix(lon: 7.724128, lat: 46.000309, at: now) // stage 2 profile sample at 500 m
    let a = reply(to: "Wie weit ist es noch?", tour: tour, fix: fix, now: now)
    expect(a.title == "Noch 3,3 km", "remaining distance 820 m + 2468 m (\(a.title))")
    expect(a.lines.contains { $0.contains("Ausgesetzte Passage") }, "hazard ahead listed")
    expect(a.gaps.contains { $0.contains("nicht geprüft") }, "unassessed stage 3 weather visible")

    let old = Fix(lon: fix.lon, lat: fix.lat, at: now.addingTimeInterval(-25 * 60))
    expect(reply(to: "how far", tour: tour, fix: old, now: now).gaps.contains { $0.contains("25 min alt") }, "stale fix age visible")
    let denied = reply(to: "Wie weit noch?", tour: tour, fix: fix, now: now, locationAllowed: false)
    expect(denied.gaps.contains { $0.contains("Standortfreigabe fehlt") } && denied.title.hasPrefix("Gesamte Tour"), "missing location permission visible")

    let later = ISO8601DateFormatter().date(from: "2026-11-28T10:00:00Z")!
    expect(reply(to: "Wie weit noch?", tour: tour, fix: Fix(lon: fix.lon, lat: fix.lat, at: later), now: later).gaps.contains { $0.contains("veraltet") }, "expired forecast reads veraltet")
    print(failed == 0 ? "selftest: all passed" : "selftest: \(failed) failed")
    return failed == 0
}
