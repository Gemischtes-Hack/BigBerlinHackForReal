# Wander: overview

Big Berlin Hack 2026 · Team Gemischtes Hack · Track: Going Offline by Distil Labs

## Problem

Most trouble in the mountains starts before the first step: a start that is too late, ice on the shady side of a pass, a wind-slab slope below the col, darkness before the hut. On the trail there is often no mobile signal, so the app that helped with planning can no longer answer a question.

Weather apps show one forecast for a place, not for the hour you will be at each point of the route. Hiking apps show the route, but they need a connection to answer "how far is it still?" or "where is the quickest way down?".

## Solution

Wander has two halves.

1. **Planning (online).** A hiker types or says what they want ("Day hike from Zermatt to Schwarzsee", "three days, huts, back by train"). Gemini turns the request into editable constraints and drives a planning agent that searches places and huts, routes alternatives on the trail network and finds source pages. Every alternative is measured (distance, ascent, walking time) and checked against the weather at walking time, per point and per model. Wander proposes a start time only when the configured share of runs in every model fits, and it never calls a tour "safe". It names the source, the time of retrieval and every gap.
2. **On the trail (offline).** A saved tour is stored on the device with its map tiles, profile, hazards, huts, stops, timetables, ways down and the last weather snapshot. A field companion answers spoken or typed questions in airplane mode. A small language model, trained with Distil Labs, maps the question to one of 13 commands. The app then computes the answer from the stored tour with real names, source and timestamp, draws the relevant part of the route on the map and reads the answer aloud with Gradium Phonon on the device. Emergency words are caught by fixed rules before the model and always open the emergency screen.

The model never answers in free text and never judges a danger. "Is it safe?" always gets "unclear, decide on site".

## Demo flow

The demo runs on an iPhone in airplane mode (native app) and in the browser version on Google Cloud Run.

| Step | What you see |
|---|---|
| 1. Plan | **Plan**: "Day hike from Zermatt to Schwarzsee". Gemini reads the request, the agent routes alternatives, each one is measured and explained. |
| 2. Check the start | **Map**: the start check compares each forecast model separately (Open-Meteo ensembles, MET Norway, and Google Weather from the next deploy) and shows "Models, gaps and source". Hazards are linked to the elevation profile. |
| 3. Save offline | **Offline download** stores map, route, conditions and the companion model (229 MB) on the device. |
| 4. Airplane mode | Turn the network off, reopen the app, open the Kesch-Trek (four-stage hut trek in Graubünden, stage 2). |
| 5. Ask | "How far is it still?", "Any dangerous spots ahead?", "Will we make it before dark?", "Quickest way down?". Each answer arrives in a fraction of a second, names real places and is read aloud on the device. |
| 6. Emergency | "My friend fell and is bleeding" opens the emergency screen with 112 and Rega 1414, without asking the model. |
| 7. Base vs trained | The same sentences to the untrained base model and to our trained model, side by side, on a laptop with Wi-Fi off. |

On stage the native app uses presenter scenes: a scene only sets position and a demo clock on Kesch-Trek stage 2 (planned day Mon 30 Nov 2026), and the header always says "Demo clock". The answers are computed live.

## Screenshots

Browser version on an iPhone-sized WebKit window, 29 Nov 2026, with the earlier German labels. The interface is now English (Plan, Map, My tours, On the trail); the companion understands English and German questions.

| Plan | Start check | Answer on the map | Offline companion |
|---|---|---|---|
| ![Plan](img/plan.jpg) | ![Start check](img/start-check.jpg) | ![Answer on the map](img/map-answer.jpg) | ![Offline companion](img/offline-companion.jpg) |

## Try it

| What | Where |
|---|---|
| Browser version (Google Cloud Run) | https://wander-yvaanbewva-ey.a.run.app/ |
| Local setup | [README](../../README.md#start-here) |
| Native iPhone app | [apps/ios/Companion](../../apps/ios/Companion/README.md) |

## Further reading

| Document | Content |
|---|---|
| [Architecture](architecture.md) | Web, API, offline path, companion pipeline, native app and hosting |
| [Model card](model-card.md) | Task, data, test sets, training rounds, results, limitations |
| [Partner technologies](partners.md) | How and where each partner technology is used |
| [Security](security.md) | Keys, rate limits, sign-in and offline privacy |
