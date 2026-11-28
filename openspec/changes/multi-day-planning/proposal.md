# Multi-Day Planning

## Why

The planner could only route single-day tours from one sentence: it ignored group size, could not plan hut-to-hut or multi-day trips at all, and its three compass-direction probes produced weaker routes than the first prototype, whose agent searched places, huts and marked trails and checked each stage on the trail network.

## What Changes

- An agentic planner on Gemini function calling (`search_place`, `find_huts`, `find_long_trails`, `route_stage`, `search_web`, `submit_plan`) replaces the probe when Gemini is configured; the rule-based probe remains the fallback and still works without keys
- The request carries days (1–14), group size (1–20), children and a start date, read from the sentence or set in the form, plus an optional hiker profile
- A plan holds up to three itineraries; each itinerary has one stage per day with start, end, waypoints and an overnight (hut, campsite, inn, bivouac, none), warnings and assumptions
- The app re-measures every day on BRouter; distance, ascent, descent, walking time and elevation never come from the model, and a day that cannot be routed is flagged
- `tourFromItinerary` turns an itinerary into a contract tour with one stage per day, each starting 08:00 local time on consecutive dates; group size and days travel beside the tour, not inside it
- The start check judges daylight per hiking day, and an overnight stop keeps the next morning's start
- The planning screen gets fields for days, group, children and start date, the agent's progress, a day-by-day list and a map with one colour per day

## Impact

Lane A (planning, web) with a small change in the forecast package. Builds on route-planning and planned-tour-flow. No contract change: a multi-day plan is an ordinary `wander.tour` 1.0.0 document with several stages.
