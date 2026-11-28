## 1. Shared logic

- [x] 1.1 Intent fields days, groupSize, children; rule extraction ("3 Tage", "zu viert", "mit 2 Kindern"); form overrides.
- [x] 1.2 Itinerary types, draft validation, per-day measurement, failed days, matches and misses.
- [x] 1.3 `tourFromItinerary`: one stage per day, 08:00 local on consecutive dates, parses as a contract tour.
- [x] 1.4 Forecast: daylight per hiking day; overnight stops keep the next day's planned start.

## 2. API

- [x] 2.1 Gemini function-calling agent with search_place, find_huts, find_long_trails, route_stage, search_web, submit_plan; progress streamed; step limit, time budget, abort on disconnect.
- [x] 2.2 Re-measure every day on BRouter (sequential, cached per run); rule fallback for one and several days without keys.
- [x] 2.3 `POST /planning/plan` accepts `trip` and `profile`; `POST /planning/tour` accepts `itineraryId` and answers `{ tour, trip }`.

## 3. Web

- [x] 3.1 Fields for days, group, children and start date beside the voice input; agent progress steps.
- [x] 3.2 Variants with a day-by-day list, overnights, totals, warnings, assumptions and planner line; map with one colour per day and numbered overnight markers.
- [x] 3.3 Trip data stored beside the planned tour; the map opens multi-day tours with the stage switcher.

## 4. Handoff

- [x] 4.1 Checks: package and API tests (agent with stubbed Gemini, rule fallback, failed day, multi-day start check), `e2e/planned-tour.spec.ts` with a two-day plan.
- [x] 4.2 Real runs with Gemini and Tavily: „3 Tage Hüttentour im Stubaital zu viert“ and „Tageswanderung von Zermatt zum Schwarzsee“, opened on the map and saved offline (desktop browser, online, Open-Meteo rate-limited).
- [ ] 4.3 Pass group size and children from `wander.planned-trips.v1` to the start check (pace) and the offline pack.
- [ ] 4.4 On an iPhone: plan a multi-day tour, save it, reopen it in airplane mode; record device and network state.
- [ ] 4.5 Reduce latency of multi-day plans (fewer agent turns, own Photon/Overpass/BRouter instances).
