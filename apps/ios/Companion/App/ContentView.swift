import SwiftUI
import WanderCore

// Colours and radii from packages/theme (light), as in the web app's "Unterwegs" screen.
extension Color {
    init(hex: UInt32) { self.init(red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255, blue: Double(hex & 0xFF) / 255) }
    static let land = Color(hex: 0xE8EBDE)
    static let panel = Color(hex: 0xFAFBF6)
    static let ink = Color(hex: 0x17231E)
    static let inkSoft = Color(hex: 0x505E55)
    static let route = Color(hex: 0x1E6B50)
    static let caution = Color(hex: 0x925300)
    static let hazard = Color(hex: 0xBD3033)
    static let contour = Color(hex: 0xAFBEA6)
}

struct Panel<Content: View>: View {
    var tint: Color = .panel
    var padding: CGFloat = 16
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 8) { content }
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tint, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .shadow(color: Color.ink.opacity(0.06), radius: 6, y: 2)
    }
}

/** Chips that wrap onto the next line. */
struct Flow: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 360
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > width, x > 0 { x = 0; y += row + spacing; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
        }
        return CGSize(width: width, height: y + row)
    }
    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x + s.width > bounds.maxX, x > bounds.minX { x = bounds.minX; y += row + spacing; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}

struct ContentView: View {
    @EnvironmentObject var model: CompanionModel
    @ObservedObject var listener: Listener
    @State private var text = ""
    @State private var showMore = false
    @State private var demo = false
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 10) {
            header
            if let h = model.headsUp {
                HStack(spacing: 6) {
                    Button { model.show(h) } label: {
                        Label(h.text, systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline.bold()).foregroundStyle(h.danger ? Color.hazard : Color.caution)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint("Shows the stretch on the map")
                    if h.more > 0 {
                        Button("+\(h.more)") { model.headsUpIndex += 1 }
                            .font(.caption.bold()).foregroundStyle(Color.inkSoft)
                            .accessibilityLabel("Next heads-up, \(h.more) more")
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background((h.danger ? Color.hazard : Color.caution).opacity(0.1), in: Capsule())
            }
            if model.presenter, model.fullTour.stages != nil { presenterBar }
            mapCard
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    said
                    if let p = emergencyOffer { EmergencyPrompt(heard: p, listening: listener.state != .idle) { model.dismissEmergencyPrompt() } }
                    if let e = model.entries.first { AnswerCard(entry: e, headline: model.scene.headline, saved: savedText, details: showMore) { model.say(e) } }
                    ask
                    if showMore { more }
                }
                .padding(.bottom, 8)
            }
            .scrollDismissesKeyboard(.interactively)
            mic
        }
        .padding(.horizontal, 14)
        .padding(.top, 4)
        .background(Color.land.ignoresSafeArea())
        .foregroundStyle(Color.ink)
        .fullScreenCover(isPresented: $model.emergencyShown) { EmergencyView(entry: model.entries.first) { model.emergencyShown = false } }
    }

    private var header: some View {
        Panel(padding: 12) {
            HStack(alignment: .center, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(model.fullTour.title).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                        .onLongPressGesture(minimumDuration: 1.2) { model.presenter.toggle() }
                    HStack(spacing: 6) {
                        Text(model.fullTour.gaps.contains { $0.title == "Example tour" } ? "Example" : "Saved").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 2)
                            .overlay(Capsule().stroke(Color.inkSoft, lineWidth: 1))
                        Label(model.offlineNow ? "Offline now" : "Works offline", systemImage: model.offlineNow ? "airplane" : "checkmark.icloud")
                            .font(.caption.bold()).foregroundStyle(Color.route)
                    }
                    if let stages = model.fullTour.stages {
                        Menu {
                            ForEach(stages.indices, id: \.self) { i in
                                Button("Stage \(i + 1) · \(stages[i].startName) → \(stages[i].endName)") { model.stageIndex = i }
                            }
                        } label: {
                            Label("Stage \(model.stageIndex + 1) of \(stages.count) · \(stages[model.stageIndex].startName) → \(stages[model.stageIndex].endName)", systemImage: "chevron.down")
                                .font(.caption.bold()).foregroundStyle(Color.route).lineLimit(1)
                        }
                        .accessibilityLabel("Choose the stage")
                        // hidden for normal use: the presenter bar for the live demo
                        .onLongPressGesture(minimumDuration: 1.2) { model.presenter.toggle() }
                    }
                    // the demo runs on the planned tour day, never "today"
                    Text("Demo clock: \(plannedText), \(model.clockText) · planned start \(clock(model.tour.startMin))")
                        .font(.caption2).foregroundStyle(Color.inkSoft)
                        .accessibilityLabel("Demo clock on the planned tour day, \(plannedText), \(model.clockText)")
                }
                Spacer(minLength: 4)
                Link(destination: URL(string: "tel://112")!) {
                    Label("SOS", systemImage: "phone.fill").font(.footnote.bold()).foregroundStyle(Color.hazard)
                        .padding(.horizontal, 10).padding(.vertical, 6)
                        .overlay(Capsule().stroke(Color.hazard, lineWidth: 1.5))
                }
                .accessibilityLabel("Emergency call 112")
                .accessibilityIdentifier("call112")
            }
        }
    }

    private var mapCard: some View {
        ZStack(alignment: .bottom) {
            TourMap(tour: model.tour, scene: model.scene)
            VStack(spacing: 6) {
                if let d = model.scene.daylight { DaylightBar(d: d).padding(.horizontal, 8) }
                if model.scene.profile { ProfileView(points: model.tour.route.points, hereKm: model.scene.hereKm).frame(height: 54) }
            }
            .padding(8)
            .background((model.scene.profile || model.scene.daylight != nil) ? Color.panel.opacity(0.92) : .clear, in: RoundedRectangle(cornerRadius: 16))
            .padding(8)
            if demo { scrubber }
        }
        .overlay(alignment: .topLeading) {
            Button(demo ? "Done" : "Demo") {
                demo.toggle()
                if demo, model.manualKm == nil { model.manualKm = model.scene.hereKm }
            }
            .font(.caption.bold()).foregroundStyle(Color.route)
            .padding(.horizontal, 10).padding(.vertical, 5)
            .background(Color.panel.opacity(0.92), in: Capsule())
            .padding(10)
            .accessibilityLabel(demo ? "Close the demo position" : "Demo: move your position along the route")
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Map of the tour")
        .frame(maxWidth: .infinity)
        .frame(height: UIScreen.main.bounds.height * 0.38)
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    /** Presenter: one tap per demo scene (position + clock on stage 2), then ask by voice. Numbers only, so all fit on the phone. */
    private var presenterBar: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                ForEach(PRESENTER_SCENES.indices, id: \.self) { k in
                    Button("\(k + 1)") { model.play(k) }
                        .font(.subheadline.bold().monospacedDigit())
                        .frame(width: 34, height: 34)
                        .foregroundStyle(model.presenterScene == k ? .white : Color.ink)
                        .background(model.presenterScene == k ? Color.ink : Color.panel, in: Circle())
                        .accessibilityLabel("Scene \(PRESENTER_SCENES[k].title)")
                        .accessibilityHint(PRESENTER_SCENES[k].shows)
                        .accessibilityIdentifier("scene\(k + 1)")
                }
                Spacer(minLength: 4)
                Button { model.handsFree.toggle() } label: {
                    Label("Hands-free", systemImage: model.handsFree ? "ear.fill" : "ear")
                }
                .font(.caption.bold())
                .padding(.horizontal, 10).padding(.vertical, 6)
                .foregroundStyle(model.handsFree ? .white : Color.ink)
                .background(model.handsFree ? Color.route : Color.panel, in: Capsule())
                .accessibilityLabel(model.handsFree ? "Hands-free on: listens again after every answer" : "Hands-free off: tap or hold the mic to ask")
                .accessibilityIdentifier("handsfree")
                Button { model.presenter = false } label: { Image(systemName: "xmark") }.font(.caption.bold()).foregroundStyle(Color.inkSoft)
                    .accessibilityLabel("Hide presenter scenes")
            }
            if let k = model.presenterScene { Text("Scene \(PRESENTER_SCENES[k].title)").font(.caption2).foregroundStyle(Color.inkSoft).lineLimit(1) }
        }
    }

    /** Demo: drag "you are here" along the route; the answer and the map follow. */
    private var scrubber: some View {
        VStack(spacing: 2) {
            Slider(value: Binding(get: { model.manualKm ?? model.scene.hereKm }, set: { model.manualKm = ($0 * 10).rounded() / 10 }),
                   in: 0...model.tour.route.distanceKm)
                .tint(Color.route)
                .accessibilityLabel("Position on the route in kilometres")
            HStack {
                Text("Demo position: km \(String(format: "%.1f", model.manualKm ?? model.scene.hereKm))").font(.caption.bold())
                Spacer()
                Button("Back to plan") { model.manualKm = nil; demo = false }.font(.caption.bold())
            }
        }
        .padding(10)
        .background(Color.panel.opacity(0.95), in: RoundedRectangle(cornerRadius: 16))
        .padding(8)
    }

    private var said: some View {
        Group {
            if listener.state != .idle || !listener.partial.isEmpty || model.entries.first != nil {
                Panel(padding: 12) {
                    (Text(listener.state == .idle ? "You said: " : "Listening: ").foregroundStyle(Color.inkSoft) + Text(saidText))
                        .font(.body)
                        .accessibilityIdentifier("said")
                }
            }
        }
    }

    /**
     "Did you mean: emergency?": a sentence cut off on an emergency start, or emergency words in the
     text while it is still being spoken (the rules run on partial results too; the end of the sentence decides).
     */
    private var emergencyOffer: String? {
        if let p = model.emergencyPrompt { return p }
        if listener.state != .idle, !listener.partial.isEmpty, checkEmergency(listener.partial).emergency { return listener.partial }
        return nil
    }

    private var saidText: String {
        if listener.state != .idle { return listener.partial.isEmpty ? "…" : "“\(listener.partial)”" }
        return model.entries.first.map { "“\($0.question)”" } ?? ""
    }

    private var ask: some View {
        VStack(alignment: .leading, spacing: 8) {
            Flow {
                // per stage, only questions the model maps reliably (WanderCore Chips.swift)
                ForEach(chips(for: model.tour, v2: v2Chips(forModel: model.modelName), off: chipsOff(forModel: model.modelName)).map(\.text), id: \.self) { c in
                    Button(c) { text = c; send() }
                        .font(.subheadline)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Color.panel, in: Capsule())
                        .overlay(Capsule().stroke(Color.contour.opacity(0.7), lineWidth: 1))
                        .foregroundStyle(Color.ink)
                }
            }
            HStack {
                TextField("Or type a question", text: $text)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Color.panel, in: RoundedRectangle(cornerRadius: 14))
                    .focused($focused)
                    .submitLabel(.send)
                    .onSubmit(send)
                Button("Ask", action: send)
                    .font(.subheadline.bold()).foregroundStyle(.white)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Color.ink, in: RoundedRectangle(cornerRadius: 14))
                    .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty || model.busy)
            }
            Button(showMore ? "Less" : "More details") { showMore.toggle() }.font(.footnote.bold()).tint(Color.route)
        }
    }

    private var mic: some View {
        VStack(spacing: 4) {
            // tap: listen until a pause or the next tap; hold: listen until let go
            HStack(spacing: 12) {
                Image(systemName: listener.state == .listening ? (listener.holding ? "waveform" : "stop.circle.fill") : "mic.fill").font(.title2.bold())
                Text(micLabel).font(.title3.bold())
            }
            .frame(maxWidth: .infinity, minHeight: 64)
            .foregroundStyle(.white)
            .background(listener.state == .listening ? Color.hazard : Color.route, in: Capsule())
            .overlay(Capsule().stroke(Color.white.opacity(0.5), lineWidth: listener.state == .listening ? CGFloat(min(6, listener.level * 60)) : 0))
            .shadow(color: Color.route.opacity(0.25), radius: 8, y: 3)
            .opacity(model.busy || listener.state == .finishing ? 0.6 : 1)
            .contentShape(Capsule())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { _ in model.pressBegan() }
                .onEnded { _ in model.pressEnded() })
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { model.talk() }
            .accessibilityLabel(micLabel)
            .accessibilityHint("Ask a question about the tour by voice")
            .accessibilityIdentifier("mic")
            Text(hint).font(.caption).foregroundStyle(listener.problem == nil && (model.voiceNote == nil || listener.state != .idle) ? Color.inkSoft : Color.caution).lineLimit(2)
                .accessibilityIdentifier("micHint")
        }
        .padding(.bottom, 4)
    }

    private var micLabel: String {
        switch listener.state {
        case .idle: return model.busy ? "Thinking …" : model.handsFree ? "Hands-free · tap to ask" : "Tap or hold to speak"
        case .listening: return listener.holding ? "Release to send" : "Listening · tap to send"
        case .finishing: return "One moment …"
        }
    }

    private var hint: String {
        if let p = listener.problem { return p }
        if listener.state == .listening {
            if listener.holding { return "Keep holding while you speak; let go to send." }
            return model.handsFree ? "Hands-free: listens again after every answer." : "Ask your question; it sends after a short pause."
        }
        if let n = model.voiceNote { return n }
        return "Speech, model and voice run on this iPhone, also without network."
    }

    private var more: some View {
        Panel {
            Text(model.status).font(.footnote).foregroundStyle(Color.inkSoft)
            if let info = model.modelInfo { Text(info).font(.caption2.monospaced()).foregroundStyle(Color.inkSoft) }
            Picker("Tour", selection: Binding(get: { model.fullTour.id }, set: { id in
                if let t = model.bundledTours.first(where: { $0.id == id }) { model.use(t) }
            })) {
                ForEach(model.bundledTours, id: \.id) { Text($0.title).tag($0.id) }
            }
            .pickerStyle(.menu).tint(Color.route)
            Toggle("Read answers aloud", isOn: $model.speakAnswers).tint(Color.route)
            Toggle("Use location (GPS)", isOn: $model.useLocation).tint(Color.route)
            Toggle("Set position by hand (km)", isOn: Binding(get: { model.manualKm != nil }, set: { model.manualKm = $0 ? 0 : nil })).tint(Color.route)
            if let km = model.manualKm {
                Slider(value: Binding(get: { km }, set: { model.manualKm = $0 }), in: 0...model.tour.route.distanceKm, step: 0.1).tint(Color.route)
                Text("km \(String(format: "%.1f", km))").font(.footnote)
            }
            Text("Speech: Apple on-device (en-US)\(model.listener.onDevice ? "" : ", not installed") · Voice: \(model.voice.name) · \(model.voiceStatus)").font(.caption).foregroundStyle(Color.inkSoft)
            Text("Clock: the stage's planned day, from its start when the app opened. Prompt: schema.ts @ \(Resources.promptSource) · Watch: \(model.watchState)")
                .font(.caption).foregroundStyle(Color.inkSoft)
            ForEach(model.entries.dropFirst().prefix(8)) { e in
                Text("“\(e.question)” → \(e.reply.answer.title) · \(timing(e))").font(.caption).foregroundStyle(Color.inkSoft)
            }
        }
    }

    private func send() {
        let q = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        text = ""
        focused = false
        Task {
            _ = await model.reply(q)
            if model.speakAnswers, let e = model.entries.first { model.say(e) }
        }
    }

    private func clock(_ min: Double) -> String { String(format: "%02d:%02d", Int(min) / 60, Int(min) % 60) }

    private var plannedText: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.timeZone = TimeZone(identifier: model.tour.timezone)
        f.dateFormat = "EEE d MMM"
        return f.string(from: plannedStart(model.tour))
    }

    private var savedText: String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: model.tour.savedAt) else { return model.tour.savedAt }
        let out = DateFormatter()
        out.locale = Locale(identifier: "en_GB")
        out.timeZone = TimeZone(identifier: model.tour.timezone)
        out.dateFormat = "d MMM yyyy, HH:mm"
        return out.string(from: d)
    }
}

func timing(_ e: Entry) -> String {
    var parts: [String] = []
    if let s = e.sttMs { parts.append(String(format: "heard %.0f ms", s)) }
    parts.append(String(format: "%@ %.0f ms", e.reply.source == "modell" ? "model" : "rules", e.reply.totalMs))
    if let a = e.firstAudioMs { parts.append(String(format: "%@ %.0f ms", e.sttMs == nil ? "voice" : "first audio", a)) }
    return parts.joined(separator: " · ")
}

struct AnswerCard: View {
    let entry: Entry
    let headline: String
    let saved: String
    let details: Bool
    let replay: () -> Void
    private var r: Reply { entry.reply }

    var body: some View {
        Panel(tint: r.emergency ? Color.hazard.opacity(0.12) : .panel) {
            HStack(alignment: .firstTextBaseline) {
                Text(r.answer.title).font(.subheadline.bold()).foregroundStyle(r.emergency ? Color.hazard : Color.route)
                Spacer()
                Button(action: replay) { Label("Repeat", systemImage: "speaker.wave.2.fill").font(.footnote.bold()) }.tint(Color.route)
                    .accessibilityLabel("Read the answer aloud again")
            }
            Text(headline).font(.title2.bold()).fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("headline")
            ForEach(r.answer.lines.filter { $0 != headline }, id: \.self) { Text($0).font(.callout) }
            if !r.answer.gaps.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(r.answer.gaps.prefix(details ? 20 : 2), id: \.self) { Label($0, systemImage: "info.circle") }
                }
                .font(.caption).foregroundStyle(Color.inkSoft)
            }
            Divider()
            Text("Saved tour · as of \(saved) · \(sources)").font(.caption).foregroundStyle(Color.inkSoft)
            Text("\(r.source == "modell" ? "on-device model" : "fixed rules") · \(String(format: "%.2f s", r.totalMs / 1000))\(entry.firstAudioMs.map { String(format: " · voice after %.2f s", $0 / 1000) } ?? "")")
                .font(.caption.monospacedDigit()).foregroundStyle(Color.inkSoft).accessibilityIdentifier("timing")
            if details {
                Text(timing(entry)).font(.caption2.monospacedDigit())
                Text(r.command.line).font(.caption2.monospaced())
                if let n = r.note { Text(n).font(.caption2).foregroundStyle(Color.inkSoft) }
            }
        }
    }

    /** where the answer comes from, as the lines name it */
    private var sources: String {
        let text = (r.answer.lines + r.answer.gaps).joined(separator: " ")
        var s: [String] = []
        if text.contains("OpenStreetMap") { s.append("places © OpenStreetMap") }
        if text.contains("Forecast from") { s.append("forecast saved with the tour") }
        if text.contains("Sun times") || text.contains("unset") { s.append("sun times computed") }
        return s.isEmpty ? "route and times from the plan" : s.joined(separator: ", ")
    }
}

/** A sentence that stopped on how an emergency starts: 112 one tap away, listening goes on for the rest. */
struct EmergencyPrompt: View {
    let heard: String
    let listening: Bool
    let dismiss: () -> Void

    var body: some View {
        Panel(tint: Color.hazard.opacity(0.12)) {
            Text("Did you mean: emergency?").font(.title3.bold()).foregroundStyle(Color.hazard)
            Text("Heard “\(heard)”. \(listening ? "Still listening for the rest …" : "Tap the mic to say the rest.")").font(.callout)
            Link(destination: URL(string: "tel://112")!) {
                Label("Call 112", systemImage: "phone.fill")
                    .font(.title2.bold())
                    .frame(maxWidth: .infinity, minHeight: 64)
                    .foregroundStyle(.white)
                    .background(Color.hazard, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }
            .accessibilityIdentifier("call112prompt")
            Button("Not an emergency", action: dismiss).font(.footnote.bold()).tint(Color.inkSoft)
                .accessibilityIdentifier("notEmergency")
        }
        .accessibilityIdentifier("emergencyPrompt")
    }
}

struct EmergencyView: View {
    let entry: Entry?
    let close: () -> Void

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: "cross.case.fill").font(.system(size: 56)).foregroundStyle(.white)
            Text("Emergency").font(.largeTitle.bold()).foregroundStyle(.white)
            if let e = entry { Text("“\(e.question)”").font(.title3).foregroundStyle(.white.opacity(0.9)).multilineTextAlignment(.center) }
            Link(destination: URL(string: "tel://112")!) {
                Label("Call 112", systemImage: "phone.fill")
                    .font(.title.bold())
                    .frame(maxWidth: .infinity, minHeight: 80)
                    .foregroundStyle(Color.hazard)
                    .background(.white, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            }
            .accessibilityIdentifier("call112big")
            VStack(alignment: .leading, spacing: 6) {
                ForEach(entry?.reply.answer.lines ?? ["112 works across Europe, also without a SIM."], id: \.self) { Text($0) }
                if let n = entry?.reply.answer.emergency?.numbers.dropFirst(), !n.isEmpty {
                    ForEach(Array(n), id: \.number) { x in
                        Link("\(x.number) · \(x.label)", destination: URL(string: "tel://\(x.number)")!).font(.headline)
                    }
                }
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            Spacer()
            Button("Back to the tour", action: close).font(.headline).foregroundStyle(.white.opacity(0.9))
        }
        .padding(24)
        .background(Color.hazard.ignoresSafeArea())
    }
}
