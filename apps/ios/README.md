# Wander on the iPhone: native spike

Change `native-field`, issue #24. A spike, not a release. It answers one question offline, „Wie weit ist es noch?“, from the same tour pack the web offline library stores, and runs the emergency rules before anything else.

## What is here

- `WanderField/`: Swift package `WanderFieldCore` (iOS 17, macOS 14) and the Mac tool `wander-field-check`.
  - `Pack.swift` reads `manifest.json` (`wander.pack-manifest` 1.x), checks every asset's size and SHA-256 and that every source permits offline use, like `packages/offline/src/manifest.ts`.
  - `Tour.swift` decodes the part of `wander.tour` 1.x it needs (stages, profile, hazards, unassessed stretches, evidence). Another major version is refused before the body is read.
  - `Rules.swift`: emergency words, trimmed from the November prototype (`Gemischtes-Hack/wander-tourenplaner`, branch `bbh/feat-ios`, `WanderCore/Rules.swift`), with look-back negation („keiner verletzt“).
  - `Answer.swift`: remaining distance from the nearest profile sample to the stage end and tour end, hazards still ahead, unassessed stretches, expired or unavailable weather, fix age and missing location permission.
- `App/` and `project.yml`: a one-screen SwiftUI app that bundles `packages/contracts/fixtures/zermatt-schwarzsee` and uses Core Location. **Not built**: see below.

## Run the check (Command Line Tools are enough)

```sh
npm run pack:check -w @wander/ios
# or, with a position on stage 2 at 500 m, measured 25 minutes ago:
cd apps/ios/WanderField && swift run -q wander-field-check --now 2026-10-10T08:00:00Z \
  --at 7.724128,46.000309 --fix-age-min 25 "Wie weit ist es noch?" "Hilfe, mein Freund ist gestürzt"
```

## Verified on 2026-11-28

macOS 26.5.1 arm64, Apple Swift 6.3.1 from the Command Line Tools, no Xcode, network on (nothing in the package uses it).

| Check | Result |
|---|---|
| `swift build` of `WanderFieldCore` and `wander-field-check` | pass |
| Shared example pack: 2 assets, bytes and SHA-256 match, offline use permitted, 3 stages, 11 overlay features | pass |
| One changed byte in `route.geojson` is rejected by SHA-256 | pass |
| `variants/tour.incompatible-version.json` (2.0.0) is refused as incompatible | pass |
| „Wie weit ist es noch, mein Freund ist gestürzt“ → emergency answer with 112, not distance | pass |
| „Zum Glück ist keiner verletzt, wie weit noch?“ and „Hab das Notfallset dabei“ → no emergency | pass |
| Fix at stage 2, 500 m → „Noch 3,3 km“ (820 m + 2 468 m), exposed passage ahead, stage 3 weather „nicht geprüft“ | pass |
| Fix 25 minutes old → „Position ist 25 min alt“; location denied → total tour only, „Standortfreigabe fehlt“ | pass |
| Clock after 2026-10-11 → weather reads „veraltet“ | pass |
| Answer time on the Mac | 0.2–1.9 ms |

## Not verified

- **No Xcode on this machine** (`xcode-select` points at the Command Line Tools). `App/` and `project.yml` were neither generated nor built, not for the simulator and not for a device. XCTest and swift-testing are missing from the Command Line Tools, so the checks live in `wander-field-check --selftest`.
- No real iPhone, no airplane-mode cold launch, no recorded walk. Notifications, background location, location gaps and battery use (task 1.2) are untested.
- No map in the app. Native offline map rendering and its licensing (MapLibre Native with the pack's tiles, or Apple MapKit, which cannot use our offline tiles) is still open; the pack's `route.geojson` is only counted.
- No on-device model. The prototype's llama.cpp xcframework has no simulator slice and needs a device; the spike answers by rules only.
- Synthetic example data only. Not a safety judgement.

## Build once Xcode is installed

```sh
brew install xcodegen
cd apps/ios && xcodegen generate
xcodebuild -project WanderField.xcodeproj -scheme WanderField -destination 'platform=iOS Simulator,name=iPhone 17' build
```
