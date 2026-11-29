# Partner technologies

Wander uses six partner technologies. Every provider call runs in `apps/api` on the server; the browser only calls same-origin `/api/*`.

| Partner | Used for | Where in the code |
|---|---|---|
| Distil Labs | Training the on-device command model | `tools/companion-training`, model files in `apps/web/MODELS.md` |
| Gradium | Speech to text and text to speech online; Phonon voice on the device | `apps/api/src/voice`, `apps/web/src/voice`, `apps/ios/Companion/App/PhononVoice.swift` |
| Google Gemini | Reading the trip request, the planning agent, the spoken briefing, gear and food plans | `apps/api/src/planning`, `apps/api/src/briefing`, `apps/api/src/supplies` |
| Google Cloud + Google Weather API | Hosting (Cloud Run, Cloud Storage, Secret Manager, Cloud SQL) and a separate forecast model | `deploy/gcp`, `apps/api/src/providers/google-weather.ts` |
| Vonage | SMS code at sign-in (Verify) and the tour plan SMS to the emergency contact (Messages) | `apps/api/src/auth/vonage.ts`, `apps/api/src/share/sms.ts` |
| Tavily | Source pages for huts and destinations, product search for gear | `apps/api/src/planning/providers.ts`, `apps/api/src/supplies/providers.ts` |

## Distil Labs (track: Going Offline)

- **What:** the field companion's small model, which turns a hiker's question into one of 13 commands on the device, without a connection.
- **How:** we export seed sentences, a task description and a platform test set with `tools/companion-training/export/distil.ts`, then use the Distil platform for teacher evaluation (GLM-5.3, Kimi K3.1 Pro, Qwen3.8), synthetic data generation with the open-weight teacher Kimi K3.1 Pro, and fine-tuning of the students LFM2.5-350M and LFM2.5-1.2B. Thirteen rounds, about $75 of platform credit. The downloaded adapters are merged and quantised to GGUF Q4_K_M.
- **Result:** held-out English exact match 13 % → 98 % (350M r11), 93.3 % on a harder English set, 88 % on a frozen test with real Kesch-Trek place names; student 93.3 % vs teacher 94–96 % on the platform test, in 229 MB. Details in the [model card](model-card.md).
- **On the device:** browser `apps/web/src/companion/wllama-engine.ts` (wllama 2.3.7), decoding and rules `packages/offline/src/companion`, native `apps/ios/Companion/WanderCore` (llama.cpp with Metal).

## Gradium

- **Online speech to text:** `apps/api/src/voice/gradium.ts` sends the recorded PCM to the Gradium ASR REST endpoint (`eu.api.gradium.ai/api/speech/asr`). Used by **Sprechen** in planning (`apps/web/src/voice/VoiceInput.tsx`) and by the companion's press-to-speak while online (`apps/web/src/companion/ui/useVoice.ts`). The transcript stays editable before a plan is sent.
- **Online text to speech:** `POST /voice/speak`, `/voice/speak/stream` and `/voice/speak/prepare` (`apps/api/src/voice/routes.ts`, `stream.ts`) read companion answers and the tour briefing aloud. The first sentence is sent on its own so playback starts sooner.
- **Phonon on the device (offline):** the browser version runs Phonon 31m English through `phonon-tts` 0.8.0 in WebAssembly (`apps/web/src/voice/offline/phonon.ts`); the native app runs it on the Neural Engine with Core ML (`apps/ios/Companion/App/PhononVoice.swift`). Every companion answer is spoken in airplane mode, first audio after 0.2–0.4 s on an iPhone 14. The weights are served from our model bucket and cached by the service worker.

## Google Gemini

- **Trip request:** `apps/api/src/planning/providers.ts` calls `gemini-3.8-flash` (`GEMINI_MODEL`) with a response schema and low thinking. Each constraint is marked as stated or assumed and stays editable. A rule-based parser takes over if Gemini is unavailable.
- **Planning agent:** `apps/api/src/planning/agent.ts` drives Gemini with function calling and six tools: `search_place`, `find_huts`, `route_stage` (BRouter), `find_long_trails`, `search_web` (Tavily) and `submit_plan`. The result is measured and explained as "fits because / does not fit because" by `packages/planning`.
- **Spoken briefing:** `apps/api/src/briefing/routes.ts` sends only numbered facts from the saved tour (`packages/briefing`) and asks Gemini to rephrase them. The answer is accepted only when every number and time appears in the cited facts, every required fact is cited and no reassuring word ("sicher", "safe", "harmless" …) appears; otherwise a deterministic template is used.
- **Gear and food:** `apps/api/src/supplies` uses Gemini with structured output for the gear list and meal plan, with Tavily results as context.

## Google Cloud and Google Weather API

- **Cloud Run** (`europe-west3`) serves the web app and the API from one container (`deploy/gcp/Dockerfile`, `deploy/gcp/server/server.mjs`), built by **Cloud Build** from a `git archive`.
- **Cloud Storage** bucket `wander-bbh-2026-models` holds the trained GGUF and the offline voice weights. `/models/*` on the app redirects there; objects are readable by name, not listable (`deploy/gcp/bucket.sh`).
- **Secret Manager** holds every provider key and the database URL, mounted at runtime for a service account without project roles (`deploy/gcp/secrets.sh`, `deploy/gcp/SECURITY.md`).
- **Cloud SQL** (PostgreSQL 17) stores accounts, profiles, gear and saved tours, attached through the Cloud SQL connector (`deploy/gcp/deploy.sh`, `apps/api/src/persistence/postgres.ts`).
- **Google Weather API:** `apps/api/src/providers/google-weather.ts` calls `forecast/hours:lookup` for each stage waypoint up to arrival. It is shown as its own single-run model next to the ensembles, never mixed into the run shares. Responses are cached 30 minutes, capped per day, and in saved tours the values are hidden after one hour as the Maps terms require (`packages/offline/src/source-limits.ts`).

## Vonage

- **Verify v2:** `apps/api/src/auth/vonage.ts` sends an SMS code as the second factor at sign-up and sign-in. Code requests are limited per IP. Local test mode simulates it with code `000000`.
- **Messages API (SMS):** `apps/api/src/share/sms.ts` sends the shared tour plan to the hiker's emergency contact ("Ohne Meldung bis …: Notruf 112 oder Rega 1414 anrufen") and an arrival message on **Bin angekommen**. Texts stay within GSM-7, at most 6 SMS per account and hour, and test mode is the default (`SHARE_SMS_MODE=live` sends real SMS).

## Tavily

- **Planning sources:** `tavilySources` in `apps/api/src/planning/providers.ts`, used by the agent's `search_web` tool, finds pages about huts and destinations (season, closures). A page counts as context for the plan, never as proof, and is listed as a source.
- **Gear and food:** `tavilySearch` in `apps/api/src/supplies/providers.ts` finds products and shops for the gear and food plan; searches are counted and cached per run.

## Open source and open data

LFM2.5 (Liquid AI), llama.cpp, wllama, whisper.cpp, MapLibre GL JS, React, Vite, Fastify, Zod, PGlite. OpenStreetMap (Overpass, Photon, Nominatim), BRouter, OpenTopoMap and OpenFreeMap tiles, Open-Meteo (ensembles, ERA5), MET Norway, SLF and Euregio avalanche bulletins, swisstopo elevation, BAKOM coverage maps, opentransportdata.swiss timetables. Licences of the Kesch-Trek data are in `apps/web/public/examples/README.md`.
