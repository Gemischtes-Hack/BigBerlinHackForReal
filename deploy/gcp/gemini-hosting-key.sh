#!/usr/bin/env bash
# Creates a dedicated Gemini API key "wander-hosting" in the Google project that
# owns the team's current GEMINI_API_KEY (that project carries the Gemini
# billing), restricted to the Generative Language API, and stores it ONLY in
# Secret Manager of $PROJECT_ID. The key is never printed or written to disk.
#   ./gemini-hosting-key.sh            # owner project found via `api-keys lookup`
#   GEMINI_OWNER_PROJECT=my-proj ./gemini-hosting-key.sh
# Note: `api-keys lookup` takes the key as an argument (briefly visible in the local process list).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
guard_project
DISPLAY_NAME="${GEMINI_KEY_NAME:-wander-hosting}"
SECRET_ID=wander-gemini-api-key

owner="${GEMINI_OWNER_PROJECT:-}"
if [[ -z "$owner" ]]; then
  parent="$(gcloud services api-keys lookup "$(env_value GEMINI_API_KEY)" --format='value(parent)' 2>/dev/null || true)"
  [[ -n "$parent" ]] || die "lookup failed (key from AI Studio in a project you cannot see?). Set GEMINI_OWNER_PROJECT."
  number="$(echo "$parent" | sed -E 's#^projects/([^/]+)/.*#\1#')"
  owner="$(gcloud projects describe "$number" --format='value(projectId)')"
fi
refuse_project "$owner"
log "Gemini key owner project: $owner"

name="$(gcloud services api-keys list --project="$owner" --filter="displayName=$DISPLAY_NAME" --format='value(name)' --limit=1)"
if [[ -z "$name" ]]; then
  gcloud services api-keys create --project="$owner" --display-name="$DISPLAY_NAME" \
    --api-target=service=generativelanguage.googleapis.com --quiet >/dev/null 2>&1
  name="$(gcloud services api-keys list --project="$owner" --filter="displayName=$DISPLAY_NAME" --format='value(name)' --limit=1)"
  [[ -n "$name" ]] || die "key creation failed"
  log "created key $DISPLAY_NAME ($name), restricted to generativelanguage.googleapis.com"
else
  log "key $DISPLAY_NAME exists ($name)"
fi

if ! gc secrets describe "$SECRET_ID" >/dev/null 2>&1; then
  gc secrets create "$SECRET_ID" --replication-policy=user-managed --locations="$REGION" --labels=app=wander >/dev/null
fi
current="$(gc secrets versions access latest --secret="$SECRET_ID" 2>/dev/null || true)"
key="$(gcloud services api-keys get-key-string "$name" --format='value(keyString)')"
if [[ "$current" == "$key" ]]; then
  log "secret $SECRET_ID already holds the hosting key"
else
  printf '%s' "$key" | gc secrets versions add "$SECRET_ID" --data-file=- >/dev/null
  log "secret $SECRET_ID: hosting key stored as new version"
fi
unset key current
gc secrets add-iam-policy-binding "$SECRET_ID" --member="serviceAccount:${RUNTIME_SA}" \
  --role=roles/secretmanager.secretAccessor --condition=None >/dev/null 2>&1 || true
log "done. Redeploy (./deploy.sh deploy) so new instances read it."
