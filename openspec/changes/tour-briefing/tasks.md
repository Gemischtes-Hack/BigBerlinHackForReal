## 1. Delivery

- [ ] 1.1 `@wander/briefing`: facts, template and validator with tests on the example tour.
- [ ] 1.2 API: `POST /briefing` with Gemini rephrasing and template fallback, `GET /tours/:id/briefing`, `POST /voice/speak`, `wander_tour_briefings`; tests replay recorded responses.
- [ ] 1.3 Web: **Briefing** dialog in map and **Meine Touren**, language switch, sources, **Vorlesen**; device copy and `briefing.json` in downloads; offline tour section.
- [ ] 1.4 Companion: „Läuft auf dem Gerät“ on answers understood by the on-device model.

## 2. Handoff

- [ ] 2.1 Acceptance check: `npm run check`, `npm run spec:check`, and in WebKit at 390×844 with real keys: open a saved tour, **Briefing**, sources visible, `/api/voice/speak` returns WAV bytes, download, reopen offline and read the stored text.
- [ ] 2.2 Field-companion offline voice: call `registerOfflineSpeaker` with Phonon's `speakLocally` for English once that branch lands.
