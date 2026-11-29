# Wander hosting: how the API keys stay private

Goal: no provider key (Gemini, Gradium, Tavily, Vonage) can leak, and nobody who has the URL can
burn our credits faster than a small, capped rate.

## 1. Where keys live

- **Only in Secret Manager** of `$PROJECT_ID` (`wander-gemini-api-key`, `wander-gradium-api-key`,
  `wander-tavily-api-key`, `wander-vonage-api-key`, `wander-vonage-api-secret`, `wander-session-secret`,
  `wander-google-weather-api-key`). The weather key is not in the env file: it is added to Secret Manager
  directly, restricted to `weather.googleapis.com`, and mounted as `GOOGLE_WEATHER_API_KEY` once it has a version.
  Replication is user-managed in the deploy region.
- `secrets.sh` reads `$ENV_FILE` (default `apps/api/.env.local`) and sends each value to `gcloud … --data-file=-` through a
  pipe. Values are never echoed, never passed as arguments and never written to a file. The deploy
  folder holds no values.
- Cloud Run mounts them as env vars (`--set-secrets NAME=secret:latest`) **at runtime only**.
  Cloud Build never sees them, so the image and its layers contain no keys.
- **Runtime identity:** a dedicated service account `wander-run@…` with **no project roles**. It
  holds `roles/secretmanager.secretAccessor` **per secret**, on the wander-* secrets only. The
  default compute service account (Editor) is not used at runtime.
- **Build identity:** a dedicated `wander-build@…` with `roles/run.builder` only (it can read the
  uploaded source, push the image and write logs). If the first build fails on permissions, rerun
  with `BUILD_SA_MODE=default ./deploy.sh deploy`, then switch back later.
- Optional hardening once things work: remove `roles/editor` from
  `<project number>-compute@developer.gserviceaccount.com`. Nothing of ours uses that account.

## 2. Nothing key-like reaches the browser

- The web app only calls same-origin `/api/*`. All partner calls (Gemini, Tavily, BRouter, Gradium,
  Vonage) run in `apps/api` on the server, which sends the keys as headers (`x-goog-api-key`,
  `x-api-key`, `Authorization`) and never in URLs.
- **Vite inlines the entire `import.meta.env` object** into the bundle. `planning/client.ts` uses
  bracket access, so every `VITE_*` variable present at build time ends up public. The Dockerfile
  therefore sets only `VITE_API_URL`, `VITE_PLANNING_API` and `VITE_API_BASE` (all `/api`). Never
  put a key into a `VITE_*` variable.
- Three automatic scans, each one stops the deploy:
  1. **Before upload** (`deploy.sh`): the staged `git archive` source is checked for the *exact*
     values of the provider keys (from `$ENV_FILE`, else from Secret Manager). A key committed to
     the repo is never uploaded.
  2. **In the image build** (`Dockerfile`): `scan-bundle.mjs` checks `apps/web/dist` for key
     patterns (`AIza…`, `AQ.…`, `sk-or-…`, `gsk_…`, `tvly-…`, private keys, secret env names,
     `VITE_*KEY/SECRET/PASSWORD/_TOKEN`). The build fails on any match.
  3. **After deploy** (`smoke.sh`): every file the service worker precaches is downloaded from the
     live URL and checked for the patterns and the exact values.
- Repo scan (also covered by the Aikido scan):
  `gitleaks detect --source . --log-opts="--all" --redact`
  or `trufflehog git file://$PWD --only-verified`.

## 3. Abuse protection (someone has the URL)

Handled in `server/server.mjs`, in front of the Fastify API:

| Route | Per IP | Per instance |
|---|---|---|
| `POST /api/planning/*` (Gemini, Tavily, BRouter) | 12 per 10 min | 200 per hour |
| `POST /api/voice/*` (Gradium STT/TTS) | 60 per 10 min | 800 per hour |
| `POST /api/auth/*` (Vonage SMS) | 6 per 15 min | 40 per hour |
| `POST /api/community/*` | 20 per 10 min | 300 per hour |
| any other `/api/*` | 300 per min | 20,000 per hour |

- `--max-instances=3` makes the per-instance caps a hard total (at most 3×). `--concurrency=40`.
- Body limits: 6 MB for `/api/voice/transcribe` (two minutes of PCM, the API checks the same),
  512 KB for everything else, and Fastify's own 1 MiB limit for chunked bodies. Schemas cap the
  planning sentence at 500 characters and TTS text at 600.
- Timeouts: Cloud Run request timeout 120 s, Node `requestTimeout` 90 s, headers 15 s. The
  planning provider calls time out after 20 s each.
- The client IP is the rightmost public address in `X-Forwarded-For`, which Cloud Run appends, so
  a forged header does not dodge the limit.
- The wildcard CORS header that `apps/api` sets on `/planning/*` for local dev is removed. Other
  websites cannot drive our planning API from their visitors' browsers.
- Security headers: HSTS, `nosniff`, `X-Frame-Options: DENY` and CSP
  `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`, Referrer-Policy,
  Permissions-Policy (microphone and geolocation for self only), COOP `same-origin`. COEP is left
  out on purpose: wllama, whisper and phonon all run single-threaded, so the app needs no
  SharedArrayBuffer, and COEP would block map tiles and the bucket.

### Sign-in (#45 accounts): `WANDER_ACCESS`

| Mode | Open | Needs an account session (e-mail + password + Vonage SMS) |
|---|---|---|
| `open` | everything, protected by the limits above | nothing (account features answer 401) |
| `costly` (**recommended when the URL is shared publicly**) | page, offline companion, model files, forecast, regional | planning, voice, profile, gear, supplies |
| `gate` | `/health`, sign-in pages, model files | everything else |

In `costly`/`gate` the server refuses to start without `SESSION_SECRET` and the Vonage key and
secret, so a broken gate can never end up silently open. Sessions last `SESSION_TTL_MIN`
(240 min). The account instance checks sessions (incl. logouts) itself; pages in `gate` are
checked by the wrapper against the same secret and account store. Sign-ups are open and each one
sends an SMS: #45 caps code requests per IP, the wrapper's `signin` rule caps them further.

## 4. Provider-side caps (do these by hand; they cannot be scripted from here)

- **New keys just for hosting**, then **rotate the keys used during development**, in particular
  any that were passed around outside a secret store.
  - Gemini: `gemini-hosting-key.sh` creates key `wander-hosting` in the project that owns the
    current key, **restricted to `generativelanguage.googleapis.com`**, and stores it only in
    Secret Manager. Then, in that project, set a daily cap at Console > APIs & Services >
    Generative Language API > Quotas ("Requests per day"). That cap applies to the whole project.
    Delete the old team key once nothing uses it.
  - Gradium: create a separate key for hosting in the Gradium dashboard, set a usage or credit
    alert if it offers one, and put the new key into the secret with `FORCE_SECRETS=1 ./secrets.sh`
    (reads the env file) or `printf %s "$NEW" | gcloud secrets versions add wander-gradium-api-key --data-file=- --project=$PROJECT_ID`.
  - Vonage: a separate sub-account or key for hosting, and a balance alert under Dashboard >
    Settings. Verify v2 charges per verification, and our limit is 6 sign-in POSTs per IP per
    15 min.
  - Tavily: optional. Planning works without it (no web evidence).
  - OpenRouter: not used by the hosted app. Keep it out of Secret Manager.
- **GCP budget**: `BILLING_ACCOUNT=… ./budget.sh` sets a €20 budget with
  alerts at 50/90/100 %.

## 5. Logs

- `apps/api` builds Fastify with `logger: false`. No request headers, bodies or keys are logged.
  Provider errors reach the client only as short messages; none of them carries a key, since keys
  travel only in headers.
- `server.mjs` logs startup, rate-limit hits (rule name only) and error class names. No IPs,
  headers or bodies.
- Cloud Run's automatic request log records method, path, status, user agent and IP. No
  `/api/*` route has a secret in its query string.

## 6. Bucket

- `gs://$PROJECT_ID-models`: **uniform bucket-level access**, and `allUsers` has
  `roles/storage.legacyObjectReader` **on this bucket only** (read objects by name, no listing; `bucket.sh` removes an older `objectViewer` binding). Nothing else in the project is public.
- Listing stays private (`smoke.sh` checks that the JSON listing returns 401/403).
- CORS: GET/HEAD for the Cloud Run URLs plus localhost dev ports, exposing
  `Content-Length/Range` and `Accept-Ranges`.
