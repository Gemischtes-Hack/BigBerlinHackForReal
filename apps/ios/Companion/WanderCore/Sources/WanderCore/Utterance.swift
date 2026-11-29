import Foundation

// What the microphone heard, before anything is answered. The emergency rules come first and
// always win; then a sentence that stops on the start of an emergency ("my friend", "help")
// is held back instead of being answered as something else; then talk in the room that is no
// question for the trail ("display LinkedIn", "cash tag") is left alone.

public enum VoiceMode: Sendable {
    /** tap or hold the mic button: someone meant to ask */
    case pushToTalk
    /** listens again after every answer: hears the room too, so stricter */
    case handsFree
}

public enum Screened: Equatable, Sendable {
    /** emergency words, not negated: the emergency answer */
    case emergency
    /** ends on the start of an emergency sentence: offer 112 and keep listening for the rest */
    case emergencyStart
    /** a question or request for the companion */
    case ask
    /** not answered; the reason is shown */
    case ignored(String)
}

private let EMERGENCY_START: [Re] = [
    // "my friend", "our son is", "the kid just"
    #"\b(my|our|the) (friend|friends|partner|wife|husband|son|daughter|kid|kids|child|children|dad|mum|mom|father|mother|brother|sister|buddy|group|girlfriend|boyfriend|mate|colleague|guide)( (is|has|just|got|cant|isnt|was|seems|looks|went|started|wont|doesnt|fell|slipped))?$"#,
    // "help", "please help", "help us"
    #"\bhelp( me| us| him| her)?$"#,
    #"\b(hilfe|notfall|emergency|sos)$"#,
    // German: "mein Freund", "meine Frau ist"
    #"\b(mein|meine|unser|unsere) (freund|freundin|partner|partnerin|frau|mann|kind|sohn|tochter|bruder|schwester|vater|mutter|begleiter|begleiterin|gruppe)( (ist|hat|kann))?$"#,
].map(Re.init)

/** Short openings that only count when they are nearly all that was said ("she's", "we're", "he just"). */
private let EMERGENCY_START_SHORT = Re(#"^((oh|um|uh|hey|please|quick|quickly|i think) )?(he|she|they|someone|somebody|hes|shes|theyre|were|we are|we have|weve|im|i am|ive|i have|theres|there is|theres been|there has been|er|sie|wir sind|ich bin)( (is|are|has|have|just|got|been|cant|isnt|was|seems|looks|went|started|wont|doesnt|a|an|someone|somebody|ist|hat))?$"#)

/** True when the text stops on how an emergency sentence starts, and the rules alone find none yet. */
public func endsLikeEmergencyStart(_ text: String) -> Bool {
    let s = normalize(text)
    guard !s.isEmpty else { return false }
    if EMERGENCY_START.contains(where: { $0.test(s) }) { return true }
    return s.split(separator: " ").count <= 5 && EMERGENCY_START_SHORT.test(s)
}

/** Words a sentence does not end on: the speaker paused, the question is not done ("how far is", "will we make"). */
private let DANGLING = Set("""
is are was were am be been the a an to of for at in on into onto from with and or but so my our your his her their this that these those \
we i you he she they hes shes were im theyre can could will would should shall do does did has have had make get go how what whats where \
wheres when which who why if than about before after until till near next very really just um uh like any much many there our
""".split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))

/** The last word leaves the sentence open; the listener then waits longer before it sends. */
public func looksUnfinished(_ text: String) -> Bool {
    let words = normalize(text).split(separator: " ").map(String.init)
    guard let last = words.last else { return false }
    // "where are we", "how far is it", "is she": a pronoun after the verb ends the question
    if words.count > 1, ["we", "i", "you", "he", "she", "they"].contains(last), ["are", "is", "am", "were", "was"].contains(words[words.count - 2]) {
        return false
    }
    return DANGLING.contains(last)
}

/** Question words and openings of a request. */
private let ASK = Set("""
how what whats where wheres when whens which who why is are can could should shall will would do does did have has any anything \
tell show find take give read repeat say lets let need want wie was wo wann wohin welche welcher gibt kann koennen sollen schaffen
""".split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))

/** Words of the trail, the tour and the body: a sentence with one of them is for the companion. */
private let TRAIL = Set("""
far long left still distance km kilometre kilometres kilometer kilometers mile miles metre metres meter meters minute minutes min hour hours \
time late later behind ahead early earlier faster slower schedule plan planned timing break rest stop lunch pause snack \
down back turn turning return around up top summit peak peaks pass highest climb climbing descent ascent altitude height elevation \
hut huts cabin refuge shelter winter room dinner sleep night bed water fountain spring stream fill bottle food eat drink \
weather rain raining snow snowing storm wind windy thunder lightning fog foggy cloud clouds forecast cold warm temperature \
avalanche avalanches slope slopes slf bulletin danger dangerous safe safety risk tricky exposed section sections steep ice icy \
dark darkness sunset sunrise daylight light tonight tomorrow morning today evening stage stages arrive arrival reach make get \
train trains bus station stop lift cable gondola village town lake lakes river glacier mountain mountains valley ridge \
trail trails path route way ways signpost sign direction north south east west lost wrong off \
signal reception network bars coverage phone call 112 position where here location map \
walk walking hike hiking go going continue keep end finish start started tour \
head heading descend abort toilet nearby knackered \
knee ankle blister blisters tired exhausted hurts hurt pain legs cramp help hurting injured fell fall bleeding emergency \
shortest quickest fastest easiest nearest closest next \
weit noch lange dunkel wasser huette wetter runter zurueck gipfel zug pause
""".split(whereSeparator: { $0 == " " || $0 == "\n" }).map(String.init))

/** Too common in talk around the table to count alone when hands-free. */
private let GENERIC = Set("make get go going keep start started end finish up down off back around time today call phone light here where tour way ways walk left still long stop sign next start".split(separator: " ").map(String.init))

private let PRONOUN = Set("we us our were im i my me ive weve".split(separator: " ").map(String.init))

/**
 Something to answer: a question word first, or a word of the trail. Push to talk also takes
 "we"/"I" sentences, since someone pressed the button; hands-free needs three words or more.
 */
public func looksLikeRequest(_ text: String, mode: VoiceMode) -> Bool {
    let words = normalize(text).split(separator: " ").map(String.init)
    guard let first = words.first else { return false }
    let trail = words.contains { TRAIL.contains($0) }
    let asks = ASK.contains(first) || (words.count > 1 && ASK.contains(words[1]) && ["so", "and", "ok", "okay", "hey", "um", "uh", "but", "well"].contains(first))
    switch mode {
    case .pushToTalk:
        if words.count == 1 { return trail }
        return trail || asks || words.contains { PRONOUN.contains($0) }
    case .handsFree:
        let strong = words.contains { TRAIL.contains($0) && !GENERIC.contains($0) }
        // "when's sunset": two words do when they ask about the trail
        return words.count >= 3 ? asks || strong : words.count == 2 && asks && strong
    }
}

/**
 The order for a sentence from the microphone. `confidence`: the speech recognizer's mean
 segment confidence for a final result (0...1), nil when unknown (a partial result).
 */
public func screen(_ text: String, mode: VoiceMode, confidence: Float? = nil) -> Screened {
    if checkEmergency(text).emergency { return .emergency }
    if endsLikeEmergencyStart(text) { return .emergencyStart }
    let words = normalize(text).split(separator: " ")
    if words.isEmpty { return .ignored("Nothing understood.") }
    if let c = confidence, c > 0, c < (mode == .handsFree ? 0.5 : 0.3) { return .ignored("Not clearly heard.") }
    if !looksLikeRequest(text, mode: mode) {
        return .ignored(words.count < (mode == .handsFree ? 3 : 2) ? "Too short for a question." : "That did not sound like a question for the tour.")
    }
    return .ask
}
