# Wander: architecture for the jury

This page describes the system as submitted. Ownership of each workspace is in the team's [architecture notes](../architecture.md), current behaviour in [Product status](../product-status.md).

## Overview

```mermaid
flowchart LR
  subgraph Phone["Phone or browser (works offline)"]
    UI["Web app<br/>React, Vite, MapLibre"]
    SW["Service worker<br/>app shell, tiles, voice files"]
    Store["Device storage<br/>IndexedDB, OPFS, Cache API"]
    Comp["Field companion<br/>rules → model → answer"]
    LLM["wllama 2.3.7<br/>trained GGUF (229 MB)"]
    Voice["whisper.cpp tiny.en<br/>Gradium Phonon"]
    UI --> Comp --> LLM
    Comp --> Voice
    UI <--> Store
    SW <--> Store
  end

  subgraph iOS["Native iPhone app (no network calls)"]
    Swift["SwiftUI + WanderCore"]
    Metal["llama.cpp with Metal<br/>trained GGUF"]
    AppleSTT["Apple speech<br/>on device"]
    PhononCM["Phonon<br/>Core ML"]
    Swift --> Metal
    Swift --> AppleSTT
    Swift --> PhononCM
  end

  subgraph GCP["Google Cloud (europe-west3)"]
    Run["Cloud Run<br/>server.mjs + Fastify API"]
    SM["Secret Manager"]
    SQL["Cloud SQL<br/>PostgreSQL 17"]
    GCS["Cloud Storage<br/>model bucket"]
    SM -. runtime env .-> Run
    Run --> SQL
  end

  subgraph Providers["Providers (server-side only)"]
    Gemini["Gemini API"]
    Tavily["Tavily"]
    Gradium["Gradium STT / TTS"]
    Vonage["Vonage Verify + Messages"]
    GW["Google Weather API"]
    Open["Open data: OSM, Overpass,<br/>BRouter, Photon, Open-Meteo,<br/>MET Norway, SLF, Euregio"]
  end

  UI -- "/api/* (same origin)" --> Run
  UI -- "/models/* → 302" --> GCS
  Run --> Gemini & Tavily & Gradium & Vonage & GW & Open

  subgraph Train["Training (offline, not shipped)"]
    Seed["Seed sentences<br/>open-weight models"]
    Distil["Distil Labs<br/>teacher → student"]
    Eval["Frozen test sets<br/>phone decoding"]
    Seed --> Distil --> Eval
  end
  Distil -- "GGUF Q4_K_M" --> GCS
  Distil -- "GGUF Q4_K_M" --> Metal
```

## Workspaces

| Path | Stack | Role in the submission |
|---|---|---|
| `apps/web` | React, TypeScript, Vite, MapLibre GL JS, Radix UI | Planning, map, start check, My tours, offline download, field companion (`src/companion`), voice (`src/voice`), briefing, share |
| `apps/api` | Node 24, TypeScript, Fastify | Accounts, saved tours, planning agent, forecast and regional evidence, voice, briefing, share. Every provider call and key lives here |
| `apps/ios/Companion` | SwiftUI, Swift Package Manager, llama.cpp xcframework, Core ML | Native field companion for the iPhone, fully offline |
| `packages/contracts` | TypeScript, Zod | Versioned tour and evidence schemas, shared fixtures |
| `packages/planning`, `forecast`, `regional`, `supplies` | TypeScript | Route measurement, start check, hazard evidence, gear and food rules |
| `packages/offline` | Portable TypeScript | Pack validation and the companion engine: emergency rules, constrained decoding, command parser, answers (`src/companion`) |
| `packages/briefing`, `share` | TypeScript | Facts for the spoken briefing, frozen share snapshot |
| `tools/companion-training` | TypeScript, Python | Command schema, seed checks, Distil export, grammar, evaluation |
| `tools/voice-whisper` | Shell, patch | Rebuilds the whisper.cpp WebAssembly runtime |
| `deploy/gcp` | Bash, Node | Cloud Run deploy, secrets, bucket, rate-limited production server |

## Online planning path

1. **Request.** `POST /api/planning/*` (`apps/api/src/planning/routes.ts`). Gemini (`gemini-3.8-flash`, low thinking) reads the free text into constraints with a JSON schema. Each field is marked as stated or assumed. Without Gemini, a rule-based parser takes over.
2. **Agent.** `apps/api/src/planning/agent.ts` gives Gemini six tools: `search_place` (Photon, Nominatim), `find_huts` (Overpass), `find_long_trails`, `route_stage` (BRouter on OpenStreetMap), `search_web` (Tavily) and `submit_plan`. The agent returns distinct alternatives, and `packages/planning` measures each one (distance, ascent with hysteresis, DIN walking time).
3. **Evidence.** `apps/api/src/forecast` and `providers/` fetch Open-Meteo ensembles (ECMWF ENS and others), MET Norway, Google Weather and ERA5 seasonal values. `packages/forecast` keeps each model separate and proposes a start only when the configured share of runs in every model fits, with a daylight reserve. `apps/api/src/regional` adds the SLF and Euregio avalanche bulletins, steep terrain and huts.
4. **Save.** Account tours go into PostgreSQL (`apps/api/src/persistence`). The offline download writes a pack (route, profile, vector tiles of the corridor, evidence with source and time, places, ways down, timetables) into IndexedDB and Cache Storage.

## Offline field path (browser)

```mermaid
sequenceDiagram
  participant H as Hiker
  participant W as whisper.cpp (WASM)
  participant R as Emergency rules
  participant M as Trained model (wllama)
  participant A as Answer engine
  participant P as Phonon (WASM)
  H->>W: tap and speak (English offline)
  W->>R: transcript
  alt emergency words
    R-->>H: emergency screen, model not asked
  else
    R->>M: sentence, system prompt "Befehl als JSON."
    M->>A: one JSON command, grammar-constrained
    A->>A: compute from the stored tour (stage, position, clock)
    A-->>H: answer card + focus on the map
    A->>P: answer text
    P-->>H: spoken answer
  end
```

- **Model runtime.** wllama 2.3.7, single-threaded WebAssembly, so no cross-origin isolation is needed and map tiles and the model bucket keep loading. Newer wllama versions hang on iOS Safari while loading.
- **Constrained decoding.** `packages/offline/src/companion/constrained.ts` restricts every token to the command grammar (`tools/companion-training/grammar/command.gbnf`), so the output is always one of the allowed command lines. Fixed text between fields is forced; the last token of forced text is left to the model (token healing, see the [model card](model-card.md#decoder-fix-token-healing)).
- **Unsure model.** When the model's least likely pick is far down its ranking and the rules read another command, the companion asks to rephrase instead of answering a different question. Emergencies are never downgraded.
- **Answers.** `packages/offline/src/companion/answer.ts` computes every answer from the stored tour: remaining distance and time per stage, daylight reserve, water, huts, stops with the last departure, ways down, hazard stretches, reception gaps, peaks, the stored avalanche bulletin and tomorrow's stage. Each answer has an `AnswerFocus` that `apps/web/src/map/focus.ts` draws on the map.
- **Model storage.** `apps/web/src/companion/model-store.ts` downloads the GGUF in 16 MB parts into OPFS (Cache API on WebKit without OPFS) and resumes with Range requests.
- **Voice.** Offline speech to text uses whisper.cpp tiny.en; the spoken answer uses Gradium Phonon (`phonon-tts` 0.8.0). Only one of them is in memory next to the model at a time. Online, the Gradium API transcribes and speaks.

## Native iPhone app

`apps/ios/Companion` runs the same loop without any network call: Apple speech recognition on the device (en-US, never Apple's servers), the emergency rules, the trained GGUF in llama.cpp with Metal (official b12774 xcframework, pinned by checksum), the answer engine in `WanderCore`, and Phonon on the Neural Engine (Core ML). An offline MapLibre map shows the part of the tour the answer is about. The prompt and grammar are synced from `tools/companion-training/src/schema.ts` with `scripts/sync-prompt.sh`.

Why native next to the browser version: llama.cpp with Metal, Apple's on-device recognizer and Core ML are not reachable from Safari. The same model answers in 30–130 ms natively on an iPhone 14 and in about 2 s in iPhone Safari.

## Companion training pipeline

Details in the [model card](model-card.md).

1. `tools/companion-training/src/schema.ts`: 13 commands, their fields and the task description.
2. Seed sentences written by open-weight models, checked by `seed/check.ts` against the test sets.
3. `export/distil.ts` writes the Distil Labs upload folder (train, platform test, task description, config).
4. Distil Labs: teacher evaluation, synthetic data generation with an open-weight teacher, fine-tuning of the student (LFM2.5-350M, LFM2.5-1.2B), download of the adapter.
5. Merge and quantise to GGUF Q4_K_M with llama.cpp b12774.
6. `eval/run.ts` scores any OpenAI-compatible server against the frozen test sets with the same decoding as the phone.

## Hosting

One Cloud Run service in `europe-west3` (`deploy/gcp`). Cloud Build builds the image from a `git archive` of the chosen commit, so uncommitted files are never uploaded.

- `deploy/gcp/server/server.mjs` serves the built web app with security headers, routes `/api/*` to the same Fastify app as `apps/api`, applies rate limits and redirects `/models/*` to the public model bucket.
- **Cloud Storage** bucket `wander-bbh-2026-models`: the trained GGUF and the five offline voice files, readable by name, not listable, immutable cache headers.
- **Secret Manager** holds every provider key and the database URL, mounted at runtime for a service account without project roles.
- **Cloud SQL** (PostgreSQL 17, `db-f1-micro`) stores accounts, profiles, gear and saved tours. The connection through the Cloud SQL socket comes with the hosting follow-up PR #73.
- Min 1 / max 3 instances, 2 GiB each, during judging.

See [security](security.md) for keys and limits, and `deploy/gcp/README.md` for the deploy steps.
