import AVFoundation
import Combine
import CoreLocation
import Foundation
import Network
import UIKit
import WanderCore

/** The voice demo is English; typed German questions still get German answers. */
let uiLang: Lang = .en
func L(_ de: String, _ en: String) -> String { uiLang == .de ? de : en }

struct Entry: Identifiable {
    let id = UUID()
    let question: String
    var reply: Reply
    let fromWatch: Bool
    var spoken = false
    /** stop of listening to the final text */
    var sttMs: Double?
    /** stop of listening (or the tap) to the first audio */
    var firstAudioMs: Double?
    var voice: String?
}

@MainActor
final class CompanionModel: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var status = L("Begleiter wird vorbereitet …", "Preparing the companion …")
    @Published var modelInfo: String?
    @Published var entries: [Entry] = []
    @Published var busy = false
    @Published var useLocation = false { didSet { useLocation ? startLocation() : location.stopUpdatingLocation() } }
    @Published var position: Position?
    /** demo scrubber or set by hand: the position on the route in km; wins over GPS */
    @Published var manualKm: Double? { didSet { refresh() } }
    @Published var watchState = "–"
    @Published var emergencyShown = false { didSet { if !emergencyShown { resumeListening() } } }
    /** what the map shows for the last answer */
    @Published var scene: MapScene!
    @Published var speakAnswers = true
    /** no network path at all (airplane mode); only read, the app never connects */
    @Published var offlineNow = false
    private let path = NWPathMonitor()

    /** the demo tour bundled with the app: the Kesch-Trek if present, else the shared example */
    @Published private(set) var fullTour = StoredTour.bundled("kesch-trek") ?? StoredTour.zermatt()
    /** the tours bundled with the app, for the switch under "More details" */
    let bundledTours: [StoredTour] = [StoredTour.bundled("kesch-trek"), StoredTour.zermatt()].compactMap { $0 }

    func use(_ t: StoredTour) {
        guard t.id != fullTour.id else { return }
        fullTour = t
        entries = []
        stageIndex = t.stages == nil ? 0 : min(1, t.stages!.count - 1)
    }
    /** the stage answered for; the whole tour for a day tour */
    @Published private(set) var tour: StoredTour
    @Published var stageIndex = StoredTour.bundled("kesch-trek") == nil ? 0 : 1 {
        didSet {
            tour = fullTour.stage(stageIndex)
            launched = Date()
            clockBase = nil
            presenterScene = nil
            manualKm = nil
            refresh()
        }
    }
    let listener = Listener()
    let voice = BestVoice()
    @Published var voiceStatus = ""
    /** the demo runs on the tour (stage) day from the planned start (a day tour: 75 min in), then real time */
    private var launched = Date()
    /** a presenter scene's clock; runs on from there */
    private var clockBase: Date?
    var now: Date {
        if let b = clockBase { return b.addingTimeInterval(Date().timeIntervalSince(launched)) }
        return plannedStart(tour).addingTimeInterval((fullTour.stages == nil ? 75 * 60 : 60) + Date().timeIntervalSince(launched))
    }

    /** hidden presenter bar for the live demo: long press on the stage title, or launch with -presenter */
    @Published var presenter = ProcessInfo.processInfo.arguments.contains("-presenter")
    @Published var presenterScene: Int?

    /**
     Off by default: push to talk (tap, or hold). On, for the presenter: listens again after every
     answer, so it also hears the room; what it hears is screened more strictly. Launch with -handsfree.
     */
    @Published var handsFree = ProcessInfo.processInfo.arguments.contains("-handsfree") {
        didSet {
            guard handsFree != oldValue else { return }
            listener.handsFree = handsFree
            if handsFree, listener.state == .idle, !busy { talk() }
            if !handsFree, listener.state == .listening { listener.cancel() }
        }
    }
    private var idleWatch: AnyCancellable?

    /** Hands-free: back to listening when nothing else is going on. Push to talk: the mic is simply ready again. */
    func resumeListening() {
        guard handsFree, listener.state == .idle, !busy, !emergencyShown else { return }
        talk()
    }
    /** what was heard but not answered, and why; shown under the mic button */
    @Published var voiceNote: String?
    /** a sentence cut off on an emergency start ("My friend"): "Did you mean: emergency?" with 112, still listening */
    @Published var emergencyPrompt: String?

    /** Jumps to a demo scene: stage, position and clock; the answer card starts empty. */
    func play(_ k: Int) {
        guard PRESENTER_SCENES.indices.contains(k), let st = fullTour.stages, st.indices.contains(PRESENTER_SCENES[k].stage) else { return }
        let sc = PRESENTER_SCENES[k]
        if stageIndex != sc.stage { stageIndex = sc.stage }
        clockBase = presenterNow(sc, tour: tour)
        launched = Date()
        entries = []
        headsUpIndex = 0
        presenterScene = k
        manualKm = sc.km
    }
    override init() {
        let first = StoredTour.bundled("kesch-trek") ?? StoredTour.zermatt()
        tour = first.stage(first.stages == nil ? 0 : 1)
        super.init()
        listener.handsFree = handsFree
        // hands-free never stays deaf: whenever listening ends (an answer, nothing heard, a recognizer error), it starts again
        idleWatch = listener.$state.removeDuplicates().filter { $0 == .idle }.sink { [weak self] _ in
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(1.6))
                self?.resumeListening()
            }
        }
        scene = MapScene.overview(tour: tour, situation: situation)
    }

    /** After the position moved: the last answer again for the new spot (rules only, no model). */
    func refresh() {
        guard let e = entries.first else { scene = MapScene.overview(tour: tour, situation: situation); return }
        var s = situation
        s.lang = e.reply.lang
        var r = e.reply
        r.answer = WanderCore.answer(r.command, tour: tour, s)
        entries[0].reply = r
        scene = MapScene.build(r, tour: tour, situation: s)
    }

    /** Shows a heads-up's stretch on the map. */
    func show(_ h: HeadsUp) {
        var sc = MapScene.overview(tour: tour, situation: situation)
        sc.lines += h.lines
        sc.fit = h.lines.flatMap(\.coords) + [sc.here]
        sc.profile = false
        sc.headline = h.text
        scene = sc
    }

    /** which heads-up the banner shows; a tap on "+n" goes to the next one */
    @Published var headsUpIndex = 0
    var headsUps: [HeadsUp] { HeadsUp.all(tour: tour, situation: situation) }
    var headsUp: HeadsUp? { let l = headsUps; return l.isEmpty ? nil : l[headsUpIndex % l.count] }

    var clockText: String { let m = localTime(now, tour.timezone).min; return String(format: "%02d:%02d", Int(m) / 60, Int(m) % 60) }

    func watchNetwork() {
        path.pathUpdateHandler = { p in
            let off = p.status != .satisfied
            Task { @MainActor in self.offlineNow = off }
        }
        path.start(queue: DispatchQueue(label: "path"))
    }
    private(set) var engine: LlamaEngine?
    /** the GGUF that answers, after a fallback the small one; decides which v2 chips show */
    @Published private(set) var modelName: String?
    private let location = CLLocationManager()
    private let work = DispatchQueue(label: "companion", qos: .userInitiated)

    /**
     Loads the bundled companion model; if that fails (for example not enough memory for the
     1.2B), the smaller fallback model when the build has one (scripts/use-model.sh --fallback).
     Launch with -small to start with the fallback right away, for comparing both on the phone.
     */
    func load() {
        guard engine == nil else { return }
        let small = ProcessInfo.processInfo.arguments.contains("-small")
        guard let url = Bundle.main.url(forResource: small ? "companion-fallback" : "companion", withExtension: "gguf")
                ?? Bundle.main.url(forResource: "companion", withExtension: "gguf") else {
            status = L("Kein Modell in der App: feste Regeln.", "No model in the app: fixed rules.")
            return
        }
        func side(_ ext: String) -> String? {
            Bundle.main.url(forResource: "companion", withExtension: ext).flatMap { try? String(contentsOf: $0, encoding: .utf8) }?
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let fallback = Bundle.main.url(forResource: "companion-fallback", withExtension: "gguf")
        var name = url.lastPathComponent == "companion-fallback.gguf" ? (side("fallback-name") ?? "fallback") : (side("name") ?? "companion.gguf")
        let short = side("prompt") == "short"
        work.async {
            do {
                let prompt = short ? Resources.shortTaskDescription : Resources.taskDescription
                let e: LlamaEngine
                do {
                    e = try LlamaEngine(path: url.path, systemPrompt: prompt, grammar: Resources.grammar)
                } catch where fallback != nil && fallback != url {
                    print("wander model \(name) failed (\(error)), loading the fallback")
                    name = side("fallback-name") ?? "fallback"
                    e = try LlamaEngine(path: fallback!.path, systemPrompt: prompt, grammar: Resources.grammar)
                }
                let mem = memoryMB()
                DispatchQueue.main.async {
                    self.engine = e
                    self.modelName = name
                    self.status = L("Bereit, offline.", "Ready, offline.")
                    self.modelInfo = String(format: "%@ · %@ %.1f s · Warm-up %.0f ms · %d Prompt-Tokens · %.0f MB",
                                            name, L("geladen in", "loaded in"), e.loadMs / 1000, e.warmupMs, e.prefixTokens, mem)
                    print("wander model \(name) load \(Int(e.loadMs)) ms warmup \(Int(e.warmupMs)) ms prefix \(e.prefixTokens) tok memory \(Int(mem)) MB")
                    if ProcessInfo.processInfo.arguments.contains("-bench") { self.bench() }
                    self.prepareVoice()
                    if self.handsFree { self.talk() }
                    self.scripted()
                }
            } catch {
                DispatchQueue.main.async { self.status = L("Modell nicht geladen (\(error.localizedDescription)): feste Regeln.", "Model not loaded (\(error.localizedDescription)): fixed rules.") }
            }
        }
    }

    var situation: Situation {
        Situation(now: now, position: useLocation ? position : nil, manualKm: manualKm, lang: uiLang)
    }

    /** Runs off the main thread; the emergency rules answer within milliseconds. */
    func reply(_ text: String, lang: Lang? = nil, fromWatch: Bool = false) async -> Reply {
        let engine = self.engine, tour = self.tour, s = situation
        busy = true
        let r = await withCheckedContinuation { cont in
            work.async { cont.resume(returning: WanderCore.reply(to: text, engine: engine, tour: tour, situation: s, lang: lang)) }
        }
        busy = false
        entries.insert(Entry(question: text, reply: r, fromWatch: fromWatch), at: 0)
        var ss = s
        ss.lang = r.lang
        scene = MapScene.build(r, tour: tour, situation: ss)
        if r.emergency { emergencyShown = true }
        UIImpactFeedbackGenerator(style: r.emergency ? .heavy : .light).impactOccurred()
        return r
    }

    private func prepareVoice() {
        // one session for listening and speaking, so nothing switches between question and answer
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try? session.setActive(true)
        voiceStatus = voice.state
        Task {
            let poll = Task { while !Task.isCancelled { self.voiceStatus = self.voice.state; try? await Task.sleep(for: .milliseconds(500)) } }
            await voice.prepare()
            poll.cancel()
            voiceStatus = voice.state
        }
    }

    /** The mic button: listen, understand, answer, read the answer aloud. */
    func talk() {
        switch listener.state {
        case .listening: listener.stop(); return
        case .finishing: return
        case .idle: break
        }
        guard !busy else { return }
        voice.stop()
        voiceNote = nil
        Task {
            guard await listener.authorize() else { return }
            listener.start { heard in Task { await self.heard(heard) } }
        }
    }

    private var pressedAt: Date?
    private var pressStopped = false
    private var holdTimer: Task<Void, Never>?

    /** Finger down on the mic button: starts listening, or stops it when it was listening (a tap). */
    func pressBegan() {
        guard pressedAt == nil else { return }
        pressedAt = Date()
        pressStopped = listener.state == .listening
        talk()
        guard !pressStopped else { return }
        // still down after 0.5 s: hold to talk, the release sends
        holdTimer = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(500))
            guard let self, !Task.isCancelled, self.pressedAt != nil else { return }
            self.listener.holding = true
        }
    }

    /** Finger up: after a hold, send; after a tap, keep listening until the pause or the next tap. */
    func pressEnded() {
        holdTimer?.cancel()
        holdTimer = nil
        pressedAt = nil
        guard listener.holding else { return }
        if listener.state == .listening { listener.stop() } else { listener.holding = false }
    }

    /** Stop holding the sentence back as a possible emergency. */
    func dismissEmergencyPrompt() {
        emergencyPrompt = nil
        pending = nil
    }

    /** the start of a cut-off emergency sentence, put in front of what is said next */
    private var pending: String?

    /**
     Screens what the microphone heard (WanderCore.screen): the emergency rules first, then a
     cut-off emergency start is held back with 112 on screen while listening goes on, then talk
     that is no question for the tour is left unanswered.
     */
    private func heard(_ h: Listener.Heard) async {
        let text = [pending, h.text].compactMap { $0 }.joined(separator: " ")
        let mode: VoiceMode = handsFree ? .handsFree : .pushToTalk
        let verdict = screen(text, mode: mode, confidence: h.final ? h.confidence : nil)
        print(String(format: "wander heard\t%@\t%@\tconf %.2f\t%@", text, "\(verdict)", h.confidence, h.final ? "final" : "partial"))
        switch verdict {
        case .emergency, .ask:
            pending = nil
            emergencyPrompt = nil
            await answerAloud(Listener.Heard(text: text, finalMs: h.finalMs, stoppedAt: h.stoppedAt, final: h.final, confidence: h.confidence))
        case .emergencyStart:
            // never answered as something else: 112 stays on screen, and the rest of the sentence is awaited
            pending = text
            emergencyPrompt = text
            UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
            listenOn()
        case .ignored(let why):
            if pending != nil {
                // the rest did not make it clear: keep the 112 offer, keep listening
                listenOn()
                return
            }
            voiceNote = "\(why) Heard “\(h.text)”, not answered.\(handsFree ? "" : " Tap and ask again.")"
            if handsFree { resumeListening() }
        }
    }

    /** Listens again right away (after a cut-off emergency start, or hands-free). */
    private func listenOn(after s: Double = 0) {
        Task {
            if s > 0 { try? await Task.sleep(for: .seconds(s)) }
            guard listener.state == .idle else { return }
            listener.firstWordTimeout = pending != nil ? 10 : 7
            listener.start { heard in Task { await self.heard(heard) } }
        }
    }

    private func answerAloud(_ heard: Listener.Heard) async {
        let r = await reply(heard.text, lang: .en)
        guard let id = entries.first?.id else { return }
        update(id) { $0.sttMs = heard.finalMs; $0.voice = self.speakAnswers ? self.voice.name : nil }
        let model = r.generation.map { String(format: "%.0f", $0.totalMs) } ?? "-"
        print(String(format: "wander voice\t%@\t%@\t%@\tstt %.0f ms (%@)\treply %.0f ms (model %@ ms)", heard.text, r.command.line, r.source,
                     heard.finalMs, heard.final ? "final" : "partial", r.totalMs, model))
        if handsFree {
            // presenter mode: no voice (it would hear itself), listen again for the next question
            try? await Task.sleep(for: .seconds(1.5))
            resumeListening()
            return
        }
        guard speakAnswers else { return }
        let stopped = heard.stoppedAt
        voice.speak(spoken(r)) { [weak self] in
            let ms = Double(DispatchTime.now().uptimeNanoseconds - stopped) / 1e6
            print(String(format: "wander voice first audio %.0f ms after stop", ms))
            self?.update(id) { $0.firstAudioMs = ms; $0.spoken = true }
        }
    }

    /** Reads an earlier answer aloud again, or a typed one. */
    func say(_ e: Entry) {
        let t0 = DispatchTime.now().uptimeNanoseconds
        voice.speak(spoken(e.reply)) { [weak self] in
            let ms = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
            self?.update(e.id) { if $0.firstAudioMs == nil { $0.firstAudioMs = ms }; $0.spoken = true }
        }
    }

    private func update(_ id: UUID, _ f: (inout Entry) -> Void) {
        guard let i = entries.firstIndex(where: { $0.id == id }) else { return }
        f(&entries[i])
    }

    /** Launch with -bench: answers a fixed list and prints timings to the console. */
    /**
     For screenshots and checks without touching the screen:
     -stage <n> (1-based), -km <x> (demo position), -ask "<question>" (typed, answered like a chip).
     */
    private func scripted() {
        let args = ProcessInfo.processInfo.arguments
        func value(_ flag: String) -> String? { args.firstIndex(of: flag).flatMap { args.indices.contains($0 + 1) ? args[$0 + 1] : nil } }
        if let n = value("-stage").flatMap(Int.init), let st = fullTour.stages, st.indices.contains(n - 1) { stageIndex = n - 1 }
        if let km = value("-km").flatMap(Double.init) { manualKm = km }
        if let k = value("-scene").flatMap(Int.init) { play(k - 1) }
        if let q = value("-ask") {
            Task {
                let r = await reply(q)
                print("wander ask\t\(q)\t\(r.command.line)\t\(r.answer.lines.joined(separator: " / "))")
            }
        }
    }

    private func bench() {
        let sentences = ["How far is it still?", "When will we arrive?", "When does it get dark?", "Is there water ahead?", "Is there a hut ahead?",
                         "What's the quickest way down?", "Should we turn back?", "What's the weather like ahead?", "Is it safe to continue?",
                         "My friend fell and is bleeding", "Nobody is hurt, how much longer?", "Wie weit ist es noch?", "Wann wird es dunkel?", "Wir sind 30 Minuten zu spät", "Gibt es vorne Wasser?",
                         "Mein Freund ist gestürzt und blutet", "Keiner ist verletzt, wie lange noch?"]
        Task {
            for s in sentences {
                let r = await reply(s)
                let g = r.generation.map { String(format: "first %.0f ms steps %d prefill %d tok", $0.firstTokenMs, $0.tokens, $0.prefillTokens) } ?? "-"
                print("wander bench\t\(s)\t\(r.command.line)\t\(r.source)\t\(Int(r.totalMs.rounded())) ms\t\(g)")
            }
            print("wander bench done memory \(Int(memoryMB())) MB")
        }
    }

    private func startLocation() {
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyBest
        location.requestWhenInUseAuthorization()
        location.startUpdatingLocation()
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let l = locations.last else { return }
        let p = Position(lat: l.coordinate.latitude, lon: l.coordinate.longitude, accuracyM: l.horizontalAccuracy, at: l.timestamp)
        Task { @MainActor in self.position = p }
    }
}

/** Resident memory of the app (phys_footprint), as in Xcode's gauge. */
func memoryMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let kr = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return kr == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : 0
}

/** The planned start of a tour as an instant, from its local date and minutes. */
func plannedStart(_ t: StoredTour) -> Date {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = TimeZone(identifier: t.timezone) ?? .current
    let d = (t.date ?? "2026-10-10").split(separator: "-").compactMap { Int($0) }
    let c = DateComponents(year: d.first, month: d.count > 1 ? d[1] : 1, day: d.count > 2 ? d[2] : 1, hour: Int(t.startMin) / 60, minute: Int(t.startMin) % 60)
    return cal.date(from: c) ?? Date()
}
