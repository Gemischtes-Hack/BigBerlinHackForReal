# Design

Sample along timed geometry. Compare ICON-CH1/CH2/D2, ICON-EU and ECMWF ensemble where available. Record deterministic versus ensemble products, run counts and horizon. Treat missing required evidence as indeterminate. Separate experimental DeepMind longer-range evidence from short-range operational forecasts.

## Proposed deviations, open for objection

These are proposals from lane B. They are implemented on `feat/forecast-assessment` so they can be tried, and they stay unmerged until the team agrees or objects.

| # | Proposal | Why | Undo cost |
|---|---|---|---|
| P1 | New workspace `packages/forecast` (`@wander/forecast`) | Business rules belong in shared packages and none of the planned ones fits: `contracts` holds schemas and `offline` holds pack handling. No new technology | Move `src/` into another package |
| P2 | Stacked on tour-contract (PR #4): the package imports tour types, `toInstant`, `haversineM` and the example from `@wander/contracts` and redefines none of them. Only the NOAA sun formulas are repeated in `packages/forecast/src/solar.ts`, because contracts keeps them inside its fixture builder and the window search needs sun times for every candidate date | Retarget to main once #4 merges, no code change | Import `solarDay` from contracts if it gets exported |
| P3 | Pace factors on walking time: normal 1.0, leisurely 1.25, child 1.5 | **Assumption.** No source; picked so the three paces differ visibly in the demo. Needs a sourced value (e.g. SAC or DIN 33466 based) before release | Change three numbers |
| P4 | Weather hazard thresholds beyond the start-rule limits (heat, cold, recent snow, storm severity, event shares) | **Assumption.** Task 1.2 asks for team review; listed under Hazards | Change constants in `src/limits.ts` |
| P5 | Contract addition: hazard category `avalanche` | The contract has evidence kind `avalanche_bulletin` but no matching hazard category. Until it exists, bulletin findings are a forecast-owned type and never reuse another category | Drop the forecast-owned type once the category exists |
| P6 | Only timed findings (with a window) can withhold a start | Permanent terrain hazards such as the fixture's exposed passage do not depend on the start time, so they would otherwise withhold every start. They stay visible on map and profile | Remove one condition |

## Placement

| Part | Workspace | Notes |
|---|---|---|
| Timeline, sampling, hazard rules, bulletin rules, start rule, windows | `packages/forecast` (`@wander/forecast`) | Portable TypeScript whose only dependency is `@wander/contracts`, so web, API and offline clients judge with the same code |
| Open-Meteo ensemble adapter, SLF bulletin adapter, recorded fallback, HTTP endpoint | `apps/api` | Fastify. Provider responses are validated and turned into the package's model input |

The package reads tour fields through `@wander/contracts` (P2) and never redefines shared fields; its own output types (model results, start verdicts, windows, bulletin findings) are new and owned here.

## Timeline

Every profile sample of the tour becomes a timed point: stage, distance, elevation, position and arrival. A departure shift moves every arrival by the same amount. Pace scales walking time within a stage and keeps stops between stages unchanged (factors in P3).

## Models

Each model is evaluated on its own. Nothing is pooled across models. All five are ensembles served by the Open-Meteo ensemble API (`ensemble-api.open-meteo.com/v1/ensemble`).

| Model | Open-Meteo id | Runs | Reach observed 28 Nov 2026 |
|---|---|---|---|
| ICON-CH1-EPS (MeteoSwiss) | `meteoswiss_icon_ch1_ensemble` | 11 | about 1.5 days |
| ICON-CH2-EPS (MeteoSwiss) | `meteoswiss_icon_ch2_ensemble` | 21 | about 5 days |
| ICON-D2-EPS (DWD) | `icon_d2_eps` | 20 | about 2.5 days |
| ICON-EU-EPS (DWD) | `icon_eu_eps` | 40 | about 5 days |
| ECMWF ENS (IFS 0.25°) | `ecmwf_ifs025_ensemble` | 51 | about 15 days |

Run counts include the control run. Reach is read from each response (last hour where every required variable is present for every run), never from this table. CH1 and CH2 stop delivering `weather_code` a few hours before their other variables, so their reach is shorter than their temperature series. No model delivers `visibility`, so fog stays unassessed. The categories `rain_on_snow` and `fog` need inputs no provider here gives and are always listed as unassessed.

A deterministic product counts as one forecast, never as runs: it can raise a hazard finding but adds nothing to an ensemble share. Experimental longer-range evidence is never part of the start rule.

A run is read at the hour of passage at the nearest anchor along the route. Anchors are the stage waypoints, requested with their own elevation so Open-Meteo downscales to that height. Temperature is interpolated between hours and corrected with 0.65 °C per 100 m from the anchor to the point's elevation. Precipitation, snowfall and gusts are taken from the hour that ends at or after the passage, because Open-Meteo reports them for the preceding hour.

## Start rule

A start is suggested only if all of these hold:

- At least one ensemble reaches every point of the tour. Ensembles that do not reach (horizon, region, missing variable) are named as not checked.
- In every reaching ensemble at least 80 % of the runs stay within all limits at every point. 79 % withholds. The comparison uses whole run counts, not floating point.
- The start is not before sunrise and at least 60 minutes of daylight remain at arrival. 59 minutes withholds.
- No timed finding of severity `hazard` applies at the time the walker passes it (P6). This includes avalanche bulletin findings.

| Limit | Value |
|---|---|
| Precipitation | ≥ 0.5 mm/h |
| Gusts | ≥ 50 km/h |
| Thunderstorm | WMO code ≥ 95, or CAPE ≥ 300 J/kg with ≥ 0.2 mm/h |
| Icing | freezing rain (WMO 56, 57, 66, 67), or ≤ 0 °C after ≥ 0.2 mm/h above +0.5 °C in the 12 h before |
| Daylight reserve | 60 min before sunset at the end point |
| Share of runs | 80 % in every reaching ensemble |

The share is a count of model runs, not a calibrated probability. Output never calls a start safe. A suggestion names its evidence, the weakest model's share and what was not checked.

## Hazards

Weather findings are computed per model and carry that model's evidence id. Continuous quantities use the model's central values at the passage: median temperature, median precipitation and snowfall, 90th percentile gusts. Events use the share of runs that meet the event. Each finding is a contract `Hazard` with stage interval, window, severity and evidence; neighbouring points with the same model, category and severity merge into one interval, and the window spans the hours that produced it.

| Category | Caution | Hazard |
|---|---|---|
| storm | p90 gust ≥ 50 km/h | p90 gust ≥ 70 km/h (P4) |
| lightning | — | thunderstorm limit met by ≥ 20 % of runs (P4) |
| icing | icing limit met by ≥ 20 % of runs (P4) | freezing rain in ≥ 20 % of runs (P4) |
| heat | median ≥ 30 °C (P4) | — |
| cold | median ≤ −10 °C (P4) | — |
| recent_snow | median snowfall ≥ 5 cm in the 24 h before passage (P4) | — |
| darkness | less than 60 min daylight reserve at arrival | passage before sunrise or after sunset |

Terrain categories (`steep_trail`, `exposure`, `via_ferrata`, `glacier`, `scree`) come from route and terrain evidence and are passed through from the tour unchanged. Categories that a missing source would have judged go to `unassessed` with a German reason.

## Avalanche bulletin

The SLF bulletin (`aws.slf.ch/api/bulletin/caaml/de/geojson`, CAAML v6 with region geometry) is the first regional adapter. Every timed point is placed in a bulletin region by point-in-polygon. A danger rating applies to a point inside the rating's elevation band; without one, it applies inside the elevation bands of the bulletin's avalanche problems. Slope aspect is not modelled, so a rating counts for every aspect.

| Level at passage, inside its band | Output |
|---|---|
| 3 (considerable) or higher | avalanche finding of severity `hazard`, window = bulletin validity |
| 1 or 2, or any level outside its band | bulletin context with level, band and problems, never a finding |
| no bulletin valid at passage | avalanche listed as not checked, start not withheld |

Bulletin output is a forecast-owned type until the contract has an `avalanche` category (P5). Other regions (Austria, Italy, France) need their own adapters and belong to `regional-evidence`.

## Windows

Candidate dates are the next 15 local days in `tour.timeZone`, today first. Candidate starts run from 04:00 to 16:00 every 15 minutes in local wall-clock time, converted to UTC with the zone's rules on that date; starts already in the past are skipped. Consecutive suggested starts form a window. Windows are ranked by the weakest ensemble share, then daylight reserve, then date. A day without a window states the reasons of its closest start: the one with the fewest reasons, then the highest weakest-ensemble share, earliest on a tie. Tour hazards whose window lies entirely outside the walk (such as a planner snapshot from another day) are left out of that start's output; permanent ones always stay.

## Integration

tour-contract. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.
