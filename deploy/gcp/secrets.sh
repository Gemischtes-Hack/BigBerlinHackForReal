#!/usr/bin/env bash
# Creates/updates the Secret Manager secrets for Wander from $ENV_FILE without
# printing any value, and lets only the runtime service account read them.
#   ./secrets.sh                 # provider keys from the env file, SESSION_SECRET generated once
#   WANDER_ACCESS=costly ./secrets.sh   # additionally asks for the demo password (hidden input) once
# An existing secret with a different value is kept (so a hosting key set by
# gemini-hosting-key.sh is not overwritten); FORCE_SECRETS=1 adds a new version.
set -euo pipefail
source "$(dirname "$0")/lib.sh"

# ./secrets.sh database-url | maptiler-key | demo-password : one value, hidden input (demo-password: generated).
prompt_secret() {
  local id="$1" label="$2" value
  [[ -t 0 ]] || die "run in a terminal (hidden input)"
  read -r -s -p "$label (hidden): " value
  echo >&2
  [[ -n "$value" ]] || die "empty"
  printf '%s' "$value" | FORCE_SECRETS=1 put_secret "$id"
  unset value
  if gc iam service-accounts describe "$RUNTIME_SA" >/dev/null 2>&1; then grant "$id"; fi
}
guard_project
: "${WANDER_ACCESS:=open}"

# Reads the value from stdin; never echoes it.
put_secret() {
  local id="$1" value current
  value="$(cat)"
  if [[ -z "$value" ]]; then
    warn "secret $id: no value, skipped"
    return 0
  fi
  if ! gc secrets describe "$id" >/dev/null 2>&1; then
    gc secrets create "$id" --replication-policy=user-managed --locations="$REGION" --labels=app=wander >/dev/null
    log "secret $id: created"
  fi
  if [[ -n "$(gc secrets versions list "$id" --filter='state=ENABLED' --limit=1 --format='value(name)')" ]]; then
    current="$(gc secrets versions access latest --secret="$id" 2>/dev/null || true)"
    if [[ "$current" == "$value" ]]; then
      log "secret $id: unchanged"
      return 0
    fi
    if [[ "${FORCE_SECRETS:-0}" != 1 ]]; then
      log "secret $id: exists with another value, kept (FORCE_SECRETS=1 replaces)"
      return 0
    fi
  fi
  printf '%s' "$value" | gc secrets versions add "$id" --data-file=- >/dev/null
  log "secret $id: new version added"
}

has_version() {
  [[ -n "$(gc secrets versions list "$1" --filter='state=ENABLED' --limit=1 --format='value(name)' 2>/dev/null)" ]]
}

grant() {
  gc secrets add-iam-policy-binding "$1" \
    --member="serviceAccount:${RUNTIME_SA}" --role=roles/secretmanager.secretAccessor --condition=None >/dev/null
}

case "${1:-}" in
  database-url)
    prompt_secret wander-database-url "PostgreSQL URL (postgresql://USER:PASSWORD@/DB?host=/cloudsql/PROJECT:REGION:INSTANCE)"
    exit 0 ;;
  maptiler-key)
    prompt_secret "$MAPTILER_SECRET" "MapTiler browser key"
    exit 0 ;;
  demo-password)
    # Random, stored only in Secret Manager; read it there to hand it to the jury.
    openssl rand -base64 18 | tr -d '/+=\n' | cut -c1-20 | FORCE_SECRETS=1 put_secret wander-demo-password
    if gc iam service-accounts describe "$RUNTIME_SA" >/dev/null 2>&1; then grant wander-demo-password; fi
    exit 0 ;;
  '') ;;
  *) die "usage: $0 [database-url|maptiler-key|demo-password]" ;;
esac

for name in GEMINI_API_KEY GRADIUM_API_KEY TAVILY_API_KEY VONAGE_API_KEY VONAGE_API_SECRET; do
  id="wander-$(echo "$name" | tr 'A-Z_' 'a-z-')"
  env_value "$name" | put_secret "$id"
done

# Session signing key: random, generated once, never leaves Secret Manager.
if ! has_version wander-session-secret 2>/dev/null; then
  openssl rand -base64 48 | tr -d '\n' | put_secret wander-session-secret
fi

# Since #45 (user accounts) there is no shared demo password: visitors register with e-mail,
# password and an SMS code (Vonage), so costly/gate need only SESSION_SECRET and the Vonage pair.

for entry in "${SECRET_MAP[@]}"; do
  id="${entry#*:}"
  if has_version "$id"; then grant "$id"; fi
done
log "runtime SA ${RUNTIME_SA} can read the wander-* secrets that have a value"
