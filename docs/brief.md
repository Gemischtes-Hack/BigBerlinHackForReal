# Project brief

The primary track is Going Offline by Distil Labs. The field demo should show the downloaded map, device and network state, a question, answer source and latency. Side challenge entry points include Vonage for account verification, Gradium for speech transcription, Tavily for sources and Gemini for planning. See [Product status](product-status.md) for available capabilities and [the weather decision](../openspec/changes/tour-planning-reliability/design.md#weather-decision) for the proposed dated and seasonal evidence.

## Evidence from the November 25–26 prototype

The team reports six offline tours, 13 local commands, a 300-sentence evaluation set, untrained accuracy of 19% (0.8B) and 35% (2B), and roughly 1–3 seconds per browser response for LFM2.5-350M on a phone. Regional checks covered 37 areas. Safari and Chrome testing included reducing a mobile stage view from roughly 9,000 to 2,100 pixels and rendering initial feedback within one second. Treat these as historical comparison points. Record device, dataset, build and evidence when reproducing them.

The prototype README describes Photon, BRouter, Overpass and Open-Meteo, a streamed AI planner and a keyless example. These are candidate integrations. Confirm coverage, terms, quotas, cache rights and failure behavior for the rebuild. [Prototype repository](https://github.com/Gemischtes-Hack/wander-tourenplaner)

## Field decision language

Use “nicht geprüft” for missing coverage and “unbekannt” for uncertain opening times. Show where, when and from which source a condition was obtained. An eligible start time reflects the configured criteria and dated evidence. Never label a tour “sicher”. A regional avalanche bulletin is one input to local terrain assessment. Label historical seasonal estimates with their reference period and coverage.
