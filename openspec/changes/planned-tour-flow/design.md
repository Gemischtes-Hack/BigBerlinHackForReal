# Design

## Decisions

- **Shell:** `apps/web/src/shell/Shell.tsx` renders a fixed header and puts each page into `.shell-main`, which is the containing block for the pages' own `position: fixed` layers, so existing full-screen pages fit below the header unchanged. Phones get icon tabs with short labels. Routes: `#plan` (and `#voice`), `#karte[/<id>]`, `#/…` library and saved tours, `#/unterwegs`, `#regional`.
- **Plan → tour:** `tourFromAlternative` in `@wander/planning` builds a one-stage tour: profile samples every 200 m, times scaled to the planner's measured walking time, BRouter route evidence, and a weather source marked `not_checked` because planned tours carry no per-sample values. `POST /planning/tour` adds the route's IANA zone (Open-Meteo `timezone=auto`, fallback Europe/Zurich) and starts at 08:00 local time on the planned date, or tomorrow if that date has passed.
- **Forecast:** `applyVerdict` moved to `@wander/forecast` so web and API share it. `POST /forecast/start` parses the posted tour with the contract and assesses it with live sources only; recordings exist for the example alone.
- **Map:** `#karte/<id>` opens a planned tour kept in `localStorage` (`wander.planned-tours.v1`, last 10); `#karte` opens the last one, else the example. Planned tours always show the start check.
- **Offline:** `saveBuiltTour` assembles the pack on the device (tour with the applied verdict plus route overlay, rights for OSM/BRouter and Open-Meteo) and installs it through the same `installPack` path as downloaded packs. No base map tiles yet (feature backlog).
- **Same origin:** the planner and the regional page no longer call `127.0.0.1:8787` directly, so the session cookie reaches the API; the wildcard CORS hooks for that are removed.

## Limits

Open-Meteo's free tier has a daily request limit; when it is used up, planned tours show the weather as not checked (HTTP 429 in the source line).
