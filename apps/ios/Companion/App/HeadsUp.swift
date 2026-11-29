import CoreLocation
import WanderCore

/** The most urgent heads-up from the saved tour (WanderCore.notices), with its stretch for the map. */
struct HeadsUp: Equatable {
    var text: String
    var danger: Bool
    var lines: [MapScene.Line]
    /** how many more there are */
    var more: Int

    static func == (a: HeadsUp, b: HeadsUp) -> Bool { a.text == b.text && a.more == b.more }

    static func all(tour t: StoredTour, situation s: Situation) -> [HeadsUp] {
        let pts = t.route.points
        let list = notices(t, s)
        return list.map { n in
            let part = pts.filter { $0.km >= n.fromKm - 0.01 && $0.km <= n.toKm + 0.01 }.map(MapScene.coord)
            return HeadsUp(text: n.text, danger: n.danger, lines: [MapScene.Line(coords: part, kind: n.danger ? .danger : n.rank >= 3 ? .caution : .remaining, label: nil)],
                           more: list.count - 1)
        }
    }
}
