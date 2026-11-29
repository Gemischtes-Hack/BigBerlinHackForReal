# Make planned tours reliable across devices and in the field

## Why

Profile and gear live in a server-side JSON file tied to one API instance. Planner results are temporary, opened tours are cached in one browser, and gear and meal results disappear when their view unmounts. A planned tour can be downloaded without a base map. Provider outages and forecast coverage limits currently make the map hard to interpret.

## What changes

- Persist accounts, profile, gear, generated and saved routes, and per-route gear and meal results in PostgreSQL. Keep offline downloads on the device.
- Start at **Planen**. Return up to three distinct, measured routes of the requested duration. Show why fewer are available after bounded retries. Fix overflowing stepper controls.
- Separate dated forecasts from historical seasonal estimates. Cache provider responses, control request fan-out, and summarize coverage in clear German. Fetch regional evidence in the background for the selected route.
- Offer **Einfach** and **Satellit** online. Put the **Einfach** base map in route downloads and make it the main field surface, with location and questions directly accessible.
- Replace the large departure controls with a compact conditions card and an optional departure editor. Remove the standalone **Regionen** screen from navigation and route old links to **Planen**.

## Impact

This change builds on `user-accounts`, `planned-tour-flow`, `trip-supplies`, `multi-day-planning`, `forecast-assessment`, `regional-evidence`, `map-basemaps`, `offline-tours` and `field-companion`. It needs coordination across the API, web, shared contracts, planning, forecast, supplies, and offline packages. Hosting needs a durable database and a licensed tile source. The native spike remains outside this change.

## Approval

Approved for implementation. Hosted database setup, migration of production data, tile-source provisioning and phone acceptance are tracked as delivery gates.
