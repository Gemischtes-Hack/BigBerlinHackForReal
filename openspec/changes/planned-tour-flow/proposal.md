# Planned Tour Flow

## Why

Every lane shipped its own page behind a hash URL that nothing linked to, and a planned route never reached the map, the forecast or the offline library. The demo story (plan, check, save, open in airplane mode) could not be shown in one go.

## What Changes

- One app header with the sections Planen, Karte, Meine Touren, Unterwegs, Regionen and the account menu
- A measured alternative becomes a contract tour (`POST /planning/tour`) that opens on the map
- The start check accepts any valid tour (`POST /forecast/start`, live sources)
- A planned tour is saved for offline use from the map and appears in the library
- Voice input is part of the planner instead of a separate page
- The web app calls every API route as `/api/<route>` on its own origin

## Impact

Lanes A, B and C. Builds on route-planning, forecast-assessment, offline-tours, voice-input and user-accounts. No contract change: planned tours are ordinary `wander.tour` 1.0.0 documents.
