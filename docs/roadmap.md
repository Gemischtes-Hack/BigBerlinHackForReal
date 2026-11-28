# Delivery board

A owns map and interaction, B owns planning and evidence, C owns offline and access. Letters designate seats the team can claim. Start B on the contract, A on the map shell and C on the storage/device spike. Share one synthetic Zermatt → Schwarzsee fixture as soon as its schema stabilizes. A dependency gates integration; stubbed work can begin earlier.

**Status as of 28 Nov 2026, 18:00 CET.** Submission deadline: Sunday 29 Nov, 14:00. Update the row of your change in the same PR that changes its status, claim or task count. Task counts are ticked boxes in the change's tasks.md on its most advanced branch.

| Change | Lane | Partner | Claim | PR | Status | Tasks | Integrates after |
|---|---|---|---|---|---|---|---|
| [tour-contract](../openspec/changes/tour-contract/tasks.md) | B | – | #1 | #4 | Merged | 3/3 | None |
| [map-workspace](../openspec/changes/map-workspace/tasks.md) | A | – | #2 | #13 | Merged | 3/3 | tour-contract |
| [route-planning](../openspec/changes/route-planning/tasks.md) | B | Gemini, Tavily | #18 | #30 | Merged; UI under `#plan`. Stages, kit and GPX intake open | 3/6 | tour-contract |
| [forecast-assessment](../openspec/changes/forecast-assessment/tasks.md) | B | – | #6 | #12, #15 | Merged; start check under `/?forecast=1`. P1–P6 decided on #12 | 1/4 | tour-contract |
| [offline-tours](../openspec/changes/offline-tours/tasks.md) | C | – | #3 | #11, #17 | Merged; library under `#/`. iPhone airplane-mode check pending | 1/3 | tour-contract |
| [companion-model](../openspec/changes/companion-model/tasks.md) | C | Distil Labs (track) | #5 | #10 | Tooling merged. Training runs and measurements pending | 3/7 | None |
| [field-companion](../openspec/changes/field-companion/tasks.md) | C | Distil Labs (model on device) | #8 | #9, #14 | Merged; companion under `#/unterwegs`. Phone acceptance pending | 6/8 | offline-tours |
| [private-access](../openspec/changes/private-access/tasks.md) | C | Vonage | #19 | #27 | Merged; real SMS verified for the original demo gate. Account sign-in supersedes that gate | 3/3 | tour-contract |
| [user-accounts](../openspec/changes/user-accounts/tasks.md) | C | Vonage | – | #45 | Merged; hosted Vonage run pending | 4/6 | private-access |
| [planned-tour-flow](../openspec/changes/planned-tour-flow/tasks.md) | A, B, C | – | – | #45 | Merged; iPhone airplane-mode check and offline base map pending | 4/6 | route-planning, forecast-assessment, offline-tours, user-accounts |
| [map-basemaps](../openspec/changes/map-basemaps/tasks.md) | A | – | – | #45 | Merged; gestures on real devices pending | see tasks | map-workspace |
| [multi-day-planning](../openspec/changes/multi-day-planning/tasks.md) | B | Gemini, Tavily | – | #45 | Merged; group size into pace pending | see tasks | route-planning, planned-tour-flow |
| [route-hazards-pois](../openspec/changes/route-hazards-pois/tasks.md) | B, C | – | – | #45 | Merged; contract 1.1.0 adds optional `pois` | see tasks | tour-contract, planned-tour-flow |
| [trip-supplies](../openspec/changes/trip-supplies/tasks.md) | B | Gemini, Tavily | – | #45 | Merged; results currently require a connection | see tasks | user-accounts, multi-day-planning |
| [voice-input](../openspec/changes/voice-input/tasks.md) | A | Gradium | #20 | #26, #45 | Merged; voice input is available in `#plan` | see tasks | route-planning |
| [regional-evidence](../openspec/changes/regional-evidence/tasks.md) | B | – | #22 | #31 | Merged; under `#regional`. Full region matrix open | 5/8 | forecast-assessment |
| [terrain-world](../openspec/changes/terrain-world/tasks.md) | A | – | #23 | #29 | Merged; 3D, slope legend, 2D fallback. Walk mode and simulations open | 4/9 incl. subtasks | map-workspace, forecast-assessment |
| [native-field](../openspec/changes/native-field/tasks.md) | C | – | #24 | #28 | Spike merged; Swift pack check. App never built (no Xcode) | 2/8 incl. subtasks | field-companion |
| [community-routes](../openspec/changes/community-routes/tasks.md) | B | – | #21 | #25 | Merged; API only, identity stub until wired to private-access | 5/7 | private-access, route-planning |
| [watch-and-fitness](../openspec/changes/watch-and-fitness/tasks.md) | C | – | – | – | Unclaimed (out of scope for this event) | 0/3 | native-field, voice-input |

Features from the November prototype that no change covers yet are listed in the [feature backlog](feature-backlog.md).

## Screens

The map workspace is the start page. The app header links to the other sections and the account menu opens **Profil & Gear**. The map settings popover links to the start check.

| Address | Screen | Needs apps/api |
|---|---|---|
| `/` | Map workspace with profile, hazards and playback | No |
| `/?forecast=1` | Start check with departure shift | Yes (answers from a recording without keys) |
| `#plan` | Sentence to editable fields and measured alternatives | Yes (Gemini, BRouter, Tavily) |
| `#voice` | Planner with spoken trip input | Yes (Gradium) |
| `#/` | Offline library, tour view, `#/diagnose` | No, once saved |
| `#/unterwegs` | Field companion and 112 view | No |
| `#regional` | Regional bulletins, glaciers, huts | Yes |

Run `npm run dev` for local account sign-in with a simulated SMS code. See the [README](../README.md#api-and-signed-in-web-demo) for hosted sign-in.

## Merging

Merge with **Create a merge commit**. Retarget stacked PRs to main before deleting their base branch: deleting it closes them. Never merge package-lock.json by hand; regenerate it with `npm install --package-lock-only --ignore-scripts`.

## Partner coverage

| Partner | Role in Wander | Change | State in code |
|---|---|---|---|
| Distil Labs | Track: on-device command model, measured base versus tuned | companion-model, field-companion | Tooling and browser runtime merged. No training run or measurement recorded in this repository yet (companion-model 1.4–1.6) |
| Vonage | Second factor for hosted access | private-access | Merged; real SMS verified on 28 Nov |
| Gradium | Transcription of spoken trip requests | voice-input | Merged; live transcription verified |
| Tavily | Source pages for huts and destinations | route-planning | Merged (task 1.5) |
| Gemini | Sentence to editable constraints (`gemini-3.8-flash`) | route-planning | Merged; live runs verified |

Gemini comes from co-host Google DeepMind and is not on the event's list of technology partners (Aikido, ClickHouse, Gradium, Tavily, Vonage).

## Demo order

Start the local test environment and open the example. Highlight a timed hazard and shift departure. Generate and compare measured alternatives. Save a tour, kill the app, disable networking and reopen it on an iPhone. Ask for remaining distance. Show the source and timestamp of the answer. Use Vonage for hosted access and Gradium for spoken trip input. If time runs short, prioritize the offline sequence and demonstrate fixture-backed capabilities with explicit labels.
