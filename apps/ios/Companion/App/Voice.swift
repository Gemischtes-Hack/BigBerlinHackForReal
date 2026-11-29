import AVFoundation
import WanderCore

/** Speaks an answer on the phone. onStart: the moment the first audio plays. */
@MainActor
protocol Voice: AnyObject {
    var name: String { get }
    func speak(_ text: String, onStart: @escaping () -> Void)
    func stop()
}

/** The built-in iOS voice, offline with an installed English voice. */
@MainActor
final class SystemVoice: NSObject, Voice, AVSpeechSynthesizerDelegate {
    private let synth = AVSpeechSynthesizer()
    private let voice: AVSpeechSynthesisVoice?
    private var onStart: (() -> Void)?

    override init() {
        let en = AVSpeechSynthesisVoice.speechVoices().filter { $0.language == "en-US" }
        voice = en.first { $0.quality == .premium } ?? en.first { $0.quality == .enhanced } ?? AVSpeechSynthesisVoice(language: "en-US")
        super.init()
        synth.delegate = self
        synth.usesApplicationAudioSession = true
    }

    var name: String { "iOS voice (\(voice?.name ?? "default")\(voice?.quality == .premium ? ", premium" : voice?.quality == .enhanced ? ", enhanced" : ""))" }

    func speak(_ text: String, onStart: @escaping () -> Void) {
        stop()
        self.onStart = onStart
        // one utterance per sentence, with a short breath in between
        let sentences = text.components(separatedBy: ". ").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        for s in sentences {
            let u = AVSpeechUtterance(string: s)
            u.voice = voice
            u.rate = 0.48
            u.postUtteranceDelay = 0.15
            synth.speak(u)
        }
    }

    func stop() {
        onStart = nil
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        Task { @MainActor in
            self.onStart?()
            self.onStart = nil
        }
    }
}

/** What is read aloud: the first lines of the answer, written for the ear. */
func spoken(_ r: Reply) -> String {
    if r.emergency { return "Call one one two now. " + (r.answer.lines.dropFirst().first.map(forEar) ?? "") }
    let lines = r.answer.lines.prefix(r.command.befehl == "unklar" ? 1 : 2)
    return lines.map(forEar).joined(separator: " ")
}

func forEar(_ s: String) -> String {
    var t = s
    let rules: [(String, String)] = [
        (#"\s*\((source|Quelle):[^)]*\)"#, ""),
        (#"\((caution|danger)[^)]*\)"#, ", $1"),
        (#"km (\d+(?:\.\d+)?)–(\d+(?:\.\d+)?)"#, "kilometre $1 to $2"),
        (#"(\d+) h (\d+) min"#, "$1 hours $2 minutes"),
        (#"\b1 h\b"#, "1 hour"),
        (#"(\d+) h\b"#, "$1 hours"),
        (#"\b1 min\b"#, "1 minute"),
        (#"(\d+) min\b"#, "$1 minutes"),
        (#"km/h"#, "kilometres per hour"),
        (#"mm/h"#, "millimetres per hour"),
        (#"(\d) km\b"#, "$1 kilometres"),
        (#"(\d) m\b"#, "$1 metres"),
        (#"°C"#, " degrees"),
        (#"(\d)–(\d)"#, "$1 to $2"),
        (#"→"#, " to "),
        (#"\(example\)"#, ""),
        (#"\s+"#, " "),
    ]
    for (p, r) in rules { t = t.replacingOccurrences(of: p, with: r, options: .regularExpression) }
    return t.trimmingCharacters(in: .whitespaces)
}
