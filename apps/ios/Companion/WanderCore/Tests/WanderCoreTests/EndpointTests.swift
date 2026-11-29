import XCTest
@testable import WanderCore

/** When the listener stops (Listener.tick runs this every 50 ms). */
final class EndpointTests: XCTestCase {
    private func at(_ text: String, elapsed: TimeInterval, quiet: TimeInterval = 0, voice: Bool = true,
                    holding: Bool = false, handsFree: Bool = false) -> EndpointDecision {
        endpoint(EndpointInput(text: text, elapsed: elapsed, quietWords: quiet, quietAudio: quiet, heardVoice: voice, holding: holding, handsFree: handsFree))
    }

    /** the path the phone left the app on: tap, say nothing, 7 s */
    func testNoSpeechTimeout() {
        XCTAssertEqual(at("", elapsed: 6.9, quiet: 6.9, voice: false), .listen)
        XCTAssertEqual(at("", elapsed: 7.1, quiet: 7.1, voice: false), .giveUp)
        XCTAssertEqual(at("   ", elapsed: 7.1, quiet: 7.1, voice: false), .giveUp, "only blanks is nothing")
        // a noise lifted the level but no word came: still nothing to answer
        XCTAssertEqual(at("", elapsed: 7.1, quiet: 0.2, voice: true), .giveUp)
        // hands-free waits for the room to ask; a held button waits for the release
        XCTAssertEqual(at("", elapsed: 600, quiet: 600, voice: false, handsFree: true), .listen)
        XCTAssertEqual(at("", elapsed: 20, quiet: 20, voice: false, holding: true), .listen)
        var longer = EndpointInput(text: "", elapsed: 9, quietWords: 9, quietAudio: 9, heardVoice: false)
        longer.firstWordTimeout = 10
        XCTAssertEqual(endpoint(longer), .listen, "after a cut-off emergency start it waits 10 s for the rest")
    }

    func testTrailingSilence() {
        XCTAssertEqual(at("how far is it still", elapsed: 3, quiet: 1.1), .listen)
        XCTAssertEqual(at("how far is it still", elapsed: 3, quiet: 1.3), .finish)
        // the words stopped but the microphone is still loud: not yet
        XCTAssertEqual(endpoint(EndpointInput(text: "how far is it still", elapsed: 3, quietWords: 2, quietAudio: 0.3, heardVoice: true)), .listen)
    }

    func testUnfinishedSentenceGetsMoreTime() {
        for t in ["how far is", "will we make", "my friend"] {
            XCTAssertEqual(at(t, elapsed: 3, quiet: 1.5), .listen, t)
            XCTAssertEqual(at(t, elapsed: 4, quiet: 2.3), .finish, t)
        }
        XCTAssertEqual(at("water", elapsed: 3, quiet: 1.5), .listen, "one word waits longer")
    }

    func testLimits() {
        XCTAssertEqual(at("and then we went up there and it was", elapsed: 15.1, quiet: 0), .finish)
        XCTAssertEqual(at("how far", elapsed: 30.1, quiet: 0, holding: true), .finish)
        XCTAssertEqual(at("how far is it", elapsed: 29, quiet: 5, holding: true), .listen, "held: silence does not end it")
    }
}
