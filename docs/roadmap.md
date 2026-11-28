# Delivery board

A owns map and interaction, B owns planning and evidence, C owns offline and access. Letters designate seats the team can claim. Start B on the contract, A on the map shell and C on the storage/device spike. Share one synthetic Zermatt → Schwarzsee fixture as soon as its schema stabilizes. A dependency gates integration; stubbed work can begin earlier.

**Status as of 28 Nov 2026, 16:30 CET.** Submission deadline: Sunday 29 Nov, 14:00. Update the row of your change in the same PR that changes its status, claim or task count. Task counts are ticked boxes in the change's tasks.md on its most advanced branch.

| Change | Lane | Partner | Claim | PR | Status | Tasks | Integrates after |
|---|---|---|---|---|---|---|---|
| [tour-contract](../openspec/changes/tour-contract/tasks.md) | B | – | #1 | #4 | Ready to merge; A and C reviewed it as consumers | 3/3 | None |
| [map-workspace](../openspec/changes/map-workspace/tasks.md) | A | – | #2 | #13 | Ready to merge after #4 | 3/3 | tour-contract |
| [route-planning](../openspec/changes/route-planning/tasks.md) | B | Gemini, Tavily | – | – | **Unclaimed.** #12 already bootstraps Fastify in apps/api | 0/6 | tour-contract |
| [forecast-assessment](../openspec/changes/forecast-assessment/tasks.md) | B | – | #6 | #12, #15 (draft, UI) | #12 waits for a team decision on P1–P6. #15 is built on an older #12 and must be rebased | 1/4 | tour-contract |
| [offline-tours](../openspec/changes/offline-tours/tasks.md) | C | – | #3 | #11 | PR open; overlaps #13 in apps/web. iPhone airplane-mode check pending | 1/3 | tour-contract |
| [companion-model](../openspec/changes/companion-model/tasks.md) | C | Distil Labs (track) | #5 | #10 | Tooling PR open, independent. Training runs and measurements pending | 3/7 | None |
| [field-companion](../openspec/changes/field-companion/tasks.md) | C | Distil Labs (model on device) | #8 | #9, #14 (draft, screen) | PRs open; #14 is stacked on #13, #11 and #9 | 6/8 | offline-tours |
| [private-access](../openspec/changes/private-access/tasks.md) | C | Vonage | – | – | **Unclaimed** | 0/3 | tour-contract |
| [voice-input](../openspec/changes/voice-input/tasks.md) | A | Gradium | – | – | **Unclaimed** | 0/2 | route-planning |
| [regional-evidence](../openspec/changes/regional-evidence/tasks.md) | B | – | – | – | Unclaimed | 0/3 | forecast-assessment |
| [terrain-world](../openspec/changes/terrain-world/tasks.md) | A | – | – | – | Unclaimed | 0/3 | map-workspace, forecast-assessment |
| [native-field](../openspec/changes/native-field/tasks.md) | C | – | – | – | Unclaimed | 0/3 | field-companion |
| [community-routes](../openspec/changes/community-routes/tasks.md) | B | – | – | – | Unclaimed | 0/2 | private-access, route-planning |
| [watch-and-fitness](../openspec/changes/watch-and-fitness/tasks.md) | C | – | – | – | Unclaimed | 0/3 | native-field, voice-input |

Features from the November prototype that no change covers yet are listed in the [feature backlog](feature-backlog.md).

## Merge order

Every open PR contains #4's commits, so #4 goes first. Merge with **Create a merge commit**, never squash or rebase: the stacked branches already contain the original commits, and a squash turns them into conflicts. After #4 merges, delete `feat/tour-contract` so that GitHub retargets #9 and #12 to main.

Every pair of PRs conflicts in package-lock.json. Never merge the lockfile by hand. Update the branch from main, run `npm install --package-lock-only --ignore-scripts` and commit the result.

| Step | PR | Change | Before merging |
|---|---|---|---|
| 1 | #4 | tour-contract | Nothing; delete the branch afterwards |
| 2 | #10 | companion-model tooling | Nothing; independent of every other PR |
| 3 | #13 | map-workspace | Update from main |
| 4 | #11 | offline-tours | Update from main. Six files overlap with #13 (`apps/web/index.html`, `package.json`, `src/App.tsx`, `src/main.tsx`, `vite.config.ts`, lockfile). Adopt the resolution already made on `stack/field-companion-ui-base` |
| 5 | #12 | forecast-assessment | Team accepts or rejects P1–P6. Merging it makes CI run `npm run check` for every workspace |
| 6 | #9 | field-companion logic | Update from main; overlaps #11 in `packages/offline` and `apps/web/package.json`, resolved on the same stack branch |
| 7 | #14 | field-companion screen | Retarget to main and rebase after #13, #11 and #9 |
| 8 | #15 | forecast-assessment UI | Rebase onto main after #12: it merged #12 before #12 was rewritten, and 24 files now differ |

Steps 2 and 5 do not depend on 3, 4 or 6 and can move earlier.

## Partner coverage

The primary track is Going Offline by Distil Labs. Each side challenge needs a working path in the demo, not only a mention in a spec. Server-side keys go into apps/api/.env.local (see `.env.example`); the training tooling reads its own `tools/companion-training/.env.local`.

| Partner | Role in Wander | Change | State in code |
|---|---|---|---|
| Distil Labs | Track: on-device command model, measured base versus tuned | companion-model, field-companion | Export and evaluation tooling in #10; browser runtime in #9. No training run or measurement recorded in this repository yet (companion-model 1.4–1.6) |
| Vonage | Second factor for hosted access | private-access | Spec only |
| Gradium | Transcription of spoken trip requests | voice-input | Spec only |
| Tavily | Source pages for huts and destinations | route-planning | Spec only (task 1.5) |
| Gemini | Sentence to editable constraints | route-planning | Spec only (task 1.1); optional cloud teacher config in #10 |

Gemini comes from co-host Google DeepMind and is not on the event's list of technology partners (Aikido, ClickHouse, Gradium, Tavily, Vonage).

## Demo order

Open the example without keys. Highlight a timed hazard and shift departure. Generate and compare measured alternatives. Save a tour, kill the app, disable networking and reopen it on an iPhone. Ask for remaining distance. Show the source and timestamp of the answer. Use Vonage for hosted access; bring in Gradium voice once typed planning works. If time runs short, prioritize the offline sequence and demonstrate fixture-backed capabilities with explicit labels.
