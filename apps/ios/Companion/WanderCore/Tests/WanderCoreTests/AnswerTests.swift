import XCTest
@testable import WanderCore

final class AnswerTests: XCTestCase {
    let tour = StoredTour.example(now: ISO8601DateFormatter().date(from: "2026-11-29T10:30:00Z")!)
    func s(_ lang: Lang = .de) -> Situation { Situation(now: ISO8601DateFormatter().date(from: "2026-11-29T10:30:00Z")!, lang: lang) }

    func testEmergencyNeedsNothing() {
        let a = answer(Command("notfall"), tour: nil, s())
        XCTAssertEqual(a.title, "Notruf 112")
        XCTAssertEqual(a.emergency?.numbers.first?.number, "112")
        let p = Situation(now: Date(), position: Position(lat: 50.5, lon: 6.4, accuracyM: 8, at: Date()), lang: .en)
        XCTAssertTrue(answer(Command("notfall"), tour: nil, p).lines[1].contains("50.50000, 6.40000"))
    }

    func testEveryCommandAnswers() {
        for c in Candidates.all {
            let line = String(decoding: c, as: UTF8.self).replacingOccurrences(of: "#", with: "30")
            let cmd = parseCommand(line)!
            for l in [Lang.de, .en] {
                let a = answer(cmd, tour: tour, s(l))
                XCTAssertFalse(a.title.isEmpty, line)
                XCTAssertFalse(a.lines.isEmpty, line)
            }
        }
    }

    func testRestAndDaylight() {
        // start 09:00 local, 90 min in by the plan
        let r = answer(Command("rest", ["was": .s("strecke")]), tour: tour, s())
        XCTAssertTrue(r.lines[0].hasPrefix("Noch "), r.text)
        XCTAssertTrue(r.gaps.contains { $0.contains("laut Plan") })
        let d = answer(Command("tageslicht", ["frage": .s("dunkel")]), tour: tour, s())
        XCTAssertTrue(d.lines[0].contains("Sonnenuntergang um 16:"), d.text)
    }

    func testReplyEmergencyOverridesWithoutModel() {
        let r = reply(to: "Hilfe, mein Freund ist gestürzt", engine: nil, tour: tour, situation: s())
        XCTAssertTrue(r.emergency)
        XCTAssertEqual(r.message["emergency"] as? Bool, true)
        XCTAssertEqual(r.message["command"] as? String, #"{"befehl":"notfall"}"#)
        let e = reply(to: "Where is the next water?", engine: nil, tour: tour, situation: s())
        XCTAssertEqual(e.lang, .en)
        XCTAssertEqual(e.command.befehl, "finde")
    }

    func testStageIsATourOfItsOwn() {
        var t = StoredTour.zermatt()
        t.stages = [
            .init(id: "s1", name: "Zermatt → Furi", startName: "Zermatt", endName: "Furi", fromKm: 0, toKm: 3.003, date: "2026-10-10", startMin: 480, startT: 0, sun: nil),
            .init(id: "s2", name: "Furi → Hermetje", startName: "Furi", endName: "Hermetje", fromKm: 3.003, toKm: 4.323, date: "2026-10-11", startMin: 540, startT: nil, sun: nil),
        ]
        let st = t.stage(1)
        XCTAssertEqual(st.route.distanceKm, 1.32, accuracy: 0.01)
        XCTAssertEqual(st.route.points.first?.km, 0)
        XCTAssertEqual(st.route.points.first?.t, 0)
        XCTAssertEqual(st.endName, "Hermetje")
        XCTAssertEqual(st.hazards.map(\.id), ["hazard-icing"])
        XCTAssertEqual(st.weather?.runs[0].samples.count, st.route.points.count)
        let s = Situation(now: ISO8601DateFormatter().date(from: "2026-10-11T07:10:00Z")!, lang: .en)
        let a = answer(Command("rest", ["was": .s("strecke")]), tour: st, s)
        XCTAssertTrue(a.lines[0].hasSuffix("left to Hermetje."), a.text)
    }
}
