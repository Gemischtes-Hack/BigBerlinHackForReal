# Wander companion on the iPhone (native, offline)

Change `native-field`. A SwiftUI app that answers trail questions completely on the phone: tap to speak (Apple speech recognition on the device, en-US, never Apple's servers), the emergency rules run first, the trained companion GGUF (llama.cpp with Metal) turns the sentence into one of the 13 commands, the answer is computed from the stored tour and read aloud by Gradium Phonon (phonon-31m-en on the Neural Engine). An offline map above the answer shows the part of the tour the answer is about. The app makes no network calls.

It sits next to the spike in `apps/ios` (`WanderField`, rules only, no model, no map) and does not change it. It comes from the November prototype (`Gemischtes-Hack/wander-tourenplaner`, branch `bbh/feat-ios`); comments that name `src/lib/...` refer to that prototype's TypeScript.

- `WanderCore/`: Swift package with the rules, command parser, answer engine, stored-tour format and the llama.cpp runner (official `llama-b12774-xcframework.zip`, pinned by checksum), plus `wander-cli` for checks on the Mac.
- `App/`: the iPhone app. `WatchBridge.swift` answers a watch app over WatchConnectivity; the watch app itself is not in this repository.
- System prompt and grammar are resources generated from `tools/companion-training/src/schema.ts` (`scripts/sync-prompt.sh <commit>`, use the commit the GGUF was trained with). `prompt_source.txt` records the commit.
- Demo tours: Kesch-Trek (4 stages, winter state end of November) and Zermatt – Schwarzsee from `packages/contracts`, both converted with `scripts/contracts-tour.py`. The app opens on Kesch-Trek stage 2 with a demo clock at the stage's planned start. The Kesch-Trek data is derived from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0), swisstopo, BAKOM and transport.opendata.ch.

## Build with your own Apple ID

Needs Xcode (built with 27.1) and `brew install xcodegen`. llama.cpp's xcframework has no simulator slice, so build for a real device (iOS 18).

```sh
cd apps/ios/Companion
cat > Local.xcconfig <<'EOF'
DEVELOPMENT_TEAM = <your team id>
PRODUCT_BUNDLE_IDENTIFIER = <a bundle id unique to you, e.g. com.yourname.wander>
EOF
scripts/fetch-models.sh                 # companion GGUF + Phonon bundle into Models/ (not in git)
python3 scripts/map-extract.py WanderCore/Sources/WanderCore/Resources/kesch-trek.json   # offline map, optional
xcodegen generate
xcodebuild -project Wander.xcodeproj -scheme Wander -configuration Release \
  -destination 'id=<UDID>' -derivedDataPath DerivedData -allowProvisioningUpdates build
xcrun devicectl device install app --device <UDID> DerivedData/Build/Products/Release-iphoneos/Wander.app
```

The team id is under Xcode > Settings > Accounts (a free personal team works for your own phone). `Local.xcconfig` is ignored by git. First start: Settings > General > VPN & Device Management > trust the developer app.

## Models and map packs

Nothing of this is in git; the build phase (`scripts/copy-model.sh`) copies whatever is in `Models/` into the app.

| What | Where it comes from | Without it |
|---|---|---|
| `Models/companion.gguf` | `scripts/fetch-models.sh`: `wander-lfm2.5-350m-r8-short-Q4_K_M.gguf` (229 MB, SHA-256 checked) from the public model bucket, then `scripts/use-model.sh --short` | the app answers by the fixed rules |
| `Models/phonon-31m-en/` | `phonon-31m-en-coreml.zip` from the xn-ptts v0.8.0 release (94 MB), unzipped by `scripts/fetch-models.sh` | answers are read by the iOS voice |
| `Models/map/<tour id>/` | `scripts/map-extract.py <stored tour>`: Protomaps OSM extract, terrain for hillshade, glyphs, style; 10–16 MB per tour. Needs the `pmtiles` CLI | no map above the answer |

Other models: `scripts/use-model.sh --short <350m.gguf>` (app about 0.45 GB) or `scripts/use-model.sh --short --fallback <350m.gguf> <1.2b.gguf>` (about 1.2 GB; loads the 1.2B and falls back to the 350M if it fails; launch with `-small` to start with the 350M). After a retrained model, run `scripts/sync-prompt.sh <commit>` with the schema commit it was trained on.

## Checks

- Mac, no Xcode project needed: `cd WanderCore && swift test`, and `swift run -c release wander-cli --model <gguf> --short "Wie weit ist es noch?"`.
- Launch flags for checks without tapping: `-stage <n>`, `-km <x>`, `-ask "<question>"`. `-handsfree` listens again after each answer (play questions from a speaker next to the phone and read the `wander voice` lines in the console).
- `-bench` prints load time, memory and per-question timings: `xcrun devicectl device process launch --console --device <UDID> <bundle id> -bench`.

## Measured on an iPhone 14 (28.11.2026)

Trained LFM2.5-350M (short prompt, Q4_K_M, Metal), phone in airplane mode.

| Step | Time |
|---|---|
| Speech to text (Apple, on device) | 30–190 ms |
| Model, sentence to command | 30–130 ms |
| First Phonon audio after the answer | 0.2–0.4 s |
| Emergency words (rules, model not asked) | 0 ms |

The whole path, from tap to spoken answer, works fully offline in airplane mode.

## Watch protocol

The watch sends `["text": String, "lang": "de"|"en"?]` with `sendMessage(_:replyHandler:)`. Reply: `command` (one JSON line), `answer` (title and lines), `title`, `lines`, `gaps`, `lang`, `emergency`, `source` (`modell`|`regeln`), `ms`. `["ping": true]` → `["pong": true, "model": ...]`. Emergency words are answered by the rules within milliseconds; the model is not asked.

## Not checked

- No simulator build (no simulator slice of llama.cpp), no recorded walk, no battery measurement, no notifications or background location (native-field 1.2).
- Map licensing for a release (Protomaps basemap from OSM, ODbL) is not settled; the packs are built per tour for the demo.
- The answers are not a safety judgement; they come from what was saved before the hike.
