# Route Hazards and Places

## Why

A planned tour reached the map without a single terrain hazard: steep slopes, demanding paths, glaciers and scree were only visible to someone who already knew the area. Huts, water, peaks and stops along the way were not part of the tour either, so a saved tour showed none of them without network.

## What Changes

- Every planned tour is checked for terrain hazards along each stage: SAC grade and via ferrata from OpenStreetMap way tags, glacier/scree/bare rock from mapped areas, slope from a Terrarium elevation model (30° caution, 35° hazard). Each hazard cites its own evidence; a source that cannot be reached becomes `unavailable` evidence plus `unassessed` stretches ("Gelände nicht geprüft"), never an empty all-clear.
- Places of interest along the route (huts, shelters, water, springs, peaks, saddles, viewpoints, toilets, stops, restaurants, campsites, parking, shops, emergency phones) are stored in the tour with distance along and off the route, so they show offline.
- **Contract minor bump `wander.tour` 1.0.0 → 1.1.0:** optional `pois` list with integrity checks and `poi` point features in `toGeoJson`. 1.0 documents still read unchanged; 1.0 readers drop `pois` with a `newer_minor` notice. The published example stays a 1.0.0 document.
- API: `enrichTour` runs at the end of `plannedTour`; `POST /planning/enrich` (`{ tour }`) and `POST /planning/annotate` (`{ coordinates }`, raw planner line) share the same path.
- Web: hazards already flow into the inspector list, profile bands and map markers; places get map markers with kind icons, a callout, profile dots and a collapsible "Entlang der Route" list. The planner map marks hazard stretches and places of the selected variant. The offline tour screen lists the saved places by km and marks them on the profile.

## Impact

Lanes A (map workspace, planner map), B (offline tour screen and packs) and the planning API. Consumers of the contract change: `@wander/forecast` (keeps terrain hazards and non-weather `unassessed` through `applyVerdict`), the offline library (stores tour.json bytes unchanged), the companion and native-field lanes (read 1.x and may show `pois`). Builds on planned-tour-flow, regional-evidence and tour-contract. Rules live in `@wander/regional`; provider calls in `apps/api`.
