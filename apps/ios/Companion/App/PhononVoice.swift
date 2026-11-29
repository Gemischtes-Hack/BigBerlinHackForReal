import AVFoundation
import PhononTTS

/**
 Gradium Phonon (phonon-31m-en, Apache 2.0) on the Neural Engine. The Core ML bundle is copied
 into the app as "Phonon" by scripts/copy-model.sh; on the first start it is compiled for the
 phone once (about 10 s), later starts take under a second. Audio plays as it is generated.
 */
@MainActor
final class PhononVoice: Voice {
    enum State: Equatable { case idle, preparing(compiling: Bool), ready, failed(String) }

    private(set) var state: State = .idle
    var name: String { "Phonon 31m (\(voiceName))" }
    var ready: Bool { state == .ready }

    private let voiceName: String
    private var tts: Phonon?
    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: Phonon.sampleRate, channels: 1)!
    private var playback: Task<Void, Never>?

    init(voice: String = "default") {
        voiceName = voice
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)
    }

    static var bundled: URL? { Bundle.main.url(forResource: "Phonon", withExtension: nil) }

    func prepare() async throws {
        guard tts == nil, let src = Self.bundled else { return }
        let t0 = Date()
        let dir = try await Task.detached(priority: .userInitiated) { try PhononModels.install(bundled: src) }.value
        state = .preparing(compiling: Phonon.needsCompiling(dir))
        do {
            let t = try await Phonon.load(models: dir, language: .english)
            if t.voices.contains(voiceName) { try await t.setVoice(voiceName) }
            // the first utterance after loading is slower; get it out of the way
            _ = try? await t.synthesize("Ready.")
            tts = t
            state = .ready
            print(String(format: "wander phonon ready in %.1f s", Date().timeIntervalSince(t0)))
        } catch {
            state = .failed("\(error)")
            throw error
        }
    }

    func speak(_ text: String, onStart: @escaping () -> Void) {
        guard let tts else { return }
        stop()
        do {
            // the listener may have changed the session since; the engine stops then
            if !engine.isRunning { try engine.start() }
        } catch {
            print("wander phonon audio: \(error)")
            return
        }
        node.play()
        let node = self.node, format = self.format, turn = self.turn
        let mine = turn.next()
        let started = Flag()
        playback = Task.detached(priority: .userInitiated) {
            _ = try? await tts.speak(text) { chunk in
                // a stopped answer can still deliver a chunk or two; drop them
                guard turn.is(mine), !chunk.isEmpty, let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(chunk.count)) else { return }
                buf.frameLength = AVAudioFrameCount(chunk.count)
                chunk.withUnsafeBufferPointer { buf.floatChannelData![0].update(from: $0.baseAddress!, count: chunk.count) }
                node.scheduleBuffer(buf)
                if !started.on {
                    started.on = true
                    Task { @MainActor in onStart() }
                }
            }
        }
    }

    func stop() {
        _ = turn.next()
        playback?.cancel()
        playback = nil
        node.stop()
    }

    private let turn = Turn()
}

/** Which answer may play; bumped by every speak and stop. */
private final class Turn: @unchecked Sendable {
    private let lock = NSLock()
    private var n = 0
    func next() -> Int { lock.lock(); defer { lock.unlock() }; n += 1; return n }
    func `is`(_ k: Int) -> Bool { lock.lock(); defer { lock.unlock() }; return n == k }
}

/** Phonon once it is ready, the iOS voice until then or if it fails. */
@MainActor
final class BestVoice: Voice {
    let phonon = PhononVoice()
    let system = SystemVoice()
    private var current: Voice { phonon.ready ? phonon : system }

    var name: String { current.name }
    var state: String {
        switch phonon.state {
        case .idle: return PhononVoice.bundled == nil ? "Phonon not in this build" : "Phonon waiting"
        case .preparing(let compiling): return compiling ? "Phonon: first start, compiling for this phone …" : "Phonon loading …"
        case .ready: return "Phonon ready"
        case .failed(let e): return "Phonon failed: \(e)"
        }
    }

    func prepare() async { try? await phonon.prepare() }
    func speak(_ text: String, onStart: @escaping () -> Void) { current.speak(text, onStart: onStart) }
    func stop() { phonon.stop(); system.stop() }
}

private final class Flag: @unchecked Sendable { var on = false }
