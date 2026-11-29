import Foundation

// When the listener stops: the decision on every tick, kept apart from the audio so it can be tested.

public enum EndpointDecision: Equatable, Sendable {
    /** keep listening */
    case listen
    /** the question is done: wait for the final text, then answer */
    case finish
    /** nothing was said in time: stop without an answer */
    case giveUp
}

public struct EndpointInput: Sendable {
    /** the partial text so far */
    public var text: String
    /** since listening started */
    public var elapsed: TimeInterval
    /** since the text last changed */
    public var quietWords: TimeInterval
    /** since the microphone level was last above the background */
    public var quietAudio: TimeInterval
    /** the level went clearly above the background at least once */
    public var heardVoice: Bool
    /** the mic button is held */
    public var holding: Bool
    public var handsFree: Bool
    public var firstWordTimeout: TimeInterval = 7
    public var silence: TimeInterval = 1.2
    public var silenceUnfinished: TimeInterval = 2.2
    public var maxLength: TimeInterval = 15
    public var maxHold: TimeInterval = 30

    public init(text: String, elapsed: TimeInterval, quietWords: TimeInterval, quietAudio: TimeInterval, heardVoice: Bool,
                holding: Bool = false, handsFree: Bool = false) {
        self.text = text
        self.elapsed = elapsed
        self.quietWords = quietWords
        self.quietAudio = quietAudio
        self.heardVoice = heardVoice
        self.holding = holding
        self.handsFree = handsFree
    }
}

/**
 Held: only the release (or the hold limit) ends it. No word yet: give up after the first-word
 timeout (never hands-free). Otherwise finish after the trailing silence, longer when the sentence
 is not done ("how far is", "my friend") or is one word. The text lags behind the audio, so with
 voice heard the microphone must be quiet that long too.
 */
public func endpoint(_ i: EndpointInput) -> EndpointDecision {
    if i.holding { return i.elapsed > i.maxHold ? .finish : .listen }
    let text = i.text.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty {
        if i.handsFree { return .listen }
        return i.elapsed > i.firstWordTimeout ? .giveUp : .listen
    }
    if i.elapsed > i.maxLength { return .finish }
    let open = looksUnfinished(text) || endsLikeEmergencyStart(text) || text.split(separator: " ").count < 2
    let need = open ? i.silenceUnfinished : i.silence
    let done = i.heardVoice ? i.quietWords > need && i.quietAudio > need : i.quietWords > need * 1.5
    return done ? .finish : .listen
}
