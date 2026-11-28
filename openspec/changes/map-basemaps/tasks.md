## 1. Delivery

- [x] 1.1 Basemap switcher Topo, Swisstopo, Luftbild, Einfach with credits; Topo as default on the map and in the planner.
- [x] 1.2 Swisstopo falls back to Topo outside Switzerland (transparent blank tiles, coverage notice).
- [x] 1.3 Dark mode dims printed maps slightly; route casing on every basemap.
- [x] 1.4 Free 3D camera: right-drag, Ctrl+drag, ⌘+drag, two fingers, Shift+arrows, 85° pitch, compass, one-time hint.

## 2. Handoff

- [x] 2.1 `e2e/map-basemaps.spec.ts` (offline: controls, route on every basemap, ⌘+drag) and `src/map/basemaps.test.ts`; screenshots with live tiles by hand.
- [ ] 2.2 On an iPhone and a Mac trackpad: two-finger turn and tilt, ⌘+drag; record device and network state.
- [ ] 2.3 Offline packs: decide whether packs should cache the Topo basemap (OpenTopoMap forbids bulk downloads; swisstopo recommends its download service).
