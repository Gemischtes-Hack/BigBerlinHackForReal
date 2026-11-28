# Feature backlog

Features that existed in the [November proof of concept](https://github.com/Gemischtes-Hack/wander-tourenplaner) but are not yet covered in this repository, neither on `main` nor in an open PR. Each entry names the roadmap change it belongs to and a short implementation sketch. Open PRs on 28 Nov: #4, #9, #10, #11, #12, #13, #14, #15.

## Planning

### AI tour search (route-planning)
- One sentence becomes editable fields (region, date, distance, ascent, loop or A-to-B, arrival by train, with dog). Assumed values are marked as assumed.
- Return three different candidates, each routed on the real trail network, with a measured "fits because / doesn't fit because" list.
- A named lake, summit or hut must actually be reached (route passes within ~300 m), otherwise the candidate is marked as not fitting.
- Follow-ups such as "shorter", "other direction", "with a place to eat", with before/after numbers and undo.
- Gemini turns the sentence into a structured request and proposes places (live core path for the Gemini side challenge). Code measures, rejects and ranks.
- Provider fallbacks: Photon → Nominatim for places, BRouter → FOSSGIS for routes, elevation from terrain tiles. Show "Ersatz-Router" when a fallback was used.

### GPX import (route-planning)
- Upload a GPX track, resample to ~100 m, attach elevation, then run the same forecast and hazard checks as for planned tours.

### Day comparison (forecast-assessment)
- #12 already ranks start windows over 15 days. Missing: a UI that compares days side by side and explains why a day has no proposal.

### Walking pace (forecast-assessment)
- Pace setting normal / relaxed / with children (factors are an assumption in #12, P3), applied to all arrival times.

## Evidence and hazards

### Terrain and trail difficulty (forecast-assessment, regional-evidence)
- Slope and aspect per segment from DEM tiles (≥ 30° steep, ≥ 35° very steep).
- OSM `sac_scale`, `via_ferrata`, `trail_visibility` along the route corridor via Overpass (with mirrors and caching).
- Glaciers and land cover from OSM; outside Switzerland the Swiss Overpass mirror returns nothing, so query a general mirror.

### More avalanche regions (forecast-assessment)
- #12 covers the Swiss SLF bulletin. Add EAWS micro-regions (Austria, Italy, France, Tatra) and treat a still-valid stored bulletin as checked, not as a gap. Needs an `avalanche` hazard category in the tour contract (#12, P5).

### Closures, wildlife zones, firing ranges (forecast-assessment)
- Swiss geo.admin layers for trail closures, wildlife rest zones and military shooting times. Elsewhere show "Sperrungen nur für die Schweiz geprüft".

### Regional coverage line (regional-evidence)
- One line under the tour title: "Hier prüfbar: 8 von 11 Punkten. Nicht oder nur teilweise: …". The prototype measured 37 regions and sorted them into coverage tiers.

## Places along the route

### Huts and stays (route-planning, contract)
- OSM huts and hotels within reach of the route with phone, website and booking link (only links tagged in OSM), detour time, and an honest "opening status unknown" when the data doesn't say.
- No affiliate offers; if ever shown, label them "Anzeige".

### Water, shelters, stops, toilets, ways down (field-companion, contract)
- Contract proposal in #9: `places` (hut, shelter, stop, toilet) and `exits` (ways down). The prototype generated these from OSM with km along the route and direction; ways down were routed estimates labelled "not walked".
- Needed so the companion can answer "Where is water?", "Nearest way down?" with real names and distances.

### Last connection and stations (forecast-assessment / field-companion)
- Last bus or train from the end point (Swiss timetable API where available), nearby weather stations, and links to public webcams (links only, no images stored).

## Offline and companion

### Offline base map (offline-tours)
- Saved tours reopen offline, but the map view has no base map tiles offline. Store the tiles covering the route at a few zoom levels when a tour is saved.

### Refresh stored demo answers (offline-tours)
- A script that re-records forecasts and bulletins for the demo tours on demo morning; stored runs are only valid for their day.

### English everywhere (all lanes)
- The companion answers in the language of the question (#9). Missing: English UI strings for map, forecast and library, following the browser language.

## Devices

### Native iPhone app (native-field)
- SwiftUI app with llama.cpp on Metal: the trained model answers in 0.03–0.11 s on an iPhone 14, emergency rules first, answers from the stored tour, 112 button without the model. Built in the prototype repo; port as its own change.

### Apple Watch push-to-talk (watch-and-fitness)
- watchOS app: press, dictate, get a short answer with haptics; emergencies show a 112 screen. Talks to the iPhone app via WatchConnectivity, or to the API online. Blocked on enabling Developer Mode on the watch.

### Voice input (voice-input) and private access (private-access)
- On the roadmap, not started: Gradium voice for planning, Vonage for hosted access.
