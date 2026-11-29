import Foundation
import WatchConnectivity
import WanderCore

// iPhone side of the watch link. The watch sends ["text": String, "lang": "de"|"en"?]
// and gets Reply.message back: command, answer, title, lines, gaps, lang,
// emergency, source, ms. ["ping": true] -> ["pong": true, "model": name|"none"].

final class WatchBridge: NSObject, WCSessionDelegate {
    static let shared = WatchBridge()
    private weak var model: CompanionModel?

    @MainActor func start(model: CompanionModel) {
        self.model = model
        guard WCSession.isSupported() else { model.watchState = L("nicht unterstützt", "not supported"); return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        if message["ping"] != nil {
            Task { @MainActor in replyHandler(["pong": true, "model": self.model?.engine == nil ? "none" : "companion"]) }
            return
        }
        guard let text = message["text"] as? String, !text.trimmingCharacters(in: .whitespaces).isEmpty else {
            replyHandler(["error": "text fehlt"])
            return
        }
        let lang = (message["lang"] as? String).flatMap(Lang.init(rawValue:))
        Task { @MainActor in
            guard let model = self.model else {
                // no UI model yet: rules and the example tour still answer
                replyHandler(WanderCore.reply(to: text, engine: nil, tour: StoredTour.example(), situation: Situation(), lang: lang).message)
                return
            }
            let r = await model.reply(text, lang: lang, fromWatch: true)
            replyHandler(r.message)
        }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        self.session(session, didReceiveMessage: message) { _ in }
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { update(session) }
    func sessionReachabilityDidChange(_ session: WCSession) { update(session) }
    func sessionWatchStateDidChange(_ session: WCSession) { update(session) }
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    private func update(_ s: WCSession) {
        let text: String
        if s.activationState != .activated { text = L("nicht aktiv", "not active") }
        else if !s.isPaired { text = L("keine Uhr gekoppelt", "no watch paired") }
        else if !s.isWatchAppInstalled { text = L("Uhr-App nicht installiert", "watch app not installed") }
        else { text = s.isReachable ? L("verbunden", "connected") : L("gekoppelt, App nicht offen", "paired, app not open") }
        Task { @MainActor in self.model?.watchState = text }
    }
}
