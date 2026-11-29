# Wander companion on the iPhone (native, offline)

Change `native-field`. A SwiftUI app that answers trail questions completely on the phone: push to talk (Apple speech recognition on the device, en-US, never Apple's servers), the emergency rules run first, the trained companion GGUF (llama.cpp with Metal) turns the sentence into one of the 13 commands, the answer is computed from the stored tour and read aloud by Gradium Phonon (phonon-31m-en on the Neural Engine). An offline map above the answer shows the part of the tour the answer is about. The app makes no network calls.

It sits next to the spike in `apps/ios` (`WanderField`, rules only, no model, no map) and does not change it. It comes from the November prototype (`Gemischtes-Hack/wander-tourenplaner`, branch `bbh/feat-ios`); comments that name `src/lib/...` refer to that prototype's TypeScript.

- `WanderCore/`: Swift package with the rules, command parser, answer engine, stored-tour format and the llama.cpp runner (official `llama-b12774-xcframework.zip`, pinned by checksum), plus `wander-cli` for checks on the Mac.
- `App/`: the iPhone app. `WatchBridge.swift` answers a watch app over WatchConnectivity; the watch app itself is not in this repository.
- System prompt and grammar are resources generated from `tools/companion-training/src/schema.ts` (`scripts/sync-prompt.sh <commit>`, use the commit the GGUF was trained with). `prompt_source.txt` records the commit: `a681915`, schema v2 from #42 (position `empfang`/`gipfel`, rest `morgen`, wetter `lawinen`).
- Demo tours: Kesch-Trek (4 stages, winter state end of November) and Zermatt – Schwarzsee from `packages/contracts`, both converted with `scripts/contracts-tour.py`. The app opens on Kesch-Trek stage 2 with a demo clock at the stage's planned start. The Kesch-Trek data is derived from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0), swisstopo, BAKOM, the SLF avalanche bulletin and transport.opendata.ch.

## What it answers

- The 13 commands, plus the schema v2 values: mobile reception along the route (the next stretch without it, what the hut says, 112 still possible), named peaks and lakes with bearing and height, the stored SLF avalanche bulletin (expired first, levels per region ahead, problems, the way above their bound) and tomorrow's stage (length, top, latest start to arrive an hour before sunset).
- Hut card (state, winter room, dinner, payment, reception, phone), climbing to the next pass, orientation (way on, next signpost, off-route distance).
- Banners from the stored tour, most urgent first with `+n` for the rest: a hazard stretch now or within 90 min, a coverage gap ahead, a thin daylight reserve, a missed last train.
- Daylight words before the model: a question with dark, sunset, daylight or before night and no other subject (way down, hut, weather …) gets the daylight answer; "before dark" or "make it … sunset" asks about arriving in daylight (`daylightFirst`; r13s7 sent "are we gonna make it before sunset" to the arrival).
- Emergency rules before the model, in German and English: hurt, lost, someone missing, "man down", "can't go on". Asking about the avalanche danger is not an emergency.
- Chips per stage and per model: only questions the loaded GGUF maps in all three phrasings (`V2_CHIPS_BY_MODEL`, `CHIPS_OFF_BY_MODEL` in `Chips.swift`; r13s7 shows signal, peak, tomorrow and avalanche, and leaves out "before dark").

## Build with your own Apple ID

Needs Xcode (built with 27.1) and `brew install xcodegen`. llama.cpp's xcframework has no simulator slice, so build for a real device (iOS 18).

```sh
cd apps/ios/Companion
cat > Local.xcconfig <<'EOF'
DEVELOPMENT_TEAM = <your team id>
PRODUCT_BUNDLE_IDENTIFIER = <a bundle id unique to you, e.g. com.yourname.wander>
EOF
scripts/fetch-models.sh                 # 1.2B + 350M GGUF and the Phonon bundle into Models/ (not in git); --small: 350M only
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
| `Models/companion.gguf` | `scripts/fetch-models.sh`: `wander-lfm2.5-1.2b-r13s7-short-Q4_K_M.gguf` (731 MB, schema v2, SHA-256 `21d1650d…dce5179` checked) from `gs://wander-bbh-2026-models/v1` (public over `https://storage.googleapis.com/wander-bbh-2026-models/v1`) | the app answers by the fixed rules |
| `Models/companion-fallback.gguf` | same script: `wander-lfm2.5-350m-r11-short-Q4_K_M.gguf` (229 MB, SHA-256 `af51bf95…f7ec7d`), loaded if the 1.2B fails or with `-small` | only the 1.2B |
| `Models/phonon-31m-en/` | `phonon-31m-en-coreml.zip` from the xn-ptts v0.8.0 release (94 MB), unzipped by `scripts/fetch-models.sh` | answers are read by the iOS voice |
| `Models/map/<tour id>/` | `scripts/map-extract.py <stored tour>`: Protomaps OSM extract, terrain for hillshade, glyphs, style; 10–16 MB per tour. Needs the `pmtiles` CLI | no map above the answer |

Other models: `scripts/fetch-models.sh --small` or `scripts/use-model.sh --short <350m.gguf>` (app about 0.45 GB), or any pair with `scripts/use-model.sh --short --fallback <350m.gguf> <1.2b.gguf>` (about 1.1 GB with r13s7). A GGUF already on disk: `WANDER_MODELS_DIR=<folder> scripts/fetch-models.sh` checks it instead of downloading. After a retrained model, run `scripts/sync-prompt.sh <commit>` with the schema commit it was trained on. A model trained on schema v1 (r8, r11) maps none of the v2 questions; they fall back to the keyword rules.

## Listening

- Push to talk is the default. Tap the mic: it listens until 1.2 s of silence (2.2 s when the sentence stops on a word like "is", "the", "make" or on "my friend", or is a single word) or the next tap. Hold the mic: it listens until you let go. The recognizer's final text is awaited (up to 1.5 s) before anything is answered.
- Hands-free is opt-in for the presenter: the "Hands-free" chip in the presenter bar, or launch with `-handsfree`. It listens again after every answer, also after an unclear one, nothing heard or a recognizer error, and does not read answers aloud (it would hear itself).
- Before an answer (`WanderCore/Utterance.swift`, `screen`): emergency words first, as always, with the negation guard. A sentence that stops on how an emergency starts ("My friend", "please help", "she's", "we're") is not answered as something else: "Did you mean: emergency?" with a big 112 button, and it keeps listening; the rest is joined to it. Emergency words in the partial text show the same 112 offer while you are still speaking; the end of the sentence decides. Then talk that is no question for the tour is left unanswered ("Display LinkedIn", "Cash tag"): too short, low recognizer confidence, or no question word and no word of the trail. Hands-free is stricter (three words or more, confidence 0.5).

## Presenter scenes

For the live demo and the video. Hidden: long press on the tour or stage title, or launch with `-presenter`; `-scene <n>` jumps to one. The bar shows the scenes as numbers 1–5 (the title of the active one below) and the hands-free chip. Each scene only sets position and demo clock on Kesch-Trek stage 2 (Mon 30 Nov 2026); then ask by voice. `KeschScenarioTests` checks what each one shows.

| Scene | Where, when | What to ask, what it shows |
|---|---|---|
| 1 Start | Grialetschhütte, km 0, 08:00 | "How far is it still?" → 13.5 km to Keschhütte, next Fuorcla da Grialetsch; banner wind slab; hut closed, winter room |
| 2 Before no signal | km 7.8, 11:15 | banner "No mobile coverage in ~25 min (km 8.7–10.3)" |
| 3 Below the pass | km 3.6, 09:40 | "Any dangerous spots ahead?" → wind slab and steep stretches below Scalettapass |
| 4 Late | km 11.0, 15:00 | "Will we make it before dark?" → arrival 16:15, only 20 min before sunset; banner daylight reserve |
| 5 Bail out | km 12.7, 13:30 | "Quickest way down?" → Bergün station, trains to Chur hourly until 20:47 (estimated way, not walked) |

The header always says "Demo clock" with the planned tour day; the demo never claims to be today.

## Checks

- Mac, no Xcode project needed: `cd WanderCore && swift test` (rules, answers, 58 Kesch-Trek scenarios: stage, km and clock → the facts in the answer; presenter scenes, banners, chips), and `swift run -c release wander-cli --model <gguf> --short "Wie weit ist es noch?"`.
- With a model: `WANDER_MODEL_V2=<r13s7.gguf> swift test -c release --filter testV2ChipsWithModel` (every v2 chip in three phrasings); `WANDER_MODEL=<gguf>` also runs every scenario question and chip through the model. Emergency recall on the test sets in `tools/companion-training/data/test`: `WANDER_TESTSETS=$PWD/../../../../tools/companion-training/data/test swift test --filter EmergencySetTests` (rules alone 20/20 emergencies, 0 false alarms in 260 other sentences; the locked `gesperrt.txt` only with `WANDER_LOCKED=1`: rules 24/30, rules + r13s7 29/30). If the model says notfall but every emergency word the rules found is negated ("wir haben uns nicht verlaufen", "no one is hurt"), the rules answer; so do a "no" to an emergency question ("Ist jemand verletzt? Nein."), "fast/almost" right before an event ("fast verlaufen", not "fast bewusstlos") and a denial ("Mein Kind ist nicht weg").
- Launch flags for checks without tapping: `-stage <n>`, `-km <x>`, `-ask "<question>"`. `-handsfree` starts in hands-free mode (listens again after each answer; read the `wander heard` and `wander voice` lines in the console).
- `-bench` prints load time, memory and per-question timings: `xcrun devicectl device process launch --console --device <UDID> <bundle id> -bench`.

## Measured

Demo model 1.2B r13s7 (short prompt, Q4_K_M, Metal) on the Mac: 78 ms median per question, sentence to command (350M r11: 31 ms).

Earlier on an iPhone 14 (28.11.2026), trained LFM2.5-350M (short prompt, Q4_K_M, Metal), phone in airplane mode:

| Step | Time |
|---|---|
| Speech to text (Apple, on device) | 30–190 ms |
| Model, sentence to command | 30–130 ms |
| First Phonon audio after the answer | 0.2–0.4 s |
| Emergency words (rules, model not asked) | 0 ms |

The whole path, from tap to spoken answer, works fully offline in airplane mode (checked by hand on the phone). The 1.2B r13s7 has not been timed on the iPhone yet.

## Watch protocol

The watch sends `["text": String, "lang": "de"|"en"?]` with `sendMessage(_:replyHandler:)`. Reply: `command` (one JSON line), `answer` (title and lines), `title`, `lines`, `gaps`, `lang`, `emergency`, `source` (`modell`|`regeln`), `ms`. `["ping": true]` → `["pong": true, "model": ...]`. Emergency words are answered by the rules within milliseconds; the model is not asked.

## Not checked

- No simulator build (no simulator slice of llama.cpp), no recorded walk, no battery measurement, no notifications or background location (native-field 1.2).
- Map licensing for a release (Protomaps basemap from OSM, ODbL) is not settled; the packs are built per tour for the demo.
- The answers are not a safety judgement; they come from what was saved before the hike.
