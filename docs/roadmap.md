# Delivery board

A owns map and interaction, B owns planning and evidence, C owns offline and access. Letters designate seats the team can claim. Start B on the contract, A on the map shell and C on the storage/device spike. Share one synthetic Zermatt → Schwarzsee fixture as soon as its schema stabilizes. A dependency gates integration; stubbed work can begin earlier.

| Change | Lane | Target | Integrates after |
|---|---|---|---|
| [tour-contract](../openspec/changes/tour-contract/tasks.md) | B | First merge | None |
| [map-workspace](../openspec/changes/map-workspace/tasks.md) | A | Demo | tour-contract |
| [route-planning](../openspec/changes/route-planning/tasks.md) | B | Demo | tour-contract |
| [forecast-assessment](../openspec/changes/forecast-assessment/tasks.md) | B | Demo | tour-contract |
| [offline-tours](../openspec/changes/offline-tours/tasks.md) | C | Demo | tour-contract |
| [field-companion](../openspec/changes/field-companion/tasks.md) | C | Demo | offline-tours |
| [companion-model](../openspec/changes/companion-model/tasks.md) | C | Demo | None |
| [private-access](../openspec/changes/private-access/tasks.md) | C | Demo | tour-contract |
| [voice-input](../openspec/changes/voice-input/tasks.md) | A | Demo extension | route-planning |
| [regional-evidence](../openspec/changes/regional-evidence/tasks.md) | B | Expansion | forecast-assessment |
| [terrain-world](../openspec/changes/terrain-world/tasks.md) | A | Expansion | map-workspace, forecast-assessment |
| [native-field](../openspec/changes/native-field/tasks.md) | C | Device milestone | field-companion |
| [community-routes](../openspec/changes/community-routes/tasks.md) | B | Backlog | private-access, route-planning |
| [watch-and-fitness](../openspec/changes/watch-and-fitness/tasks.md) | C | Stretch | native-field, voice-input |

## Demo order

Open the example without keys. Highlight a timed hazard and shift departure. Generate and compare measured alternatives. Save a tour, kill the app, disable networking and reopen it on an iPhone. Ask for remaining distance. Show the source and timestamp of the answer. Use Vonage for hosted access; bring in Gradium voice once typed planning works. If time runs short, prioritize the offline sequence and demonstrate fixture-backed capabilities with explicit labels.
