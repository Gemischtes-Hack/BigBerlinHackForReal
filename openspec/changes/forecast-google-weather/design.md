# Design

## Source

`GET https://weather.googleapis.com/v1/forecast/hours:lookup` returns one place per request, `hours` ≤ 240 and `pageSize` ≤ 24, so a 72-hour horizon takes three pages. The adapter requests the stage waypoints, up to 12 of them, and only the hours up to arrival, rounded to whole pages. The key is sent in the `X-Goog-Api-Key` header and never placed in a URL. Units are requested as metric and checked in every hour.

| Wander field | Google field | Note |
|---|---|---|
| temperature at hour end | `temperature.degrees` of the hour starting there | Height reference not stated, so the waypoint height is assumed |
| precipitation | `precipitation.qpf` of the hour | mm |
| gusts | `wind.gust`, else `wind.speed` | km/h |
| weather code | `weatherCondition.type` | THUNDER… or `thunderstormProbability` ≥ 50 → 95, …HAIL with thunder → 96, FREEZING… → 66 |
| CAPE | none | 0, so thunderstorms come only from the condition and its probability |
| snowfall | `precipitation.snowQpf` when present | Otherwise recent snow stays unassessed for this model |

## Rules

Google publishes no run count or run time, so the product is `deterministic` with one run. The issue time is the retrieval time and its detail text says so. The existing deterministic rule applies: weather findings can be raised and can withhold a start through a timed `hazard` finding, but the product never enters a share and never replaces the missing-ensemble reason. Without a key the model is left out, not listed as missing.

Failures (HTTP errors, 429, budget, format) become `unavailable` evidence with a German reason. A 429 pauses requests for five minutes. The cache keeps responses for 30 minutes and never serves anything older.

## Terms

The Maps Platform service terms (EEA version, section on the Weather API) allow hourly forecasts to be cached for one hour. Real responses are therefore not committed as recordings. Tests use pages written from the API reference. A saved pack keeps source, retrieval time and Wander's findings, while the tour screen and offline companion hide Google values after one hour. Displays name Google Maps as the source next to the data.
