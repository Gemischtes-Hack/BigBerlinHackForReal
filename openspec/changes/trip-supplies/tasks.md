## 1. Delivery

- [x] 1.1 `@wander/supplies`: TripSummary, questionnaire, energy estimate, gear rules, owned matching, meal-plan and tier validators with tests.
- [x] 1.2 API: `request.account`, per-account profile and gear store, `/profile`, `/gear`, `/supplies/gear`, `/supplies/meals` with stubbed-provider tests.
- [x] 1.3 Web: `#profil` with Profil and Mein Gear, account menu link, `<TripSupplies trip />` with Ausrüstung and Verpflegung tabs, Probelauf with a sample trip.

## 2. Handoff

- [x] 2.1 Acceptance check: `node --test` in `packages/supplies` and `apps/api`, `e2e/profile-supplies.spec.ts` (stubbed API), and by hand with `WANDER_DEV=1` and real keys: fill the profile, add gear, „Ausrüstung prüfen“ and „Verpflegung planen“ in the Probelauf; every product links to its source.
- [x] 2.2 Integrator: map a planned or saved tour to `TripSummary` (days, overnight type, forecast min temperature and rain) and mount `TripSupplies` in planner and map. Done: `apps/web/src/supplies/trip.ts` + `SuppliesDialog.tsx` („Ausrüstung & Essen“ in planner and tour header).
- [ ] 2.3 Offline: keep the last gear and meal result with a saved tour so the shopping list opens without reception.
