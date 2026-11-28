import CryptoKit
import Foundation

// Pack manifest "wander.pack-manifest" 1.x, same rules as packages/offline/src/manifest.ts:
// readable major version, every asset present with the stated bytes and SHA-256,
// and every source permits offline use.

public struct SourcePermission: Codable, Sendable {
    public var providerId: String
    public var attribution: String
    public var offlineUse: String
}

public struct PackAsset: Codable, Sendable {
    public var path: String
    public var kind: String
    public var required: Bool
    public var bytes: Int
    public var sha256: String
    public var permissions: [SourcePermission]
}

public struct PackManifest: Codable, Sendable {
    public var schema: String
    public var schemaVersion: String
    public var packId: String
    public var tourId: String
    public var packVersion: Int
    public var createdAt: String
    public var assets: [PackAsset]
}

public enum PackError: Error, Equatable, CustomStringConvertible {
    case incompatible(String)
    case missing(String)
    case wrongSize(String, expected: Int, found: Int)
    case wrongHash(String)
    case offlineNotPermitted(String)

    public var description: String {
        switch self {
        case .incompatible(let s): return "Pack nicht lesbar: \(s)"
        case .missing(let p): return "Datei fehlt: \(p)"
        case .wrongSize(let p, let e, let f): return "\(p): \(f) Bytes statt \(e)"
        case .wrongHash(let p): return "\(p): SHA-256 stimmt nicht"
        case .offlineNotPermitted(let p): return "\(p): Offline-Nutzung nicht erlaubt"
        }
    }
}

public struct LoadedPack: Sendable {
    public var manifest: PackManifest
    public var tour: Tour
    public var overlayFeatures: Int
}

func majorVersion(_ v: String) -> Int? { v.split(separator: ".").first.flatMap { Int($0) } }

public func sha256Hex(_ data: Data) -> String {
    SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

/** Reads manifest.json in `directory`, verifies every asset and decodes tour and overlay. */
public func loadPack(directory: URL) throws -> LoadedPack {
    let manifest = try JSONDecoder().decode(PackManifest.self, from: Data(contentsOf: directory.appendingPathComponent("manifest.json")))
    guard manifest.schema == "wander.pack-manifest", majorVersion(manifest.schemaVersion) == 1 else {
        throw PackError.incompatible("\(manifest.schema) \(manifest.schemaVersion), diese App liest wander.pack-manifest 1.x")
    }
    var files: [String: Data] = [:]
    for asset in manifest.assets {
        if asset.permissions.contains(where: { $0.offlineUse != "permitted" }) { throw PackError.offlineNotPermitted(asset.path) }
        guard let data = try? Data(contentsOf: directory.appendingPathComponent(asset.path)) else {
            if asset.required { throw PackError.missing(asset.path) }
            continue
        }
        if data.count != asset.bytes { throw PackError.wrongSize(asset.path, expected: asset.bytes, found: data.count) }
        if sha256Hex(data) != asset.sha256 { throw PackError.wrongHash(asset.path) }
        files[asset.path] = data
    }
    guard let tourAsset = manifest.assets.first(where: { $0.kind == "tour" }), let tourData = files[tourAsset.path] else {
        throw PackError.missing("tour")
    }
    let tour = try Tour.parse(tourData)
    var features = 0
    if let overlay = manifest.assets.first(where: { $0.kind == "route_overlay" }), let data = files[overlay.path],
       let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any], let list = obj["features"] as? [Any] {
        features = list.count
    }
    return LoadedPack(manifest: manifest, tour: tour, overlayFeatures: features)
}
