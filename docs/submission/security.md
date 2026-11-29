# Security and privacy

Goals: no provider key can leak, nobody with the URL can burn our credits faster than a small capped rate, and nothing the hiker does on the trail leaves the device. The full hosting measures are in `deploy/gcp/SECURITY.md`.

## Keys stay on the server

- Provider keys (Gemini, Gradium, Tavily, Google Weather; Vonage once configured) and the database URL exist only in Google Secret Manager. Cloud Run mounts them as environment variables at runtime for a dedicated service account that has no project roles and may read only the `wander-*` secrets. Cloud Build never sees them, so the image contains no keys.
- All provider calls run in `apps/api`. Keys travel in request headers (`x-goog-api-key`, `Authorization`, `X-Goog-Api-Key`), never in URLs, and are never logged (`logger: false`).
- Locally, keys go into the ignored `apps/api/.env.local`; `.env.example` holds names only.

## No credentials in the page

- The browser only calls same-origin `/api/*`. Vite inlines every `VITE_*` variable into the bundle, so the build sets only `VITE_API_URL`, `VITE_PLANNING_API` and `VITE_API_BASE` (all `/api`). The only public browser key is the optional MapTiler key, restricted to our origins at MapTiler.
- Three scans stop a deploy: exact secret values in the uploaded source, key patterns in the built bundle during the image build (`deploy/gcp/server/scan-bundle.mjs`), and patterns plus exact values in every precached file of the live site (`deploy/gcp/smoke.sh`).
- Sign-in uses an HTTP-only session cookie; passwords are hashed with scrypt (`apps/api/src/auth/password.ts`). The jury account's password is not in the repository.

## Rate limits and caps

Enforced in `deploy/gcp/server/server.mjs` before the API:

| Route | Per IP | Per instance |
|---|---|---|
| `POST /api/planning/*` (Gemini, Tavily, BRouter) | 12 per 10 min | 200 per hour |
| `POST /api/voice/*` (Gradium) | 60 per 10 min | 800 per hour |
| `POST /api/auth/*` (Vonage SMS) | 6 per 15 min | 40 per hour |
| `POST /api/community/*` | 20 per 10 min | 300 per hour |
| any other `/api/*` | 300 per min | 20,000 per hour |

- At most 3 instances, so the per-instance caps are a hard total. Body limits (6 MB for voice, 512 KB otherwise), 500 characters per planning request, 600 per speech request, request timeouts.
- The client IP is the rightmost public address in `X-Forwarded-For`, so a forged header does not dodge the limit.
- In the API: Vonage code requests per IP, 6 share SMS per account and hour, a daily page budget and a 5-minute pause after a 429 for Google Weather.
- Security headers: HSTS, `nosniff`, `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, Referrer-Policy, Permissions-Policy (microphone and geolocation for our origin only), COOP.
- A €20 budget alert on the Google Cloud project.

## Offline privacy

- **On the trail nothing is sent.** In the native app the whole loop (speech recognition, model, answer, voice) runs on the phone and makes no network calls. Apple speech recognition is forced on-device. In the browser version, offline questions go through whisper.cpp, the model and Phonon in the page.
- **Location stays on the device.** The current position is used only to compute answers and is not uploaded or logged.
- **Saved tours** live in the browser's storage (IndexedDB, Cache Storage, OPFS) or, for account tours, in our database. The share link holds a frozen snapshot without name, e-mail, phone or profile, is `noindex`, expires after the check-in deadline plus 24 h, and only its SHA-256 is stored.
- **Emergency contact** is stored only after explicit consent (text and time stored with it) and shown masked.
- Online voice recordings are sent to Gradium for transcription only when the user presses **Speak**; they are not stored by Wander.

## Known gaps

- Vonage Verify 2FA is live on the hosted demo (keys in Secret Manager): sign-up and every password sign-in need an SMS code; only the prepared demo account signs in without one. Share SMS still run in test mode (logged, not sent). Restricted access modes refuse to start without Vonage keys, so a broken gate cannot end up silently open.
- The model bucket is public by name for the demo; `./deploy.sh pause` closes it.
- The Aikido scan result is attached to the submission separately.
