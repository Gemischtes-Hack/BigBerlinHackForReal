import Foundation

/**
 Scenes for the live demo and the video, along the Kesch-Trek stage 2 (Grialetschhütte ->
 Scalettapass -> Keschhütte, planned for Mon 30 Nov 2026). A scene only sets the position
 and the demo clock; the presenter then asks by voice. Hidden for normal use (long press
 on the stage title, or launch with -presenter). KeschScenarioTests checks what each shows.
 */
public struct PresenterScene: Sendable {
    public var title: String
    /** what the scene is for, for the storyboard */
    public var shows: String
    /** stage, 0-based */
    public var stage: Int
    public var km: Double
    /** local time, minutes after midnight */
    public var clockMin: Double
}

public let PRESENTER_SCENES: [PresenterScene] = [
    PresenterScene(title: "1 Start", shows: "Grialetschhütte 08:00: closed hut, winter room, wind slab banner, 13.5 km to Keschhütte",
                   stage: 1, km: 0, clockMin: 8 * 60),
    PresenterScene(title: "2 Before no signal", shows: "km 7.8: banner \"No mobile coverage in ~25 min (km 8.7–10.3)\"",
                   stage: 1, km: 7.8, clockMin: 11 * 60 + 15),
    PresenterScene(title: "3 Below the pass", shows: "km 3.6 below Scalettapass: wind slab stretch ahead, \"Any dangerous spots ahead?\"",
                   stage: 1, km: 3.6, clockMin: 9 * 60 + 40),
    PresenterScene(title: "4 Late", shows: "km 11.0 at 15:00: arrival 16:15, only 20 min before sunset; \"Will we make it before dark?\"",
                   stage: 1, km: 11.0, clockMin: 15 * 60),
    PresenterScene(title: "5 Bail out", shows: "km 12.7 at 13:30: \"Quickest way down?\" names Bergün station, trains to Chur until 20:47",
                   stage: 1, km: 12.7, clockMin: 13 * 60 + 30),
]

/** The scene's moment as an instant: the stage's day in the tour's time zone, at the scene's clock. */
public func presenterNow(_ scene: PresenterScene, tour t: StoredTour) -> Date {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: t.timezone) ?? .current
    let d = (t.date ?? "2026-11-30").split(separator: "-").compactMap { Int($0) }
    let day = cal.date(from: DateComponents(year: d[0], month: d[1], day: d[2])) ?? Date()
    return day.addingTimeInterval(scene.clockMin * 60)
}
