import AVFoundation
import Speech

/**
 Tap to speak: Apple speech recognition on the iPhone only (no server), en-US.
 Stops by itself after a short silence, or when stop() is called.
 */
@MainActor
final class Listener: ObservableObject {
    enum State { case idle, listening, finishing }

    struct Heard {
        let text: String
        /** stop (silence or tap) to the final text */
        let finalMs: Double
        /** when the stop happened, for the total */
        let stoppedAt: UInt64
        /** the final result came in; false: the last partial text was used */
        let final: Bool
    }

    @Published private(set) var state: State = .idle
    @Published private(set) var partial = ""
    @Published private(set) var problem: String?
    @Published private(set) var level: Float = 0

    /** quiet this long after the last word ends the question */
    var silence: TimeInterval = 0.9

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private let audio = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var timer: Timer?
    private var startedAt = Date()
    private var lastWord = Date()
    private var lastLoud = Date()
    /** background level, followed slowly; speech is well above it */
    private var floor: Float = 0
    private var heardVoice = false
    private var stoppedAt: UInt64 = 0
    private var done: ((Heard) -> Void)?

    var onDevice: Bool { recognizer?.supportsOnDeviceRecognition == true }

    /** Asks for microphone and speech permission once; true when both are given. */
    func authorize() async -> Bool {
        let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) } }
        guard speech == .authorized else { problem = "Speech recognition is not allowed. Settings → Wander → Speech Recognition."; return false }
        guard await AVAudioApplication.requestRecordPermission() else { problem = "The microphone is not allowed. Settings → Wander → Microphone."; return false }
        guard let r = recognizer, r.supportsOnDeviceRecognition else {
            problem = "On-device English speech is not installed. Settings → General → Keyboard → Dictation, add English (US)."
            return false
        }
        problem = nil
        return true
    }

    func start(_ done: @escaping (Heard) -> Void) {
        guard state == .idle, let recognizer else { return }
        problem = nil
        partial = ""
        self.done = done
        do {
            let session = AVAudioSession.sharedInstance()
            // one category for listening and the spoken answer, so nothing switches in between
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)

            let req = SFSpeechAudioBufferRecognitionRequest()
            req.requiresOnDeviceRecognition = true
            req.shouldReportPartialResults = true
            req.taskHint = .search
            req.addsPunctuation = false
            req.contextualStrings = ["Zermatt", "Schwarzsee", "Furi", "Hermetje", "hut", "way down", "turn back", "112"]
            request = req

            let input = audio.inputNode
            let format = input.outputFormat(forBus: 0)
            input.removeTap(onBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buf, _ in
                req.append(buf)
                let rms = Listener.rms(buf)
                Task { @MainActor in self?.heardLevel(rms) }
            }
            audio.prepare()
            try audio.start()

            task = recognizer.recognitionTask(with: req) { [weak self] result, error in
                let text = result?.bestTranscription.formattedString
                let isFinal = result?.isFinal ?? false
                Task { @MainActor in self?.update(text, isFinal: isFinal, error: error) }
            }
        } catch {
            problem = "Microphone could not start: \(error.localizedDescription)"
            teardown()
            return
        }
        startedAt = Date()
        lastWord = Date()
        lastLoud = Date()
        floor = 0
        heardVoice = false
        state = .listening
        timer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }

    /** The button: stop listening and use what was said. */
    func stop() {
        guard state == .listening else { return }
        if partial.isEmpty { cancel(); return }
        finish()
    }

    func cancel() {
        task?.cancel()
        teardown()
        done = nil
        state = .idle
    }

    private func tick() {
        guard state == .listening else { return }
        let now = Date()
        if partial.isEmpty {
            if now.timeIntervalSince(startedAt) > (ProcessInfo.processInfo.arguments.contains("-handsfree") ? 3600 : 7) { problem = "Nothing heard. Tap and ask again."; cancel() }
            return
        }
        // the text lags behind the audio, so a pause between partial results alone is not the end:
        // also wait until the microphone level has been back at the background level for a while
        let quietWords = now.timeIntervalSince(lastWord), quietAudio = now.timeIntervalSince(lastLoud)
        let done = heardVoice ? quietWords > silence && quietAudio > silence : quietWords > silence * 1.6
        if done || now.timeIntervalSince(startedAt) > 12 { finish() }
    }

    private func finish() {
        stoppedAt = DispatchTime.now().uptimeNanoseconds
        state = .finishing
        timer?.invalidate()
        audio.stop()
        audio.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        // the final text usually follows within a few hundred ms; do not wait forever
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in self?.deliver(final: false) }
    }

    private func update(_ text: String?, isFinal: Bool, error: Error?) {
        if let text, !text.isEmpty, text != partial {
            // the final result sometimes drops a word the partial text already had
            if !(isFinal && text.count < partial.count && partial.hasPrefix(text)) { partial = text }
            lastWord = Date()
        }
        if isFinal { deliver(final: true); return }
        if error != nil {
            if state == .finishing || (state == .listening && !partial.isEmpty) { deliver(final: false) } else if state == .listening {
                problem = "Nothing understood. Tap and ask again."
                cancel()
            }
        }
    }

    private func deliver(final: Bool) {
        guard let done, state != .idle else { return }
        if state == .listening { finish() }
        self.done = nil
        let ms = Double(DispatchTime.now().uptimeNanoseconds - stoppedAt) / 1e6
        let text = partial.trimmingCharacters(in: .whitespacesAndNewlines)
        task?.cancel()
        teardown()
        state = .idle
        if text.isEmpty { problem = "Nothing understood. Tap and ask again."; return }
        done(Heard(text: text, finalMs: ms, stoppedAt: stoppedAt, final: final))
    }

    private func heardLevel(_ rms: Float) {
        level = rms
        if floor == 0 { floor = rms; return }
        if rms > max(0.003, floor * 2.5) {
            lastLoud = Date()
            heardVoice = true
        } else {
            floor = floor * 0.95 + rms * 0.05
        }
    }

    private func teardown() {
        timer?.invalidate()
        timer = nil
        if audio.isRunning { audio.stop() }
        audio.inputNode.removeTap(onBus: 0)
        request = nil
        task = nil
        level = 0
    }

    nonisolated static func rms(_ buf: AVAudioPCMBuffer) -> Float {
        guard let ch = buf.floatChannelData?[0], buf.frameLength > 0 else { return 0 }
        var sum: Float = 0
        for i in 0..<Int(buf.frameLength) { sum += ch[i] * ch[i] }
        return (sum / Float(buf.frameLength)).squareRoot()
    }
}
