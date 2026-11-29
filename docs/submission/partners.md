# Partner technologies

Wander uses six partner technologies. Every provider call runs in `apps/api` on the server; the browser only calls same-origin `/api/*`.

Status as of 29 Nov 2026, 10:00. "Live" means checked on the hosted demo (https://wander-yvaanbewva-ey.a.run.app/). The hosted build predates the last merges; Google Weather, the spoken briefing and tour sharing are on main and go live with the next deploy (planned around 11:45).

| Partner | Used for | Status | Where in the code |
|---|---|---|---|
| Distil Labs | Training the on-device command model | Live | `tools/companion-training`, model files in `apps/web/MODELS.md` |
| Gradium | Speech to text and text to speech online; Phonon voice on the device | Live (STT, TTS, Phonon); briefing stream with the next deploy | `apps/api/src/voice`, `apps/web/src/voice`, `apps/ios/Companion/App/PhononVoice.swift` |
| Google Gemini | Reading the trip request, the planning agent, gear and food plans, the spoken briefing | Live (planning, gear and food); briefing with the next deploy | `apps/api/src/planning`, `apps/api/src/supplies`, `apps/api/src/briefing` |
| Google Cloud | Hosting: Cloud Run, Cloud Build, Cloud Storage, Secret Manager, Cloud SQL | Live | `deploy/gcp` |
| Google Weather API | A separate forecast model in the start check | On main, live with the next deploy | `apps/api/src/providers/google-weather.ts` |
| Vonage | SMS code at sign-up and sign-in (Verify); tour plan SMS to the emergency contact (Messages) | Implemented. **Verify 2FA is live on the hosted demo**: sign-up and every password sign-in need an SMS code (only the prepared demo account skips it). Share plan by SMS runs in test mode (logged, not sent) | `apps/api/src/auth/vonage.ts`, `apps/api/src/share/sms.ts` |
| Tavily | Product search for the gear check; source pages for huts and destinations while planning | Live (gear check); planning sources are optional and used only when the agent asks for them | `apps/api/src/supplies/providers.ts`, `apps/api/src/planning/providers.ts` |

## Distil Labs (track: Going Offline)

- **What:** the field companion's small model, which turns a hiker's question into one of 13 commands on the device, without a connection.
- **How:** `tools/companion-training/export/distil.ts` exports seed sentences, the task description and a platform test set. On the Distil platform we ran teacher evaluations (GLM-5.3, Kimi K3.1 Pro, Qwen3.8), synthetic data generation and fine-tuning of the students LFM2.5-350M and LFM2.5-1.2B. The teacher for data generation was GLM-5.3 in the first rounds (r3–r4) and Kimi K3.1 Pro from r5 on, both open-weight. Thirteen rounds, about $75 of platform credit. The downloaded adapters are merged and quantised to GGUF Q4_K_M.
- **Result:** held-out English exact match 13 % → 98 % (350M r11), 93.3 % on a harder English set, 88 % on a frozen test with real Kesch-Trek place names; student 93.3 % vs teacher 94–96 % on the platform test, in 229 MB. Details in the [model card](model-card.md).
- **On the device:** browser `apps/web/src/companion/wllama-engine.ts` (wllama 2.3.7), decoding and rules `packages/offline/src/companion`, native `apps/ios/Companion/WanderCore` (llama.cpp with Metal).
- **Live check:** the hosted app serves the 229 MB GGUF from the model bucket and answers on the device, labelled as the on-device model, in about 3 s per question in desktop WebKit.

## Gradium

- **Online speech to text (live):** `apps/api/src/voice/gradium.ts` sends the recorded PCM to the Gradium ASR REST endpoint (`eu.api.gradium.ai/api/speech/asr`). Used by **Speak** in planning (`apps/web/src/voice/VoiceInput.tsx`) and by the companion's tap-to-speak while online (`apps/web/src/companion/ui/useVoice.ts`). The transcript stays editable before a plan is sent.
- **Online text to speech (live):** `POST /voice/speak` (`apps/api/src/voice/routes.ts`) reads companion answers aloud. The streaming routes `/voice/speak/stream` and `/voice/speak/prepare` (`stream.ts`) for the tour briefing are on main and go live with the next deploy; they send the first sentence on its own so playback starts sooner.
- **Phonon on the device (live, offline):** the browser version runs Phonon 31m English through `phonon-tts` 0.8.0 in WebAssembly (`apps/web/src/voice/offline/phonon.ts`); the native app runs it on the Neural Engine with Core ML (`apps/ios/Companion/App/PhononVoice.swift`). Every companion answer is spoken in airplane mode, first audio after 0.2–0.4 s on an iPhone 14. The weights are served from our model bucket and cached by the service worker.

## Google Gemini

- **Trip request (live):** `apps/api/src/planning/providers.ts` calls `gemini-3.8-flash` (`GEMINI_MODEL`) with a response schema and low thinking. Each constraint is marked as stated or assumed and stays editable. A rule-based parser takes over if Gemini is unavailable.
- **Planning agent (live):** `apps/api/src/planning/agent.ts` drives Gemini with function calling and six tools: `search_place`, `find_huts`, `route_stage` (BRouter), `find_long_trails`, `search_web` (Tavily) and `submit_plan`. A typical run makes about 9 Gemini calls and 17 tool calls and takes 80–100 s. The result is measured and explained as "fits because / does not fit because" by `packages/planning`.
- **Gear and food (live):** `apps/api/src/supplies` uses Gemini with structured output for the gear list and meal plan, with Tavily results as context.
- **Spoken briefing (on main, live with the next deploy):** `apps/api/src/briefing/routes.ts` sends only numbered facts from the saved tour (`packages/briefing`) and asks Gemini to rephrase them. The answer is accepted only when every number and time appears in the cited facts, every required fact is cited and no reassuring word ("safe", "harmless", "sicher" …) appears; otherwise a deterministic template is used.

## Google Cloud and Google Weather API

- **Cloud Run** (`europe-west3`, live) serves the web app and the API from one container (`deploy/gcp/Dockerfile`, `deploy/gcp/server/server.mjs`), built by **Cloud Build** from a `git archive`.
- **Cloud Storage** bucket `wander-bbh-2026-models` (live) holds the trained GGUF and the offline voice weights. `/models/*` on the app redirects there; objects are readable by name, not listable (`deploy/gcp/bucket.sh`).
- **Secret Manager** (live) holds the provider keys and the database URL, mounted at runtime for a service account without project roles (`deploy/gcp/secrets.sh`, `deploy/gcp/SECURITY.md`).
- **Cloud SQL** (PostgreSQL 17, live) stores accounts, profiles, gear and saved tours (`apps/api/src/persistence/postgres.ts`). The connection through the Cloud SQL socket is in the hosting follow-up PR #73.
- **Google Weather API (on main, live with the next deploy):** `apps/api/src/providers/google-weather.ts` calls `forecast/hours:lookup` for each stage waypoint up to arrival. It is shown as its own single-run model next to the ensembles, never mixed into the run shares. Responses are cached 30 minutes, capped per day, and in saved tours the values are hidden after one hour as the Maps terms require (`packages/offline/src/source-limits.ts`). The key is already in Secret Manager and mounted.

## Vonage

- **Verify v2:** `apps/api/src/auth/vonage.ts` sends an SMS code as the second factor at sign-up and sign-in, with code requests limited per IP. Live on the hosted demo, with the Vonage keys in Secret Manager: creating an account and every password sign-in at `/app` send a real SMS code; only the prepared demo account signs in without one. Local test mode simulates the code with `000000`.
- **Messages API (SMS):** `apps/api/src/share/sms.ts` sends the shared tour plan to the hiker's emergency contact and an arrival message on **I've arrived**. Texts stay within GSM-7, at most 6 SMS per account and hour. Test mode is the default and logs the message instead of sending it; `SHARE_SMS_MODE=live` with Vonage keys sends real SMS. On the hosted demo sharing runs in test mode, and the dialog labels each message as not sent.

## Tavily

- **Gear check (live):** `tavilySearch` in `apps/api/src/supplies/providers.ts` finds products and prices for **Gear & food → Check gear**; searches are counted and cached per run.
- **Planning sources:** `tavilySources` in `apps/api/src/planning/providers.ts`, used by the agent's `search_web` tool, finds pages about huts and destinations (season, closures). The agent calls it only when it needs a source, so a planning run may show none. A page counts as context for the plan, never as proof, and is listed as a source.

## Open source and open data

LFM2.5 (Liquid AI), llama.cpp, wllama, whisper.cpp, MapLibre GL JS, React, Vite, Fastify, Zod, PGlite. OpenStreetMap (Overpass, Photon, Nominatim), BRouter, OpenTopoMap and OpenFreeMap tiles, Open-Meteo (ensembles, ERA5), MET Norway, SLF and Euregio avalanche bulletins, swisstopo elevation, BAKOM coverage maps, opentransportdata.swiss timetables. Licences of the Kesch-Trek data are in `apps/web/public/examples/README.md`.
