# Design

Use a small intent classifier and fixed handlers over saved facts. Maintain a rules baseline and benchmark Distil training on held-out paraphrases. Report latency and accuracy separately by device, model and intent.

## Integration

offline-tours. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Decisions

- The classifier is the companion-model student: one sentence in, one of 13 commands out as one line of JSON. Handlers compute every answer from the stored tour; neither the model nor the rules answer a question or judge a danger.
- The command schema moves from tools/companion-training into packages/offline, next to the handlers that consume it. The tooling imports it from there. It is not part of packages/contracts because no tour pack carries it; move it there if a non-TypeScript client needs it as data.
- Emergency rules run on every sentence, in German and English, and override any model output. A negated, past or denied emergency does not fire; a compound such as Notfallset does not either. The emergency answer and call control need neither model nor tour. Position is shown only when measured, with accuracy and age, otherwise as unavailable; the planned position is never used there.
- Handlers read the contract Tour (stages, profile samples, hazards, food, daylight, evidence) rather than the prototype's flat format. Contract 1.0 has no huts, shelters, transit stops, toilets or ways down; those answers say "nicht gespeichert" and that absence is not proof. The extension proposed below is read from the stored document when present. Water is a water stop, Einkehr a meal or shop stop. The way back uses the forward schedule in reverse, which the answer states. Weather uses each sample's source and shows its status at the current time, so a tour reopened after its valid interval reads "veraltet" and missing values read "nicht geprüft".
- Answers follow the question's language (German or English) from a word count; the caller can force one.
- The stored tour is read through a TourSource interface in packages/offline. offline-tours supplies the IndexedDB implementation; until then the shared example backs it. This change implements no storage.
- Browser runtime is wllama 2.3.7, single-threaded. wllama 2.4 and 3.x require WebAssembly Memory64, and loading them hangs on a real iPhone in Safari (measured on the November prototype); 2.3.7 is the last wasm32 build. A single thread needs no cross-origin isolation, so a static host works. Its grammar sampler does not advance, so decoding is constrained in JavaScript to the command lines enumerated from the schema. Loading gives up after 60 s and each sentence after 8 s (the short model takes 2–3 s on an iPhone, long sentences about 6 s); invalid output, errors and timeouts fall back to the rules.
- Each model carries the system prompt it was trained with: the full task description, the short "Befehl als JSON.", a hint after the sentence, or none. The fixed prefix stays in the KV cache when the architecture can roll its cache back; LFM2 cannot, so its whole prompt is read per question and the short prompt keeps that small.
- The 300-sentence sets, Distil runs and evaluation harness live in companion-model. This change provides the schema and the rules baseline they run against.
- The answer and emergency views wait for the apps/web shell from map-workspace. This change ships framework-free models of both views, which the React components render.

## Proposed contract extension (tour-contract 1.1)

The demo answers for huts, shelters, transit stops, toilets and ways down need data the contract does not hold. Proposal for lane B, additive and optional, so a 1.0 reader ignores it and the minor version rises to 1.1.0. Water stays a food stop of kind water, which 1.0 already has.

`places`: array, default empty. One entry per place near the route that is not a food stop.

| Field | Type | Meaning |
|---|---|---|
| id | Id | Unique within the tour |
| kind | hut, shelter, transit_stop, toilet | What the place is |
| label | string | German, shown to the hiker |
| stageId, distanceM | Id, metres | Route point that passes closest, the same anchor as hazards and food stops |
| offRouteM | metres, at least 0 | Straight line from that route point to the place |
| position | [lon, lat] | WGS 84 |
| availability | available, unavailable, unknown | Unknown reads "unbekannt" and never as open |
| detail | string or null | German note, such as opening hours as published |
| evidenceId | Id | Evidence of kind place (map_data), with provider, check time and coverage |

`exits`: array, default empty. Ways off the route measured at planning time.

| Field | Type | Meaning |
|---|---|---|
| id | Id | Unique within the tour |
| label | string | German, such as "Abstieg nach Zmutt" |
| stageId, distanceM | Id, metres | Junction on the route |
| to | Waypoint | Where the way ends, with name, position and elevationM |
| geometry | LineString | From the junction to `to` |
| lengthM, ascentM, descentM | metres | Measured on the way off |
| durationMin | minutes | Walking time from the junction at the tour's planned pace |
| evidenceId | Id | Evidence of kind route |

Validation as for food stops: the stage exists, distanceM does not exceed its length and the evidence exists. The example tour could add a transit stop and a toilet at Furi, a hut at Schwarzsee and one way down from Hermetje. `packages/offline/src/companion/extras.ts` holds the same shape as a Zod schema and is removed once the contract carries it.
- Web layout of `#/unterwegs`, as in the native app: compact header with a small outlined SOS pill (an emergency answer still opens the full 112 view at once), the tour map at about half height, the answer below (one large line, details, source and time, "on-device model · x s"), and the press-to-speak button pinned at the bottom. Each answer carries an `AnswerFocus` that the map draws: what is left of the route with a small profile and "you are here" (rest, ankunft), a daylight bar (tageslicht), pins framed with the hiker (finde), ways down dashed in caution colour and labelled "estimated, not walked" (abstieg, umkehr), saved hazard stretches (wetter, stellen, beurteilung); the map never marks anything as safe. "More" holds a demo slider that moves "you are here" along the route and answers the last question again from there.
- A trek whose stages start on different days is answered one stage at a time (`stageView`): distances, arrival, daylight and ways down refer to the stage being walked, and a hut or stop within 300 m of its end or start counts as its own, so "the next hut" is tonight's. The web header names the stage and lets the hiker pick another; away from the stage's planned day the companion runs a demo clock from its departure (or the planned time at the hand-set position) and says so.
- Kesch-Trek tuning (proposed 1.1 fields, all optional): places may be water, restaurant or pass (with height), huts may carry their winter room (status, places, confirmed), stops their timetable per date, and the tour its coverage gaps. Arrivals name the next pass or the hut on the route with distance, time and daylight reserve; a pass or hut named in the question is where the arrival goes. Ways down are listed once per destination, always include the quickest one to a stop with service, and warn when they reach it after (or under 30 min before) the last departure. Heads-ups without a question: a hazard stretch on or within 90 min, a coverage gap, a last-departure risk, a daylight reserve under 60 min.
- Confidence: constrained decoding reports the rank of its least likely pick. From rank 3, when the rules read another command or target, the companion asks to rephrase; emergencies are never downgraded and a timeout still falls back to the rules. With r8 on the Kesch scenarios every right mapping stayed at rank 2 or better, with r10 at rank 0, with r11 at rank 1.
- Kesch checks: `apps/web/src/companion/kesch.test.ts` (48 scenarios: command → facts, never "safe", on the stage's day) and `apps/web/scripts/kesch-model-check.ts` (the same questions and three phrasings per chip through the trained model; r8: 48/48, 19 of 24 chips kept; r10: 48/48, 20 of 24; r11: 47/48, 22 of 24 — it reads "Should we turn around?" as a judgement).
- Schema v2 (from the training repo, 98ee609): `position·empfang`, `position·gipfel`, `rest·morgen`, `wetter·lawinen`, 60 command lines; the task description and grammar files are synced byte for byte into `packages/offline` and `tools/companion-training`. Answers for the new values use optional tour data proposed for 1.1 (`coverageRuns`, `landmarks`, `guideposts`, `avalanche`, hut `facts`); without it they say what is not stored. Coverage answers never promise a signal and put the hut's own statement next to the map (Grialetsch: map "fewer than 3 networks", hut "no reception"). An expired bulletin is always the first line. "Tomorrow" computes the latest start for arriving an hour before sunset; it never recommends one. The emergency rules now treat "avalanche danger/risk/bulletin/…" as a bulletin question and "man/person/someone/hiker down" as an emergency; on the frozen sets the rules catch the same emergencies as before (with the model 90/90) and raise 11 instead of 31 false alarms.
