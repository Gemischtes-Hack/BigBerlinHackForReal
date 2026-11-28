// swift-tools-version:5.9
import PackageDescription

// WanderFieldCore: reads the offline tour pack from packages/contracts and answers
// "remaining distance" without network, emergency rules first.
// No llama.cpp yet: the spike only proves pack compatibility and the rule path.
let package = Package(
    name: "WanderField",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "WanderFieldCore", targets: ["WanderFieldCore"])],
    targets: [
        .target(name: "WanderFieldCore"),
        .executableTarget(name: "wander-field-check", dependencies: ["WanderFieldCore"]),
    ]
)
