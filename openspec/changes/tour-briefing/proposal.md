# Tour Briefing

## Why

Before the start a hiker wants the essentials of a saved tour in half a minute: how long, when the timed hazards apply, what the forecast sources say and how old they are, when the sun sets, which huts and connections lie along the route, and what could not be checked. Today these facts are spread over the map, the start check, the bulletin and the evidence list. A spoken summary helps at the trailhead, but a generated text must not invent numbers or reassure.

## What Changes

- `@wander/briefing` turns a contract tour (plus an optional regional bulletin summary) into numbered facts in German or English, each with its sources and timestamps, a deterministic template, and a validator for rephrased text
- `POST /briefing` in apps/api asks Gemini to rephrase only those facts, validates the answer (every number, time and date must appear in the cited facts, required facts must be covered, no reassuring words such as „sicher“ or "safe") and otherwise answers with the template; account tours keep the result per language
- `GET /tours/:id/briefing` returns the stored briefings of an account tour
- `POST /voice/speak` reads short text with Gradium; the briefing is spoken in sentence chunks
- **Briefing** in the map's tour actions, in **Meine Touren** and in the saved offline tour: text, sources with issue and retrieval times, **Vorlesen**, language switch Deutsch/English
- The text is kept on the device and in the offline download, so it opens without a connection (text only, no audio)
- The companion marks answers from the on-device model with **Läuft auf dem Gerät**

## Impact

Lane B (API, shared package) and lane C (web, offline). No tour contract change: the briefing is a separate document (`wander.briefing/1`) stored next to the account tour and as `briefing.json` in a pack. Reuses `GEMINI_API_KEY`/`GEMINI_MODEL` from route-planning and `GRADIUM_API_KEY` from voice-input. New table `wander_tour_briefings`. Offline speech uses the companion's offline voice when a build registers one (field-companion offline voice); without it the stored text is shown.
