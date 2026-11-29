## 1. Account data and library

- [x] 1.1 Wire PostgreSQL for local integration and hosted persistence. Implement and verify the account/profile migration with synthetic data.
- [x] 1.2 Add account-scoped plan, route and result storage and list, open, save and delete operations. Persist completed generations and supply results before success. Verify isolation, idempotent plan writes and concurrent supply results.
- [ ] 1.3 Integrate Meine Touren and the gear/meal dialog, and device download badges. Verify across two browsers, tab switches, failed regeneration and account switching using synthetic accounts.

## 2. Planner and route conditions

- [x] 2.1 Reject drafts of the wrong duration, attempt three distinct measured alternatives, and test the duration, alternative count and failed-stage paths.
- [ ] 2.2 Add bounded forecast and route-evidence request management, source and coverage telemetry without coordinates, and replay cases for 429, Overpass timeout, stale data and out-of-region bulletins.
- [ ] 2.3 Implement the historical seasonal path with units, provenance and coverage. Verify a tour six months in advance and the same tour inside the dated forecast horizon. Record a WeatherNext comparison decision before any provider switch.
- [ ] 2.4 Start at Planen, fix narrow-screen controls, remove Regionen from navigation, and render compact route conditions and departure editing. Verify direct links, narrow layouts, keyboard and accessible status text.

## 3. Map downloads and field use

- [ ] 3.1 Select and document tile, imagery and terrain sources and their terms. Reproduce the satellite failure in and outside Switzerland. Verify Einfach and Satellit in supported regions and a clear fallback.
- [ ] 3.2 Package the base map corridor with style dependencies, route, profile and exportable evidence and supply results. Verify a complete pack, an interrupted refresh, a legacy pack and the absence of satellite requests.
- [ ] 3.3 Make the downloaded map central in Unterwegs and keep questions, location state, citations and emergency actions usable offline.

## 4. Handoff

- [ ] 4.1 Run `npm run spec:check` and the smallest affected API, shared-package and web checks for each increment. Publish a two-browser sync run and an iPhone airplane-mode cold launch with device, build, network state, displayed data age, and outcome.
- [x] 4.2 Update `docs/product-status.md`, startup instructions and the delivery plan from observed results, including unresolved coverage and verification gaps.

The account migration and two independent authenticated Fastify instances were verified against temporary PostgreSQL using synthetic data. See the device record for the browser run and pending phone acceptance. [Offline acceptance](../../../docs/offline-acceptance.md)

## 5. Field feedback

- [x] 5.1 Verify optional planner fields, readable map header, thinner route strokes, one saved library and explicit start navigation on a narrow viewport.
- [ ] 5.2 Verify the default OpenFreeMap download and cold-open a downloaded route on an actual phone.
- [x] 5.3 Use the shared PostgreSQL schema for both persistence modes, with embedded PostgreSQL for loopback development.
- [x] 5.4 Verify independent weather fallback, steep winter passages with and without usable wind and snow data, and missing coverage states.
- [ ] 5.5 Verify MapTiler imagery and shared terrain controls. Local Chrome passed with the browser key. Hosted verification with a site-restricted key remains open.
- [x] 5.6 Verify the real tile download in Chrome with and without service worker control, the stored POI popup, and the offline companion’s dated weather sample.
- [ ] 5.7 Compare the live global ensemble against an independent provider trial across representative regions. Verify variable coverage, access limits and the permission to retain forecast snapshots.
- [x] 5.8 Store the start shift and stage with the account tour (`PATCH /api/tours/:id/settings`), serve the tour with the shift applied, and refresh an older downloaded copy online. Verified with two browser contexts on one account.
