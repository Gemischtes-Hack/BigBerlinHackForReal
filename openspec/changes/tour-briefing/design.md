# Design

## Facts first

`buildBriefingFacts(tour, { lang, now, bulletin })` in `@wander/briefing` reads only the tour document and the optional `RouteBulletinSummary` the map already holds. It emits ordered facts with an id, a topic, one sentence in the requested language, the evidence ids it rests on, and a `required` flag:

| Topic | Content | Required |
|---|---|---|
| overview | stages, total distance, ascent, descent, local departure and arrival | yes |
| stage | per stage: from → to, local start and arrival, distance, ascent | no |
| hazard | category title, stage and km interval, time window, the walker's passage from `hazardPassage`, whether the window applies | hazard: yes, caution: no |
| weather | per weather evidence: model and provider, issue time, validity end, partial coverage, extremes of the profile samples and stored snapshots it answered | yes |
| daylight | sunset per day and the margin to the last arrival that day | yes |
| hut / stop | huts and shelters from `pois`, food stops with availability; opening hours only as stated by the source, otherwise „unbekannt“ | no |
| transport | stops along the route; when no timetable is stored, a gap fact says so | no |
| bulletin | avalanche bulletin evidence or regional summary with level, issue and validity | yes |
| gap | unassessed stretches and every evidence with status other than ok | yes |

Numbers are formatted without thousands separators, decimals with a comma in German and a point in English, times as `HH:MM` in the tour's zone, dates as `DD.MM.` (de) or `DD/MM` (en).

## Rephrasing and validation

The API sends the numbered facts and the language to Gemini with structured output `{ sentences: [{ text, factIds }] }`. The instruction allows reordering, merging and shortening but no new information, digits copied verbatim, no advice and no reassurance. `validateBriefing` accepts the answer only when:

- every cited fact id exists and every required fact is cited at least once,
- each number, time or date in a sentence appears in the facts it cites,
- no spelled-out numbers and no forbidden words (`sicher*`, `ungefährlich`, `gefahrlos`, `risikolos`, `unbedenklich`, `harmlos`, `garantiert`, `safe*`, `harmless`, `risk-free`, `guarantee*`),
- the text stays under 1800 characters.

Otherwise, or when Gemini is unconfigured or fails, the template (the fact sentences in order) is returned with `method: "template"` and the reason. A fixed closing note („Die Zusammenfassung gibt nur die gespeicherten Daten wieder. Die Lage vor Ort beurteilst du selbst.“) is appended by code in both cases.

## Storage

A briefing document carries `schema: "wander.briefing/1"`, tour id, language, `generatedAt`, the tour's `generatedAt` as data state, method, model, text, sentences, facts and sources (provider, model, status, issued, checked, valid until). Account tours store the latest document per language in `wander_tour_briefings` (cascade on tour delete). The browser keeps the latest document per tour and language in `localStorage` and adds `briefing.json` to downloads built on the device; the offline tour screen reads the pack first and then the device copy.

## Speech

Speech starts with the first audio, not after a whole clip:

- `POST /voice/speak/stream` asks Gradium for PCM (`output_format: "pcm"`, mono 16-bit, 48 kHz) and forwards each audio message as it arrives (`audio/L16`). The browser queues every network chunk as an AudioBuffer on one Web Audio timeline (`PcmStreamPlayer`), sentence by sentence; the next sentence loads while the queue plays.
- The first sentence is prepared before the tap: `POST /briefing` warms it for a new briefing, and the dialog calls `POST /voice/speak/prepare` when it shows a stored one. A per-process cache (30 min, 64 entries) replays prepared speech, also while Gradium is still producing it.
- `POST /briefing` answers NDJSON to clients that accept it: the template as `draft` at once, then the rephrased `result`.
- Without Web Audio the client falls back to `POST /voice/speak` (WAV per chunk, as in the companion voice branch).
- Offline, a registered offline speaker (Phonon from field-companion offline voice, English only) reads the text; without one the screen says that speech needs a connection and the text remains readable.

Measured on 29.11. (local API, WebKit, playback muted): first audio 12–13 ms after the tap with prepared speech, 136–346 ms for an unprepared sentence with Gradium warm, about 3.4 s on a cold Gradium request. The template text shows 45–50 ms after **Neu erstellen**, the Gemini text after about 6–7 s.

## Integration

Uses the synthetic Zermatt → Schwarzsee fixture for tests. API tests replay recorded Gemini and Gradium responses from `apps/api/recorded/briefing/` and make no network calls.
