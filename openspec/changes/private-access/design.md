# Design

> Superseded in part by [user-accounts](../user-accounts/design.md): accounts with e-mail and password replace the shared `DEMO_PASSWORD_HASH`; the phone comes from the account.

Enforce password verification and Vonage Verify challenges at the API boundary; issue a short-lived secure HttpOnly session. Bundle no provider secrets. Test the distinction between initial sign-in and access to explicitly saved offline tours.

## Decisions

- **Where:** `apps/api/src/auth/`. One Fastify `onRequest` hook guards every route except `/health` and `/api/auth/*`. API calls without a session get `401 {error:"unauthenticated"}`; HTML navigations get `302 /api/auth/login`. The sign-in pages live under `/api/` because the service worker never answers `/api/` from its shell cache.
- **Hosted pages:** the API serves `apps/web/dist` (or `WEB_DIST`) behind the same hook, so pages and API share one origin and one cookie.
- **Password:** scrypt hash in `DEMO_PASSWORD_HASH` (`scrypt:<salt>:<hash>`, generate with `node apps/api/scripts/hash-password.ts` from stdin). 5 wrong passwords per IP in 15 minutes lock the form; a wrong password never triggers an SMS.
- **Second factor:** Vonage Verify v2 (`POST /v2/verify`, workflow SMS then voice, 6 digits; `POST /v2/verify/{id}` to check), Basic auth with `VONAGE_API_KEY`/`VONAGE_API_SECRET`. The phone number is entered at login and never stored beyond the Vonage request.
- **Challenge:** server-side, keyed by a random HttpOnly `wander_challenge` cookie; expires after 5 minutes, at most 3 code attempts, deleted on success (replay → 410), on expiry, on the attempt limit and on provider 404/409/410/429.
- **Session:** `wander_session` = HMAC-SHA256(`SESSION_SECRET`) over id and expiry; 30 minutes, HttpOnly, SameSite=Strict, Secure except on localhost. Logout revokes the id in memory until it expires.
- **Outage:** a provider error or unreachable Vonage keeps access closed (503) and offers the retry route.
- **Offline:** the service worker installs only after a signed-in page load; saved tours are then served from the device without the server. Sessions are not checked offline by design.
- **Startup:** `server.ts` refuses to start without `DEMO_PASSWORD_HASH`, `SESSION_SECRET` and the Vonage key/secret; `npm start` loads `apps/api/.env.local`.

## Limits

State (challenges, revocations, rate limits) is in memory: one process, lost on restart. Enough for the demo.

## Integration

tour-contract. Use the versioned example tour for integration. No contract change.
