## 1. Delivery

- [x] 1.1 `@wander/briefing`: facts, template and validator with tests on the example tour.
- [x] 1.2 API: `POST /briefing` with Gemini rephrasing and template fallback, `GET /tours/:id/briefing`, `POST /voice/speak`, `wander_tour_briefings`; tests replay recorded responses.
- [x] 1.3 Web: **Briefing** dialog in map and **Meine Touren**, language switch, sources, **Vorlesen**; device copy and `briefing.json` in downloads; offline tour section.
- [x] 1.4 Companion: „Läuft auf dem Gerät“ on answers understood by the on-device model.

## 2. Handoff

- [x] 2.1 Acceptance check: `npm run check`, `npm run spec:check`, and in WebKit at 390×844 with real keys: open a saved tour, **Briefing**, sources visible, `/api/voice/speak` returns WAV bytes, download, reopen offline and read the stored text. Done on 29.11. in WebKit (iPhone viewport) against a planned Zermatt → Schwarzsee tour: Gemini text accepted in both languages, WAV bytes returned for the first chunk (playback muted), same text offline from the download and in **Meine Touren**. The companion label was checked by typecheck only; the on-device model was not loaded.
- [x] 2.3 Speech latency: stream Gradium PCM, prepare the first sentence, show the template at once. Time to first audio measured in WebKit (see design).
- [ ] 2.2 Field-companion offline voice: call `registerOfflineSpeaker` with Phonon's `speakLocally` for English once that branch lands.
