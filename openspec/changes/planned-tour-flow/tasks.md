## 1. Delivery

- [x] 1.1 App header with all sections and the account menu; voice input inside the planner.
- [x] 1.2 Planned alternative → contract tour → map with the live start check.
- [x] 1.3 Save a planned tour for offline use from the map; it appears in the library and opens from device storage.

## 2. Handoff

- [x] 2.1 Acceptance check: `e2e/planned-tour.spec.ts` (stubbed API) and by hand with `npm run dev`: plan "Tageswanderung von Zermatt zum Schwarzsee", „Auf der Karte prüfen“, „Offline speichern“, open it under Meine Touren.
- [ ] 2.2 On an iPhone: save a planned tour, switch to airplane mode, reopen it from Meine Touren and record device and network state.
- [ ] 2.3 Base map tiles for planned tours (offline base map in docs/feature-backlog.md).
