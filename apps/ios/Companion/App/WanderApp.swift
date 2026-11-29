import SwiftUI

@main
struct WanderApp: App {
    @StateObject private var model = CompanionModel()

    var body: some Scene {
        WindowGroup {
            ContentView(listener: model.listener)
                .environmentObject(model)
                .task {
                    WatchBridge.shared.start(model: model)
                    model.watchNetwork()
                    model.load()
                }
        }
    }
}
