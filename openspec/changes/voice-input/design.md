# Design

Proxy voice credentials via the API and stream only after microphone permission and deliberate recording. Return a transcript to the existing intent editor.

## Integration

route-planning. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Decisions (implementation)

- Press-to-speak toggle in `apps/web/src/voice/VoiceInput.tsx`: idle → requesting → recording → transcribing → idle, or fallback (microphone denied, provider failed, nothing heard). Cancel discards the audio. The transcript lands in an editable textarea that also serves as the typed fallback.
- The browser captures mono PCM, resamples to 24 kHz 16-bit and POSTs it once on stop to `POST /voice/transcribe` in apps/api. The API calls Gradium REST `POST https://eu.api.gradium.ai/api/speech/asr` (`x-api-key`, `input_format=pcm_24000`, `json_config={"language":"de"}`) and joins the NDJSON `text` messages. The key (`GRADIUM_API_KEY`) is read server-side only; the web dev server proxies `/api` to the API.
- Errors: 503 without key, 502 on Gradium failure, 400 without audio. The client shows the typed fallback for all of them.
- Integration: route-planning was not on origin at implementation time. `VoiceInput` exposes `onTranscript(text)` with the confirmed, corrected text; route-planning renders `<VoiceInput onTranscript={plan} />` next to or instead of its text input. Until then `#voice` shows a standalone page that displays the resulting planning request.
- Companion (`#/unterwegs`): a large press-to-speak button ("Tap to speak", "Stop & send") above the typed field. Stopping releases the microphone, shows "You said: …" and asks the companion; the answer to a spoken question is read aloud by Gradium TTS through `POST /voice/speak` (`{ text, lang }` → one WAV, German or English voice). Audio is unlocked inside the tap so iOS plays the answer after the round trip; if playback is refused the page says the silent switch may be on. Speech recognition in the companion asks for English by default (`VITE_COMPANION_STT_LANGUAGE`).
