# Shared settings and helpers for the Wander Cloud Run scripts. Sourced, not run.
# Every value can be overridden from the environment; deploy.sh sets the main ones.
# shellcheck shell=bash

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

: "${PROJECT_ID:=wander-bbh-2026}"
: "${REGION:=europe-west3}"
: "${SERVICE:=wander}"
: "${BUCKET:=${PROJECT_ID}-models}"
# The team's Render beta loads the model files from the bucket too (VITE_COMPANION_ASSET_BASE); empty to leave it out.
: "${RENDER_ORIGIN=https://wander-beta.onrender.com}"
# Versioned prefix: new model files go under a new prefix, so "immutable" caching never serves stale bytes.
: "${MODELS_PREFIX:=v1}"
: "${REPO_DIR:=$(git -C "$HERE" rev-parse --show-toplevel)}"
: "${GIT_REF:=HEAD}"
# Provider keys, read only by secrets.sh (and as a fallback by the key scans).
: "${ENV_FILE:=${REPO_DIR}/apps/api/.env.local}"
# Model files in the layout of apps/web/MODELS.md, read only by bucket.sh.
: "${WANDER_MODELS_DIR:=${HOME}/wander-models}"
: "${RUNTIME_SA_NAME:=wander-run}"
: "${BUILD_SA_NAME:=wander-build}"
# Cloud SQL instance behind DATABASE_URL (unix socket /cloudsql/<connection name>); attached when it exists.
: "${CLOUDSQL_INSTANCE:=wander-pg}"

# The companion GGUF the web build asks for (/models/<name> in apps/web/src/companion/config.ts at $GIT_REF).
expected_model() {
  git -C "$REPO_DIR" show "$GIT_REF:apps/web/src/companion/config.ts" 2>/dev/null \
    | sed -n -E "s#.*url: '/models/([^']+\.gguf)'.*#\1#p" | head -1
}
: "${MODEL_FILE:=$(expected_model)}"
: "${MODEL_FILE:=wander-lfm2.5-350m-r11-short-Q4_K_M.gguf}"

RUNTIME_SA="${RUNTIME_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
BUILD_SA="${BUILD_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
MODELS_BASE_URL="https://storage.googleapis.com/${BUCKET}/${MODELS_PREFIX}"
# Pin the project for every call, whatever the local gcloud default is.
export CLOUDSDK_CORE_PROJECT="$PROJECT_ID"

# env var name -> Secret Manager id. Values only ever travel through pipes.
SECRET_MAP=(
  "GEMINI_API_KEY:wander-gemini-api-key"
  "GRADIUM_API_KEY:wander-gradium-api-key"
  "TAVILY_API_KEY:wander-tavily-api-key"
  "VONAGE_API_KEY:wander-vonage-api-key"
  "VONAGE_API_SECRET:wander-vonage-api-secret"
  "SESSION_SECRET:wander-session-secret"
  # Google Weather API (#46 forecast), restricted to weather.googleapis.com; unused by builds without #46.
  "GOOGLE_WEATHER_API_KEY:wander-google-weather-api-key"
  # PostgreSQL for accounts, profiles and tours; without it PGlite in /tmp (per instance).
  "DATABASE_URL:wander-database-url"
  # Password of the one demo account (WANDER_ACCOUNTS=demo); never in a file in the repo.
  "DEMO_PASSWORD:wander-demo-password"
)
# Public browser key (ends up in the bundle by design, restricted by origin at MapTiler); kept in
# Secret Manager only so it is not lying around. Optional.
MAPTILER_SECRET=wander-maptiler-key

# Model files: local source -> object path below gs://$BUCKET/$MODELS_PREFIX/ (= /models/<path> in the app).
model_files() {
  printf '%s\t%s\n' \
    "$WANDER_MODELS_DIR/$MODEL_FILE" "$MODEL_FILE" \
    "$WANDER_MODELS_DIR/voice/whisper/ggml-tiny.en-q8_0.bin" "voice/whisper/ggml-tiny.en-q8_0.bin" \
    "$WANDER_MODELS_DIR/voice/phonon/model.q8.gguf" "voice/phonon/model.q8.gguf" \
    "$WANDER_MODELS_DIR/voice/phonon/tokenizer.json" "voice/phonon/tokenizer.json" \
    "$WANDER_MODELS_DIR/voice/phonon/config.json" "voice/phonon/config.json" \
    "$WANDER_MODELS_DIR/voice/phonon/default-voice.safetensors" "voice/phonon/default-voice.safetensors"
}

log() { printf '\033[1;34m==>\033[0m %s\n' "$*" >&2; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die() { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

# REFUSE_PROJECTS: space-separated glob patterns of projects the scripts must never touch.
refuse_project() {
  local pattern
  [[ -n "$1" ]] || die "project id is empty"
  for pattern in ${REFUSE_PROJECTS:-}; do
    # shellcheck disable=SC2053
    [[ "$1" == $pattern ]] && die "refusing to touch project '$1' (REFUSE_PROJECTS)"
  done
  return 0
}

guard_project() { refuse_project "$PROJECT_ID"; }

# gcloud pinned to our project, never interactive.
gc() { gcloud --project="$PROJECT_ID" --quiet "$@"; }

# Prints the value of NAME from $ENV_FILE (quotes stripped). Use only inside pipes or $(...).
env_value() {
  [[ -r "$ENV_FILE" ]] || die "env file not readable: $ENV_FILE"
  awk -v k="$1" 'index($0, k "=") == 1 {
      v = substr($0, length(k) + 2); sub(/^[ \t]+/, "", v); sub(/[ \t\r]+$/, "", v)
      if (v ~ /^".*"$/ || v ~ /^\047.*\047$/) v = substr(v, 2, length(v) - 2)
      print v; exit }' "$ENV_FILE"
}

# All non-empty provider secrets, one per line (for exact-value scans): from $ENV_FILE when it
# is there, else from Secret Manager, so a redeploy needs no local env file.
secret_values() {
  local name entry
  if [[ -r "$ENV_FILE" ]]; then
    for name in GEMINI_API_KEY GRADIUM_API_KEY TAVILY_API_KEY VONAGE_API_KEY VONAGE_API_SECRET OPENROUTER_API_KEY; do
      env_value "$name"
    done
    # Keys that live only in Secret Manager, not in the env file.
    for entry in wander-google-weather-api-key wander-tavily-api-key wander-vonage-api-key wander-vonage-api-secret wander-demo-password wander-database-url; do
      { gc secrets versions access latest --secret="$entry" 2>/dev/null && echo; } || true
    done
  else
    for entry in "${SECRET_MAP[@]}"; do
      case "${entry%%:*}" in SESSION_SECRET) continue ;; esac
      { gc secrets versions access latest --secret="${entry#*:}" 2>/dev/null && echo; } || true
    done
  fi | awk 'length($0) >= 8'
}

service_url() {
  gc run services describe "$SERVICE" --region="$REGION" --format='value(status.url)' 2>/dev/null || true
}

# Both URL forms Cloud Run serves (deterministic project-number URL and the hashed one).
service_urls() {
  local number
  number="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)' 2>/dev/null || true)"
  {
    [[ -n "$number" ]] && printf 'https://%s-%s.%s.run.app\n' "$SERVICE" "$number" "$REGION"
    service_url
    gc run services describe "$SERVICE" --region="$REGION" --format='value(metadata.annotations."run.googleapis.com/urls")' 2>/dev/null \
      | tr -d '[]"' | tr ',' '\n'
  } | sed 's#/$##' | awk 'NF' | sort -u
}

node_bin() {
  command -v node >/dev/null || die "node not found (needed for the key scan)"
  echo node
}
