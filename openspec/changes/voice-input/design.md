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
- Offline voice in the companion: without network the same button runs whisper.cpp tiny.en (q8_0, single-threaded WebAssembly, built by `tools/voice-whisper/build.sh`) for speech-to-text and Gradium Phonon (`phonon-tts`, one thread, CPU) for the spoken answer, both in workers and in English. Only one of them is in memory next to the companion model: whisper from the tap until the transcript, Phonon from then until the next tap. While online, after the companion model, the page stores the runtimes (`/voice/`) and weights (`/models/voice/`, about 110 MB, not in git) in the `wander-voice-v1` cache, one file at a time; the service worker serves them from there and keeps them out of the shell precache. If Gradium fails while online, stored whisper hears the same recording (taken at 16 kHz for both).
