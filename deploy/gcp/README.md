# Wander on Google Cloud Run

One container (`Dockerfile`) serves the built web app and the API on `$PORT`. The model files come from a public GCS bucket. Cloud Build builds the image from source, so no Docker is needed locally. The first run takes about 15 minutes, most of it the build and the 338 MB model upload; a redeploy about 5.

| File | Purpose |
|---|---|
| `deploy.sh` | All steps, idempotent. `PROJECT_ID`, `REGION`, `SERVICE` at the top, everything else from the environment |
| `lib.sh` | Shared settings (all overridable) and helpers |
| `Dockerfile`, `.gcloudignore` | Multi-stage Node 24 build, then a runtime image |
| `server/server.mjs` | Production entry: static files plus headers, `/api/*` to Fastify, `/models/*` redirect to the bucket, rate limits, access switch |
| `server/scan-bundle.mjs`, `server/precompress.mjs` | Key scan (source, build, live bundle) and brotli/gzip of the build |
| `secrets.sh` | Secret Manager from the env file, values never printed |
| `bucket.sh` | Model bucket, upload, public read on this bucket only, CORS |
| `gemini-hosting-key.sh` | Dedicated, restricted Gemini key into Secret Manager |
| `budget.sh` | €20 budget alert |
| `smoke.sh` | Checks after deploy (`SMOKE_PAID=1` also calls Gemini and Gradium once each) |
| `teardown.sh` | Removes everything again |
| `COSTS.md`, `SECURITY.md` | Cost estimate and the key-protection measures |

## Settings

| Variable | Default | Read by |
|---|---|---|
| `PROJECT_ID` | `wander-bbh-2026` | all scripts; pinned on every gcloud call, the local default project is never used |
| `REGION` | `europe-west3` (Frankfurt; `europe-west6` Zürich and `europe-west10` Berlin cost the same) | all |
| `GIT_REF` | `HEAD` | `deploy.sh`: what is built, exported with `git archive` (uncommitted changes are not uploaded) |
| `REPO_DIR` | the repo this folder is in | `deploy.sh`, `secrets.sh` |
| `ENV_FILE` | `apps/api/.env.local` | `secrets.sh` only (keys as in `.env.example`); the key scans fall back to Secret Manager without it |
| `WANDER_MODELS_DIR` | `~/wander-models` | `bucket.sh` only; layout and download in `apps/web/MODELS.md` |
| `BILLING_ACCOUNT` | none | `deploy.sh billing`, `budget.sh` (`gcloud billing accounts list`) |
| `WANDER_ACCESS` | `open` | `deploy.sh`, `secrets.sh` (see "Private access") |
| `MIN_INSTANCES`, `MAX_INSTANCES` | `0`, `3` | `deploy.sh` |
| `REFUSE_PROJECTS` | empty | all: space-separated glob patterns of projects the scripts refuse to touch |

The companion GGUF to upload is read from `apps/web/src/companion/config.ts` at `GIT_REF`.

## First deploy

```bash
cd deploy/gcp
gcloud auth login

# 1. Billing + budget (once)
BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX ./deploy.sh billing
BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX ./budget.sh

# 2. APIs, service accounts, bucket + upload, secrets, build + deploy, CORS, smoke test, QR
./deploy.sh

# 3. Optional: dedicated Gemini key (restricted), then redeploy so instances pick it up
./gemini-hosting-key.sh && ./deploy.sh deploy smoke

# 4. Before judging: no cold start; afterwards back to 0
gcloud run services update wander --region=europe-west3 --min-instances=1 --project=wander-bbh-2026
gcloud run services update wander --region=europe-west3 --min-instances=0 --project=wander-bbh-2026
```

`./deploy.sh` prints the URL at the end (`https://wander-<project number>.europe-west3.run.app`) and writes a QR code for it to `wander-qr.png` in the current folder (`QR_OUT` changes the path, `./deploy.sh qr` only rebuilds it).

## Redeploy after a code change

```bash
GIT_REF=origin/main ./deploy.sh deploy smoke
```

This needs neither the env file nor the model files: secrets and bucket stay as they are, and the exact-value key scan reads the values from Secret Manager.

## Pause overnight

```bash
./deploy.sh pause          # ingress internal, no public invoker, bucket not public; nothing is deleted
./deploy.sh resume smoke   # public again, then the smoke test
```

Phones that already stored the model and the tour keep working offline while the service is paused. A `deploy` step also makes the service public again.

## Checklist

- [ ] `gcloud auth list` shows the right account.
- [ ] Billing is linked (`gcloud billing projects describe $PROJECT_ID` shows `billingEnabled: true`) and the budget alert exists.
- [ ] `./deploy.sh` ends with "all checks passed" and prints the URL.
- [ ] On the phone the URL loads, the companion downloads the model (progress bar), answers a typed question, and works offline after a reload in airplane mode.
- [ ] `--min-instances=1` is set before judging and back to 0 afterwards.
- [ ] Keys used during development are rotated (SECURITY.md, section 4).

## Private access (#27)

`apps/api/src/server.ts` always requires the gate and refuses to start without `DEMO_PASSWORD_HASH`, `SESSION_SECRET`, `VONAGE_API_KEY` and `VONAGE_API_SECRET`. The hosted container does not use `server.ts`: `server/server.mjs` builds the same app (`buildApp`, `registerAuth`) and adds the switch `WANDER_ACCESS`:

| `WANDER_ACCESS` | Behaviour |
|---|---|
| `open` | No sign-in. Rate limits and `max-instances=3` cap spend. Planning and voice work for everyone with the URL |
| `costly` | Page, offline companion, models and forecast are open. `/api/planning/*` and `/api/voice/*` need the #27 sign-in (password + Vonage SMS code, session 4 h) |
| `gate` | Everything behind the sign-in, like #27 in the repo |

```bash
WANDER_ACCESS=costly ./secrets.sh          # asks once for the demo password (hidden), stores only its scrypt hash
WANDER_ACCESS=costly ./deploy.sh deploy smoke
WANDER_ACCESS=open ./deploy.sh deploy smoke
```

Sign in at `<URL>/api/auth/login` before the demo; the web UI shows no prompt of its own on a 401. `open` suits a pitch on our own phone; switch to `costly` as soon as the URL is shared publicly. The companion and offline mode keep working for everyone, only the credit-burning cloud calls need the password.

## How the app finds the models

- The web app requests same-origin `/models/<file>`: the companion `TRAINED_MODEL.url` in `apps/web/src/companion/config.ts` (overridable at build time with `VITE_COMPANION_MODEL_URL`, `_BYTES`, `_NAME`), the voice files in `apps/web/src/voice/offline/files.ts`.
- `server.mjs` answers `/models/*` with a 302 to `MODELS_BASE_URL` (`https://storage.googleapis.com/<bucket>/v1/…`). Paths stay same-origin, so the service worker's voice cache (`isVoicePath`, origin check) keeps working offline. Do not point the voice files at the bucket directly: the service worker ignores cross-origin requests.
- Bucket objects are uncompressed (Range-safe, correct `Content-Length`) with `Cache-Control: public, max-age=31536000, immutable`, under the versioned prefix `MODELS_PREFIX=v1`. New voice weights go under a new prefix (`MODELS_PREFIX=v2 ./deploy.sh bucket deploy cors`); new companion models get a new file name anyway.

## Build-time settings

- `VITE_API_URL=/api`, `VITE_PLANNING_API=/api`, `VITE_API_BASE=/api` are set in the Dockerfile. Locally they come from the gitignored `apps/web/.env.local`.
- Never add a `VITE_*` variable holding a secret: Vite inlines all of them (SECURITY.md).

## Checks before a deploy

```bash
bash -n deploy/gcp/*.sh
gcloud meta list-files-for-upload <stage-dir>        # what Cloud Build would receive
gitleaks detect --source . --log-opts="--all" --redact
```

Validated on 28.11. without Docker: the Dockerfile steps (npm ci, web build with the three `VITE_*`, key scan, precompress, `npm prune --omit=dev`, runtime layout) ran on the exact upload set with Node 24.22.3. The server was started from the runtime layout, and `smoke.sh` passed all non-bucket checks against it. The `open`, `costly` and `gate` modes, the rate limits (429 after 12 planning POSTs), the body limit (413), the SPA fallback, Range on static files and path traversal (404) were tested.

## Teardown

`./teardown.sh` removes the service, bucket, secrets, image repo and service accounts, after asking for the project id. The billing link, the budget and the Gemini key in its owner project stay; it prints the commands for those.
