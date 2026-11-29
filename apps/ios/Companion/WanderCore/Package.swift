// swift-tools-version:5.9
import PackageDescription

// WanderCore: rules, command parser, answers and the llama.cpp runner.
// Used by the iOS app and by wander-cli for quick checks on the Mac.
let package = Package(
    name: "WanderCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "WanderCore", targets: ["WanderCore"]),
    ],
    targets: [
        .binaryTarget(
            name: "llama",
            url: "https://github.com/ggml-org/llama.cpp/releases/download/b12774/llama-b12774-xcframework.zip",
            checksum: "034672ad21972aa0408930fe1d5ec5f78b7e2497a35d1df18f01aa987c54a07e"
        ),
        .target(name: "WanderCore", dependencies: ["llama"], resources: [.copy("Resources")]),
        .executableTarget(name: "wander-cli", dependencies: ["WanderCore"]),
        .testTarget(name: "WanderCoreTests", dependencies: ["WanderCore"]),
    ]
)
