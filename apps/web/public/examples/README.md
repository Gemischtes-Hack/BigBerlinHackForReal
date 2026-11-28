# Kesch-Trek example tour

The Kesch-Trek is a four-stage SAC hut trek around Piz Kesch in Graubünden. It runs from Flüelapass (Chantsura bus stop) via the Grialetsch, Kesch and Es-cha huts to Preda. Everything was retrieved on 28.11.2026 between 17:09 and 17:58 UTC. The planned dates are 29.11. to 02.12.2026; the demo days are Sunday 29.11. and Monday 30.11.

The data is real: the route is computed from map data and the places come from OSM. It is not the official GPX track and is not for navigation.

## File

`kesch-trek.tour.json` is the tour in the team format `wander.tour` 1.0.0, plus the `places` and `exits` arrays proposed for 1.1 and a `prep` extension (see below). The web app serves it at `/examples/kesch-trek.tour.json`; the companion opens it with `?tour=kesch`.

It was built by a set of Python scripts (route, profile, OSM, ways down, transit, timetable, coverage) that cache every HTTP response with its retrieval time. They and the raw responses (about 29 MB) are not in this repository.

## Validation

- `parseTour` from `packages/contracts` (origin/main of 28.11., Node 22.22) returns `partial`. The only gap is weather, which is `not_checked` on purpose because the app loads the forecast live.
- All 33 places and all 58 ways down pass `PlaceSchema` and `ExitSchema` from `packages/offline/src/companion/extras.ts`, and `readExtras` accepts all of them.

## Stages

Walking time follows `packages/planning/src/measure.ts`: DIN 33466 with 4 km/h on the flat, 300 m/h up and 500 m/h down, and a 3 m hysteresis on the elevation. Elevations are swissALTI3D samples taken every 50 m.

| Stage | Measured | Official (graubuenden.ch) |
|---|---|---|
| 1 Chantsura → Grialetschhütte | 5.2 km, ↑504 ↓141 m, 2:37 h | 5.4 km, ↑506 ↓143 m, 2:30 h |
| 2 Grialetschhütte → Scalettapass → Keschhütte | 13.5 km, ↑831 ↓747 m, 5:57 h | about 5:30 h |
| 3 Keschhütte → Alp digl Chant → Alp Plazbi → Fuorcla Pischa → Es-cha-Hütte | 14.0 km, ↑1003 ↓1034 m, 7:10 h | about 5:30 h |
| 4 Es-cha-Hütte → Albulapass → Lai da Palpuogna → Preda | 14.4 km, ↑112 ↓915 m, 4:42 h | about 4:00 h |
| Total | 47.1 km, ↑2450 ↓2837 m, 20:26 h | 47.7 km, ↑2278 ↓2831 m, 16:25 h |

The DIN times are longer than the official times, especially on stage 3.

The highest point is Fuorcla Pischa at 2869 m (official: 2870 m).

Departure times are 13:00 on day 1 and 08:00 on the other days. They are pure walking time without breaks.

## Method

**Route.** There is no OSM relation and no SchweizMobil route number for the Kesch-Trek; the Overpass search and a web search found neither. Each stage was therefore routed with BRouter (`hiking-mountain`) between the official stage points.

**Elevation and slope.** Elevations come from the swisstopo profile service (swissALTI3D, COMB). Slope is the terrain slope from the elevation gradient: points 25 m to the left and right of the trail, combined with the slope along the trail.

**Places.** Places are OSM features in a corridor around the route. The first pass used:

- 500 m for water, shelters, toilets, passes and lakes
- 1 km for public transport stops and lifts
- 1.5 km for peaks
- 2 km for huts and hotels

The extension widened this:

- 1 km for water, springs, shelters, emergency phones, defibrillators, viewpoints, picnic sites, guideposts, lakes and passes
- 3 km for huts, lifts, helipads, restaurants and lodging
- hospitals in the box 46.45–46.90 N, 9.55–10.20 E

Each place records its km along the route, its side (`links`/`rechts` relative to the walking direction), its compass direction and its straight-line distance from the route.

Opening times appear only where OSM or a website states them. Otherwise the place reads "Öffnungsstatus unbekannt" (opening status unknown).

**Timetable.** Every departure on Sunday 29.11. and Monday 30.11.2026 was fetched from transport.opendata.ch for 16 stops. For each day and direction the data holds the count, the first and last departure, and the median interval between 07:00 and 19:00. Texts say "Fahrplan Stand 28.11.2026".

**Ways down.**

- First pass (22 exits): every 2 km along the route, a way was routed to the two nearest bus stops of any kind. Elevations come from BRouter's SRTM data.
- Extension (36 exits, `exit-oev-*`): every 2 km and from 8 key points (the three huts, Scalettapass, Alp digl Chant, Alp Plazbi, Fuorcla Pischa, Albulapass), a way was routed to the 3 nearest stations with service in winter. Bergün was always tried when it was within 12 km. The data keeps:
  - the fastest way per junction
  - the fastest way per station
  - every key-point way to Bergün

  Elevations for these ways come from swissALTI3D. Walking time uses DIN 33466 without breaks.

All ways down are labelled "geschätzt, nicht begangen" (estimated, not walked).

**Mobile coverage.** BAKOM's 4G and 5G coverage maps (Breitbandatlas, data as of 30.04.2026) were sampled every 100 m from the WMTS tiles at zoom 14. The pixel colour gives one of three classes: 3 operators, fewer than 3, or no coverage shown. The maps are a prediction model for outdoor use and come without guarantee. 112 routing comes from the BAKOM layer `ch.bakom.notruf-112_mobilnetz` at the stage points.

**Sun times.** Sun times use the NOAA equations at each stage midpoint for 29. and 30.11. They assume a geometric horizon, so mountains hide the sun earlier.

**Avalanche regions.** The regions are from the SLF bulletin GeoJSON (snapshot). The app loads the live bulletin.

## Contract mapping and extension

These parts use the 1.0 contract unchanged:

- **Stages, profile, daylight, kit, evidence** follow the 1.0 rules.
- **Weather samples** are `values: null` with `ev-weather` set to `not_checked`.
- **`hazards`** contain:
  - `steep_trail` for terrain over 30° (`caution`) or over 35° (`hazard`)
  - `exposure` for sac_scale T3 or harder
  - `recent_snow` for the stretches above 2400 m, with a `window` equal to the validity of the SLF bulletin
- **`unassessed`** covers weather for all stages, and avalanche conditions from stage 2 onwards, because the bulletin is valid only until 29.11. 17:00.
- **`food`** holds water points (`kind: water`) and huts (`kind: meal`, `availability: unavailable` because they are closed).

**`places` / `exits`** follow the 1.1 proposal in `openspec/changes/field-companion/design.md`, with kinds `hut`, `shelter`, `transit_stop` and `toilet`. Places carry these extra fields, which a 1.0 parser drops:

- `tourKm`, `side`, `direction`, `osm`, `elevationM`
- `contact` (phone, email, website, `phoneOther` from secondary sources)
- `bookingUrl`, `bookingSource`, `openingSource`, `capacity`, `winterRoom`
- for stops: `mode`, `operator`, `stopId`, `exitTarget`, and `timetable` (days → directions with count, first, last and `typicalIntervalMin`)

Exits additionally carry these fields:

- `estimated: true` and `status: "geschätzt, nicht begangen"`
- `tourKm`, `onRouteShare`, `alongRoute` (`weiter` or `zurück` when the way first follows the route)
- `detail` and `stop`
- for the new exits: `keyPoint`, `targetStopId` and `allDayService`

Kinds outside the contract enum stay in `prep.otherPlaces` with the same shape, so they never break `readExtras`. These are: water, restaurant, lodging, lift, helipad, emergency (defibrillator), viewpoint, picnic, guidepost, pass, lake, peak and hospital.

**`prep`** is a demo-only extension and not part of the contract:

- `official`: the official figures
- `measured`
- `trailScaleShare`, `sacScaleRuns`, `trailVisibility`
- `steepRuns30` and `steepRuns35`
- `glaciersNearby`
- `avalancheRegions`: region ids along the route plus the bulletin snapshot
- `otherPlaces`
- `notes`
- added by the extension:
  - `emergency`: numbers, 112 routing, hospitals and helipads
  - `mobileCoverage`: share, 4G gaps and runs
  - `sun`: per stage, for 29. and 30.11.
  - `timetables`: per stop, for both days
  - `extendedAt`

## Results in brief

**Places (33 in `places`, 91 in `prep.otherPlaces`).**

- `places`: 21 public transport stops, 6 huts, 4 shelters (Scaletta-Schutzhütte and the 3 winter rooms) and 2 toilets.
- `otherPlaces`: 28 peaks, 20 guideposts, 10 water points, 8 passes, 7 lodgings, 7 picnic sites, 3 restaurants (Alp Alesch, Berggasthaus Spinas and one unnamed), 2 lakes, 2 hospitals, 2 defibrillators (Es-cha hut, Albula Hospiz), 1 viewpoint and 1 lift (Pizzet, Zuoz ski area, about 2.9 km off).
- No helipads or emergency phones within 3 km in OSM.

**Huts and winter rooms.**

- **Grialetschhütte:** closed. Staffed 27.12.–02.01. and 13.02.–18.04.2027. The website says the winter room is open; places are booked on [alpsonline (hut 444)](https://www.alpsonline.org/reservation/calendar?hut_id=444&lang=de_CH). Phone +41 81 416 34 36.
- **Keschhütte:** season ended 25.10.2026, reopens 27.12.2026. Booking on [alpsonline (hut 4)](https://www.alpsonline.org/reservation/calendar?hut_id=4&lang=de_CH). The winter room has 20 places according to bergwelten.com and skitourguru.com; kesch.ch does not mention it, so its status is `unknown`. Phone +41 81 407 11 34 (OSM), +41 79 235 00 57 (skitourguru).
- **Es-cha:** summer season 11.06.–18.10.2026. The winter room has 20 places according to bergwelten.com and skitourguru.com (status `unknown`). es-cha.ch returned 403, so no booking link was found. Phone +41 81 854 17 55 (OSM), +41 79 336 25 55 (bergwelten).
- **Berggasthaus Dürrboden:** the website says "täglich 08:30–17:00" with no season. It offers overnight stays June to October only. Winter opening is not confirmed.

**Public transport (timetable as of 28.11.2026, Sunday 29.11. and Monday 30.11.).**

| Stop | Sun 29.11. | Mon 30.11. | Pattern |
|---|---|---|---|
| Bergün/Bravuogn | 32 departures, 06:39–22:16 | 34 departures, 05:39–22:16 | hourly towards Chur and towards St. Moritz |
| Preda | 30 departures, 06:21–22:33 | 31 departures, 06:01–22:33 | hourly in each direction |
| Filisur | 32 departures | 49 departures | Albula and Davos lines |
| Zuoz, S-chanf, Zernez | 63–67 departures | 63–67 departures | Engadin line, hourly to each of St. Moritz, Pontresina, Scuol-Tarasp and Landquart |
| Madulain, La Punt Chamues-ch | 43–46 departures | 43–46 departures | Engadin line |
| Susch | 41–42 departures | 41–42 departures | Engadin line |
| Davos Dorf | 66–69 departures | 66–69 departures | Davos line |
| Davos Platz | 33 departures | 49 departures | Davos line |
| Davos Dischma, Teufi | bus 313, 08:20–19:48 | bus 313, 06:59–19:48 | hourly to Davos Dorf |
| Davos Dischma, Dürrboden | night bus N34 only | night bus N34 only | from 21:34 |

These stops have no departures on either day: Chantsura, Flüela Ospiz, Tuors Chants, La Punt Parkplatz Es-cha, Albulapass Hospiz and Lai da Palpuogna.

**Ways down (58 in total; 36 new to stations, all estimated).**

To Bergün/Bravuogn:

- from km 22.7 on stage 3, between the Kesch hut and Alp digl Chant: 8.0 km, ↓631 m, 2:43 h (the fastest)
- from Alp digl Chant: 2:53 h
- from Alp Plazbi: 3:20 h
- from the Keschhütte: 12.0 km, ↓1302 m, 4:23 h
- from Albulapass: 4:23 h
- from Fuorcla Pischa: 5:15 h

Other notable ways down:

- Grialetschhütte → Teufi bus: 11.0 km, 3:39 h
- Scalettapass → Teufi: 3:40 h
- Es-cha-Hütte → Madulain station: 5.2 km, ↓893 m, 2:26 h
- km 36.8 → La Punt Chamues-ch: 1:57 h
- Albulapass → Preda: 2:10 h
- km 2 of stage 1 → Susch: 3:47 h

**Emergency.**

- Numbers: Rega 1414, 112, 144 (ambulance), 117 (police).
- At every stage point, 112 from the mobile network is routed to Kantonspolizei Graubünden in Chur (BAKOM).
- Spital Oberengadin in Samedan is 5.2 km in a straight line from km 38.7. Spital Davos is 12.5 km from km 8.4. Both have helipads in OSM.

**Mobile coverage (BAKOM model).**

- 4G: 40 % of the route with 3 operators, 56 % with fewer than 3, and 4 % with none shown.
- The 4G gaps are at km 3.0–3.1, km 13.9–15.5 (stage 2, before Fuorcla da Funtauna) and km 22.5–22.7.
- 5G gaps are more common, mostly on stages 1 and 2.

**Sun (stage midpoints, local time).**

- 29.11.: civil dawn 07:07, sunrise 07:42, sunset 16:35, civil dusk 17:09.
- 30.11.: sunrise 07:43, sunset 16:35.

**Hazards.**

- **Steep terrain:** 24 stretches over 30° (about 4.3 km), 9 of them over 35°, with a maximum of 43° at km 6.7 below Fuorcla da Grialetsch. Some stretches next to the Flüela and Albula roads may be road cuts or embankments.
- **Trail difficulty:** T3 from km 28.1 to 31.9 at Fuorcla Pischa. Trail visibility is `bad` from km 28.1 to 29.1, just before Fuorcla Pischa, per OSM.
- **Glaciers:** none on the route. The nearest is 0.8 km away (an unnamed glacier near Scalettapass); Vadret da Porchabella is 1.2 km from the Kesch hut.
- **SLF:** regions CH-7123 Sur Tasna, CH-5123 Davos, CH-7113 Zuoz and CH-5231 Albulatal. The snapshot of 28.11. shows level 3 (considerable) with wind slab above 2400 m.
- **Military:** shooting exercises can close the area between the Kesch and Grialetsch huts (kesch.ch).

## Gaps

- The route is not checked against the official GPX track. The Outdooractive pages linked from graubuenden.ch were not read.
- The official per-stage km and ascent are known for stage 1 only.
- Slope is assessed only at the trail. Release zones above the trail are not assessed. The DEM shows no snow.
- Weather is not fetched. The avalanche bulletin is a snapshot valid until 29.11. 17:00.
- Only the Grialetschhütte's own website confirms its winter room. The Kesch and Es-cha winter rooms rest on secondary sources. es-cha.ch returned 403, and albulahospiz.ch failed with a certificate error.
- Opening status is unknown for Dürrboden, Alp Zavretta, the restaurants, the lift, the toilets and the water points. Water points may be turned off in winter.
- Ways down are routed by machine and not walked. Whether they are passable in winter is unknown; many cross terrain above 2400 m.
- Mobile coverage is a model, not a measurement. There is no public data on emergency phones in the area beyond OSM, which lists none.
- Timetables cover only 29. and 30.11.; holiday and later timetables were not checked.

## Sources

All sources were retrieved on 28.11.2026 (UTC):

- Stages and official figures: [graubuenden.ch Kesch-Trek, 4 stages](https://www.graubuenden.ch/de/touren/kesch-trek-viertaegige-huettentour-4-etappen), [complete tour](https://www.graubuenden.ch/de/touren/alpine-huettenwanderung-kesch-trek-gesamttour), [stage 1](https://www.graubuenden.ch/de/touren/kesch-trek-etappe-1) (about 17:05)
- kesch-trek.ch redirects to the [Keschhütte](https://www.kesch.ch/) site: season, booking link, shooting exercises (about 17:06, 17:28 and 17:47)
- [Grialetschhütte](https://www.grialetsch.ch/) (about 17:27); Es-cha season from [graubuenden.ch](https://www.graubuenden.ch/de/gastronomie/chamanna-des-cha-sac) (about 17:28); [Berggasthaus Dürrboden](https://www.duerrboden.ch/) (about 17:47)
- Winter rooms Kesch and Es-cha, secondary sources (about 17:48): [bergwelten Keschhütte](https://www.bergwelten.com/h/keschhuette), [bergwelten Es-cha](https://www.bergwelten.com/h/chamanna-d-es-cha), [skitourguru Kesch](https://skitourguru.com/en/hut/72-keschhutte-chamanna-digl-kesch), [skitourguru Es-cha](https://skitourguru.com/en/hut/73-chamanna-es-cha-es-cha-hutte)
- OpenStreetMap via [Overpass API](https://overpass-api.de/):
  - relation search 17:09–17:14
  - corridor 17:18, glaciers 17:19, ways 17:19, destinations 17:23
  - wider corridor 17:45 (OSM data as of 17:43), hospitals and helipads 17:46
- [BRouter](https://brouter.de/) profile hiking-mountain: stages 17:14, ways down 17:23–17:25, ways down to stations 17:46–17:53
- [swisstopo profile service](https://api3.geo.admin.ch/rest/services/profile.json), swissALTI3D: stages 17:17, ways down to stations 17:57–17:58
- [SLF bulletin GeoJSON](https://aws.slf.ch/api/bulletin/caaml/de/geojson): 17:16, valid 28.11. 16:00 to 29.11. 16:00 UTC
- [transport.opendata.ch](https://transport.opendata.ch/): first check 17:20–17:24, station lookup 17:43, full-day stationboards for 29. and 30.11. at 17:44–17:45
- BAKOM via geo.admin.ch:
  - 4G/5G coverage tiles `ch.bakom.mobilnetz-4g/-5g` (data as of 30.04.2026) at 17:50
  - 112 routing `ch.bakom.notruf-112_mobilnetz` at 17:57
- Emergency numbers: [Rega](https://www.rega.ch/) (1414) and [BAKOM](https://www.bakom.admin.ch/) (112, 144, 117)

## Licences

- **OpenStreetMap:** route, places, ways, glaciers and stops are © OpenStreetMap contributors under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). Credit "© OpenStreetMap-Mitwirkende" wherever they are shown. `kesch-trek.tour.json` is derived from them and is a database under the ODbL as well.
- **swisstopo:** elevations are © swisstopo, under the free geodata terms (OGD). Credit the source.
- **BAKOM:** coverage and 112 routing come from geo.admin.ch (OGD). Credit "© BAKOM".
- **SLF:** bulletin © WSL-Institut für Schnee- und Lawinenforschung SLF. Only the region ids and a dated snapshot are stored here.
- **Timetable:** opentransportdata.swiss via transport.opendata.ch.
- **Texts:** hut and tourism texts were only summarised, not copied.
