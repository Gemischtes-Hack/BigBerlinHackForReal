# @wander/contracts

The tour that every lane reads: Zod schemas, inferred TypeScript types, a parser that reports what is missing, and one synthetic example tour. Nothing here needs AI, a network or credentials.

## Use it

```ts
import { parseTour, hazardPassage, localTime, type Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';

const result = parseTour(await response.json());
if (result.outcome === 'incompatible') show(result.incompatibility.explanation);
if (result.outcome === 'partial') result.gaps.forEach((gap) => show(gap.label, gap.detail));
```

The package ships TypeScript source and has no build step. Node 24 runs it directly. A browser bundle was checked with esbuild; Vite and Expo/Metro have not been tried yet. A consuming `tsconfig.json` needs `allowImportingTsExtensions`, which the root `tsconfig.base.json` sets.

Clients that do not run TypeScript read the same data as files:

| File under `fixtures/` | Content | `parseTour` outcome |
|---|---|---|
| `zermatt-schwarzsee/tour.json` | The shared example | `partial` |
| `zermatt-schwarzsee/route.geojson` | Stage lines, hazard stretches, waypoints and stops as one GeoJSON source | |
| `zermatt-schwarzsee/manifest.json` | Pack manifest for the two files above, with real sizes and SHA-256 hashes | |
| `variants/tour.complete.json` | Same tour, every source answering | `complete` |
| `variants/tour.incompatible-version.json` | A future major version | `incompatible` |

They resolve as `@wander/contracts/fixtures/zermatt-schwarzsee/tour.json`. The files are generated; change the builder in `src/fixtures/` and run `npm run fixtures:write`.

## Conventions

- **Positions** are GeoJSON `[longitude, latitude]` in WGS 84. Elevation is in the profile, not in coordinates.
- **Distances** are metres from the start of a stage. Hazards, stops, coverage and profile samples all use `stageId` plus that distance. `positionAt` and `sliceStageLine` turn a distance into map coordinates, so the profile and the map show the same place.
- **Times** are UTC instants ending in `Z`. `tour.timeZone` is an IANA zone. Show times with `localTime(instant, tour.timeZone)`, never with the device zone.
- **Units** are part of the field name: `elevationM`, `temperatureC`, `windSpeedKmh`, `precipitationMmPerH`, `freezingLevelM`.
- **Text** in `title`, `detail`, `label`, `reason` and `explanation` is German and meant for the hiker.
- **Null** means the value is unknown. A missing value is never replaced by a default.

## Evidence

Each entry in `tour.evidence` records provider, model, product, issue time, valid interval, coverage and status.

| Status | Meaning | `EVIDENCE_STATUS_LABEL_DE` |
|---|---|---|
| `ok` | Retrieved and valid when checked | geprüft |
| `stale` | Retrieved, but too old for this tour | veraltet |
| `unavailable` | Source unreachable or returned nothing usable | nicht geprüft |
| `unsupported_region` | Source does not cover the area | nicht geprüft |
| `not_checked` | Source was not queried | nicht geprüft |

The last three carry no issue time or valid interval and must give a `detail`. `coverage.intervals` lists the stretches a source answers for. Every profile sample names its weather source; `weather.values` is `null` exactly where that source has no coverage, and validation rejects a tour where the two disagree. `tour.unassessed` lists the hazard categories that could not be judged because of such a gap.

`evidenceStatusAt(evidence, now)` returns `stale` once the valid interval has ended, which is what a tour reopened offline days later should show. The example's forecasts are valid until 2026-10-11T00:00:00Z, so they read as stale today.

`synthetic: true` on a source or on the tour marks invented data. Label it in the interface.

## Places along the route (since 1.1.0)

`tour.pois` is optional. Each place has a `kind` (`hut`, `shelter`, `water`, `spring`, `peak`, `viewpoint`, `saddle`, `toilet`, `transport`, `restaurant`, `campsite`, `parking`, `shop`, `emergency_phone`), a `name` or `null`, `position`, `elevationM` or `null`, the `stageId` and `distanceM` of the nearest route point, the straight-line `offRouteM` from there, and an `evidenceId` of kind `place`. `details` carries only what the source states (`openingHours`, `website`, `phone`, `seasonal`, `drinkable`); absent or `null` means the source said nothing. Validation checks the stage, the distance and the evidence kind. `toGeoJson` adds every place as a `poi` point feature, so packs show them without network.

1.0 documents have no `pois` and still read unchanged; the published example is kept at 1.0.0 for that reason. A 1.0 reader drops `pois` from a 1.1 document with a `newer_minor` notice.

## Reading a document

`parseTour` and `parsePackManifest` never throw.

| Outcome | When | What you get |
|---|---|---|
| `complete` | Every source is `ok` with full coverage | `tour` |
| `partial` | The tour is valid and some evidence is missing, stale or partial | `tour` and `gaps` |
| `incompatible` | Other schema name, other major version, or no readable version | `incompatibility` with `code`, found and supported version, and a German `explanation` |
| `invalid` | Supported version that breaks the contract | `issues` with a path and message each |

Versions follow semver in `schemaVersion`. The major version must match. A newer minor version is read, unknown fields are dropped, and a `newer_minor` notice says so. Store the original bytes of a pack, not the parsed object, so nothing is lost when a newer tour passes through an older client.

## The example

Zermatt → Schwarzsee on Saturday 10 October 2026, departing 08:00 in `Europe/Zurich`. Place names are real. The line, elevations, weather and stops are invented and not for navigation.

| Stage | Distance | Ascent | Local time |
|---|---|---|---|
| `stage-1` Zermatt → Furi | 3003 m | 263 m | 08:00 – 09:21 |
| `stage-2` Furi → Hermetje | 1320 m | 190 m | 09:36 – 10:25 |
| `stage-3` Hermetje → Schwarzsee | 2468 m | 530 m | 10:35 – 12:40 |

- **Daylight:** sunrise 07:39, sunset 18:53, computed for the geometric horizon.
- **Missing weather:** `ev-weather-a` covers stages 1 and 2 only, so every sample on stage 3 has `values: null`. `ev-weather-b` is `unavailable`.
- **Timed hazard:** `hazard-icing` on stage 2 from 500 m to 1000 m thaws at 10:00. The planned passage runs 09:53 – 10:06, so it applies. `hazardPassage(tour, hazard, { departureShiftMin: 15 })` moves the passage to 10:08 – 10:21 and it no longer applies. `hazard-exposure` on stage 3 has no window and always applies.
- **Kit and food** reference the same stage ids. `kit-spikes` points at `hazard-icing`. The inn at Schwarzsee has `availability: "unknown"`.

## Changing the contract

Run `npm run check -w @wander/contracts`. It type-checks, confirms the fixture files match the builder and runs the tests. Agree on changes with the consuming lanes before merging: adding an optional field raises the minor version, anything a version-1 reader would misread raises the major version.
