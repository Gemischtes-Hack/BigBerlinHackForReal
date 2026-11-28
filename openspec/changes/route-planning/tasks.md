## 1. Delivery

- [x] 1.1 Bootstrap the Fastify API with server-only env loading and configuration checks. Build intent schema, confirmation form contract and Gemini adapter with timeout.
- [ ] 1.2 Route on a real trail network, deduplicate and measure stops, stages, equipment including owned gear, and provisions.
- [x] 1.3 Stream progress, implement bounded fallback and cancellation, retain the prior revision.
- [ ] 1.4 Parse bounded GPX input, preserve track segments and send valid geometry through the shared assessment.
- [x] 1.5 Add a Tavily adapter in apps/api that finds source pages for named huts and destinations. Record each page's URL and retrieval time as evidence. Never treat a found page as proof of access or opening status, and keep planning working when Tavily is unavailable.

Status notes (2026-11-28):
- 1.2 partial: routes on OSM trails via BRouter `hiking-mountain`, up to three distinct measured alternatives, visits checked against the measured path. Stops, stages, equipment/owned gear and provisions are not implemented.
- 1.4 open: GPX intake not started.

## 2. Handoff

- [ ] 2.1 Run each acceptance scenario in the delta spec and record the fixture, result and reproduction steps in the PR.
