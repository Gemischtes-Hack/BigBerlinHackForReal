import CoreLocation
import SwiftUI
import WanderFieldCore

// Spike screen: the bundled pack (copied from packages/contracts/fixtures/zermatt-schwarzsee
// by project.yml), one question field, the answer with its gaps. Not built yet: no Xcode on
// the machine where this was written.

@MainActor
final class Field: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var pack: LoadedPack?
    @Published var packError: String?
    @Published var fix: Fix?
    @Published var locationAllowed = false
    private let manager = CLLocationManager()

    override init() {
        super.init()
        do {
            guard let dir = Bundle.main.url(forResource: "zermatt-schwarzsee", withExtension: nil) else { throw PackError.missing("pack") }
            pack = try loadPack(directory: dir)
        } catch { packError = "\(error)" }
        manager.delegate = self
        manager.requestWhenInUseAuthorization()
        manager.startUpdatingLocation()
    }

    nonisolated func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        let ok = m.authorizationStatus == .authorizedWhenInUse || m.authorizationStatus == .authorizedAlways
        Task { @MainActor in self.locationAllowed = ok }
    }

    nonisolated func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let l = locations.last else { return }
        let f = Fix(lon: l.coordinate.longitude, lat: l.coordinate.latitude, accuracyM: l.horizontalAccuracy, at: l.timestamp)
        Task { @MainActor in self.fix = f }
    }
}

struct ContentView: View {
    @StateObject private var field = Field()
    @State private var question = "Wie weit ist es noch?"
    @State private var answer: Answer?

    var body: some View {
        NavigationStack {
            Form {
                if let pack = field.pack {
                    Section("Offline gespeichert") {
                        Text(pack.tour.title)
                        Text("Pack v\(pack.manifest.packVersion), \(pack.manifest.assets.count) Dateien geprüft").font(.footnote)
                    }
                } else {
                    Section("Pack") { Text(field.packError ?? "fehlt").foregroundStyle(.red) }
                }
                Section("Frage") {
                    TextField("Frage", text: $question)
                    Button("Antworten") {
                        guard let tour = field.pack?.tour else { return }
                        answer = reply(to: question, tour: tour, fix: field.fix, locationAllowed: field.locationAllowed)
                    }
                }
                if let a = answer {
                    Section(a.title) {
                        ForEach(a.lines, id: \.self) { Text($0) }
                        ForEach(a.gaps, id: \.self) { Label($0, systemImage: "exclamationmark.triangle") }
                    }
                }
            }
            .navigationTitle("Wander")
        }
    }
}
