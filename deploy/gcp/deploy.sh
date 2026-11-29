#!/usr/bin/env bash
# Wander -> Google Cloud Run (web + API in one container) + public model bucket.
#   ./deploy.sh                 all steps: preflight apis accounts bucket secrets deploy cors smoke qr
#   ./deploy.sh deploy smoke    only some steps (any order you list)
#   ./deploy.sh billing         link BILLING_ACCOUNT to the project (explicit only, not part of "all")
#   ./deploy.sh pause | resume  take the service and the bucket off the internet and back (explicit only)
# Idempotent: re-running skips what exists. Needs gcloud (logged in) and node locally; no Docker.
# Only "secrets" reads the local env file and only "bucket" the local model files, so a redeploy
# (./deploy.sh deploy smoke) needs neither.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-wander-bbh-2026}"
REGION="${REGION:-europe-west3}"          # Frankfurt; europe-west6 = Zürich, europe-west10 = Berlin (same Tier-2 prices)
SERVICE="${SERVICE:-wander}"

WANDER_ACCESS="${WANDER_ACCESS:-open}"     # open | costly | gate   (see README: sign-in, #45 accounts)
WANDER_ACCOUNTS="${WANDER_ACCOUNTS:-off}"  # off | demo (one secret demo account) | sms (Vonage) | test (shows a test login: never hosted)
WANDER_GUEST_MODE="${WANDER_GUEST_MODE:-0}" # 1: no sign-in wall, a guest account per visitor (needs accounts + DATABASE_URL)
MIN_INSTANCES="${MIN_INSTANCES:-0}"        # 1 during judging (no cold start), back to 0 afterwards
MAX_INSTANCES="${MAX_INSTANCES:-3}"        # hard cap on parallel instances = cap on spend and on abuse
CONCURRENCY="${CONCURRENCY:-40}"
MEMORY="${MEMORY:-2Gi}"                  # with accounts on, two app instances + PGlite in the in-memory /tmp need ~1.1 GiB
GIT_REF="${GIT_REF:-HEAD}"                 # what gets built, exported with `git archive` (repo stays untouched)
BUILD_SA_MODE="${BUILD_SA_MODE:-dedicated}" # dedicated | default (Cloud Build's default SA)
export PROJECT_ID REGION SERVICE WANDER_ACCESS WANDER_ACCOUNTS GIT_REF

source "$(dirname "$0")/lib.sh"
guard_project

step_preflight() {
  log "preflight: project $PROJECT_ID, region $REGION, service $SERVICE, access $WANDER_ACCESS, accounts $WANDER_ACCOUNTS, guests $WANDER_GUEST_MODE, ref $GIT_REF, model $MODEL_FILE"
  command -v gcloud >/dev/null || die "gcloud missing"
  node_bin >/dev/null
  [[ -n "$(gcloud auth list --filter=status:ACTIVE --format='value(account)')" ]] || die "gcloud auth login first"
  gcloud projects describe "$PROJECT_ID" --format='value(projectId)' >/dev/null || die "project $PROJECT_ID not found / no access"
  [[ "$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)' 2>/dev/null)" == True ]] \
    || die "billing not linked: BILLING_ACCOUNT=… ./deploy.sh billing   (or Console > Billing)"
  [[ -r "$ENV_FILE" ]] || warn "no env file at $ENV_FILE: the secrets step needs it, a redeploy does not"
  git -C "$REPO_DIR" rev-parse --verify --quiet "$GIT_REF^{commit}" >/dev/null || die "ref $GIT_REF not found in $REPO_DIR"
  while IFS=$'\t' read -r src _; do [[ -f "$src" ]] || warn "model file missing: $src (only the bucket step needs it)"; done < <(model_files)
  log "preflight ok ($(gcloud auth list --filter=status:ACTIVE --format='value(account)'))"
}

step_billing() {
  : "${BILLING_ACCOUNT:?set BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX (gcloud billing accounts list)}"
  gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT" >/dev/null
  log "billing account $BILLING_ACCOUNT linked to $PROJECT_ID"
}

step_apis() {
  gc services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
    secretmanager.googleapis.com storage.googleapis.com iam.googleapis.com >/dev/null
  log "APIs enabled"
}

ensure_sa() {
  local name="$1" title="$2"
  if ! gc iam service-accounts describe "${name}@${PROJECT_ID}.iam.gserviceaccount.com" >/dev/null 2>&1; then
    gc iam service-accounts create "$name" --display-name="$title" >/dev/null
    log "service account $name created"
  fi
}

step_accounts() {
  # Runtime: no project roles at all; secretAccessor is granted per secret in secrets.sh.
  ensure_sa "$RUNTIME_SA_NAME" "Wander Cloud Run runtime (reads wander-* secrets only)"
  if [[ "$BUILD_SA_MODE" == dedicated ]]; then
    ensure_sa "$BUILD_SA_NAME" "Wander source builds"
    # Cloud Run Builder: read the uploaded source, write the image, write build logs.
    gc projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${BUILD_SA}" \
      --role=roles/run.builder --condition=None >/dev/null
    log "build SA $BUILD_SA has roles/run.builder"
  fi
}

step_bucket() { "$HERE/bucket.sh" all; }
step_secrets() { "$HERE/secrets.sh"; }

secret_flags() {
  local entry name id out=()
  for entry in "${SECRET_MAP[@]}"; do
    name="${entry%%:*}" id="${entry#*:}"
    [[ -n "$(gc secrets versions list "$id" --filter='state=ENABLED' --limit=1 --format='value(name)' 2>/dev/null)" ]] || continue
    # Session secret and database only matter with accounts; the demo password only in demo mode.
    if [[ "$WANDER_ACCESS" == open && "$WANDER_ACCOUNTS" == off && ( "$name" == SESSION_SECRET || "$name" == DATABASE_URL ) ]]; then continue; fi
    if [[ "$WANDER_ACCOUNTS" != demo && "$name" == DEMO_PASSWORD ]]; then continue; fi
    out+=("${name}=${id}:latest")
  done
  local IFS=,
  echo "${out[*]+"${out[*]}"}"
}

STAGE=""
trap 'if [[ -n "$STAGE" ]]; then rm -rf "$STAGE"; fi' EXIT

step_deploy() {
  local stage secrets build_flags=()
  STAGE="$(mktemp -d -t wander-stage)"
  stage="$STAGE"
  git -C "$REPO_DIR" archive --format=tar "$GIT_REF" | tar -x -C "$stage"
  mkdir -p "$stage/.hosting"
  cp "$HERE/Dockerfile" "$HERE/.gcloudignore" "$stage/"
  cp "$HERE/server/server.mjs" "$HERE/server/scan-bundle.mjs" "$HERE/server/precompress.mjs" "$stage/.hosting/"
  # Optional satellite basemap: the MapTiler browser key is public by design (origin-restricted at MapTiler).
  # Vite reads apps/web/.env.production.local in production builds; the key never touches the repo.
  if [[ -n "$(gc secrets versions list "$MAPTILER_SECRET" --filter='state=ENABLED' --limit=1 --format='value(name)' 2>/dev/null)" ]]; then
    { printf 'VITE_MAPTILER_KEY='; gc secrets versions access latest --secret="$MAPTILER_SECRET"; echo; } > "$stage/apps/web/.env.production.local"
    log "MapTiler key added to the build (satellite basemap on)"
  fi
  log "staged $GIT_REF ($(git -C "$REPO_DIR" rev-parse --short "$GIT_REF")) in $stage ($(du -sh "$stage" | cut -f1))"

  # Never upload a key: fail if any exact secret value occurs anywhere in the source we send.
  secret_values | node "$HERE/server/scan-bundle.mjs" "$stage" --values-from-stdin --values-only \
    || die "a secret value is in the source tree of $GIT_REF: remove it (and rotate the key) before deploying"

  secrets="$(secret_flags)"
  if [[ ( "$WANDER_ACCOUNTS" != off || "$WANDER_ACCESS" != open ) && "$secrets" != *DATABASE_URL=* ]]; then
    # Embedded PGlite lives in one instance's /tmp: a second instance would not know the accounts.
    warn "no wander-database-url: accounts use PGlite in /tmp (lost on restart/redeploy); forcing MAX_INSTANCES=1"
    MAX_INSTANCES=1
  fi
  [[ -n "$secrets" ]] || warn "no secrets mapped: API runs without provider keys (recorded/rule fallbacks)"
  if [[ "$secrets" == *DATABASE_URL=* ]] && gc sql instances describe "$CLOUDSQL_INSTANCE" >/dev/null 2>&1; then
    build_flags+=(--add-cloudsql-instances="${PROJECT_ID}:${REGION}:${CLOUDSQL_INSTANCE}")
    log "Cloud SQL $CLOUDSQL_INSTANCE attached (unix socket)"
  fi
  [[ "$BUILD_SA_MODE" == dedicated ]] && build_flags+=(--build-service-account="projects/${PROJECT_ID}/serviceAccounts/${BUILD_SA}")

  log "building on Cloud Build + deploying (takes ~4-6 min)"
  gc run deploy "$SERVICE" --source="$stage" --region="$REGION" \
    ${build_flags[@]+"${build_flags[@]}"} \
    --service-account="$RUNTIME_SA" \
    --allow-unauthenticated --ingress=all \
    --cpu=1 --memory="$MEMORY" --cpu-boost \
    --concurrency="$CONCURRENCY" --min-instances="$MIN_INSTANCES" --max-instances="$MAX_INSTANCES" \
    --timeout=120 --session-affinity \
    --set-env-vars="WANDER_ACCESS=${WANDER_ACCESS},WANDER_ACCOUNTS=${WANDER_ACCOUNTS},WANDER_GUEST_MODE=${WANDER_GUEST_MODE},MODELS_BASE_URL=${MODELS_BASE_URL},SESSION_TTL_MIN=${SESSION_TTL_MIN:-240}" \
    --set-secrets="$secrets" \
    --labels=app=wander
  log "deployed: $(service_url)"
}

step_cors() {
  local urls
  urls="$(service_urls)"
  [[ -n "$urls" ]] || die "service URL unknown; deploy first"
  # shellcheck disable=SC2086
  "$HERE/bucket.sh" cors $urls
}

# Off the internet without deleting anything: internal ingress, no public invoker, bucket not public.
step_pause() {
  gc run services update "$SERVICE" --region="$REGION" --ingress=internal >/dev/null
  gc run services remove-iam-policy-binding "$SERVICE" --region="$REGION" \
    --member=allUsers --role=roles/run.invoker >/dev/null 2>&1 || true
  "$HERE/bucket.sh" private
  log "paused: $SERVICE only reachable internally, gs://$BUCKET not public (./deploy.sh resume smoke)"
}

step_resume() {
  gc run services update "$SERVICE" --region="$REGION" --ingress=all >/dev/null
  gc run services add-iam-policy-binding "$SERVICE" --region="$REGION" \
    --member=allUsers --role=roles/run.invoker >/dev/null
  "$HERE/bucket.sh" public
  log "resumed: $SERVICE public again, objects of gs://$BUCKET readable by name"
}

step_smoke() { "$HERE/smoke.sh" "$(service_url)"; }

step_qr() {
  local url out="${QR_OUT:-$PWD/wander-qr.png}"
  url="$(service_url)"
  [[ -n "$url" ]] || die "service URL unknown; deploy first"
  npx -y qrcode@1.5.4 -t png -w 1024 -e M -o "$out" "$url/" >/dev/null
  log "QR for $url/ -> $out"
}

if [[ $# -gt 0 ]]; then steps=("$@"); else steps=(preflight apis accounts bucket secrets deploy cors smoke qr); fi
for s in "${steps[@]}"; do
  declare -F "step_$s" >/dev/null || die "unknown step: $s"
  "step_$s"
done
url="$(service_url)"
[[ -n "$url" ]] && log "URL: $url"
