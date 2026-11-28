# Trip Supplies

## Why

A planned tour tells a hiker where to walk but not what to pack or eat. The November prototype showed that a short profile, the hiker's own gear and the measured stages are enough to suggest missing equipment and a meal plan that matches each day's effort. Without current products and prices, the suggestions stay abstract; with invented ones, they cannot be trusted.

## What Changes

- A per-account profile (experience, fitness, group, body data, diet, allergies) and a "Mein Gear" list under `#profil`, linked from the account menu
- `POST /supplies/gear`: equipment a trip needs (fixed rules plus trip-specific items from Gemini), owned items ticked off, and for each missing item up to three current products in Budget, Mittelklasse and Premium researched with Tavily, each citing the page it came from
- `POST /supplies/meals`: energy need per day and person from the profile and the stages, and a Gemini meal plan per day with a group shopping list, sums recomputed on the server and product claims checked against Tavily results
- A reusable `<TripSupplies trip={TripSummary} />` for planner and map, tried on the profile page with a sample trip
- `@wander/supplies` holds the `TripSummary` input, questionnaire, energy estimate, gear rules and validators

## Impact

Lane B (API) and lane C (web). Builds on user-accounts (`request.account`) and reuses the Gemini/Tavily configuration from route-planning. No tour contract change: `TripSummary` is a separate input that the integrator maps from planned or saved tours. New store `apps/api/data/profiles.json` (gitignored).
