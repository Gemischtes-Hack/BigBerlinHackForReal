## 1. Contract

- [x] 1.1 Optional `pois` in `wander.tour` 1.1.0 with integrity checks and `poi` features in `toGeoJson`; 1.0 documents still read; published example unchanged.

## 2. Rules and providers

- [x] 2.1 Terrain rules, interval merging, place selection and along-route projection in `@wander/regional` with `node --test` tests.
- [x] 2.2 `enrichTour` in `apps/api` (Overpass corridor query, Terrarium slope) called at the end of `plannedTour`; unreachable sources become unavailable evidence and unassessed stretches.
- [x] 2.3 `POST /planning/enrich` and `POST /planning/annotate` on the same code path.

## 3. Web

- [x] 3.1 Map workspace: place markers, callout, profile dots and the "Entlang der Route" list; terrain hazards in inspector, profile and map.
- [x] 3.2 Planner map: hazard stretches and places of the selected variant.
- [x] 3.3 Offline tour screen: saved places by km and on the profile.

## 4. Handoff

- [x] 4.1 Checked in Chromium with a real planned tour ("Tageswanderung von Zermatt zum Schwarzsee"): hazards and places in the planner, on the map, and offline after saving (device offline in the browser context, dev server).
- [ ] 4.2 On an iPhone: save a planned tour with places, switch to airplane mode, reopen it and record device and network state.
- [ ] 4.3 Show places on the companion and native-field screens.
- [ ] 4.4 A contract category for poorly visible paths (needs a coordinated enum change across lanes).
