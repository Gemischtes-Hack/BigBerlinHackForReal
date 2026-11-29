#!/usr/bin/env bash
# Removes everything deploy.sh created. Asks before deleting.
#   ./teardown.sh              service, bucket + models, secrets, image repo, service accounts
#   KEEP_SECRETS=1 ./teardown.sh   keep Secret Manager entries
# Not touched: the billing link, the budget, the Gemini "wander-hosting" key in
# the Gemini owner project (delete it there: gcloud services api-keys delete … --project=<owner>).
set -euo pipefail
source "$(dirname "$0")/lib.sh"
guard_project

echo "This deletes service '$SERVICE' ($REGION), bucket gs://$BUCKET, the wander-* secrets,"
echo "the cloud-run-source-deploy image repo and service accounts $RUNTIME_SA_NAME/$BUILD_SA_NAME in project $PROJECT_ID."
read -r -p "Type the project id to confirm: " answer
[[ "$answer" == "$PROJECT_ID" ]] || die "aborted"

gc run services delete "$SERVICE" --region="$REGION" 2>/dev/null && log "service deleted" || warn "service not found"
if gc storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
  gc storage rm -r "gs://$BUCKET" >/dev/null && log "bucket deleted"
fi
if [[ "${KEEP_SECRETS:-0}" != 1 ]]; then
  for entry in "${SECRET_MAP[@]}"; do
    id="${entry#*:}"
    gc secrets delete "$id" >/dev/null 2>&1 && log "secret $id deleted" || true
  done
fi
gc artifacts repositories delete cloud-run-source-deploy --location="$REGION" >/dev/null 2>&1 && log "image repo deleted" || true
gc projects remove-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${BUILD_SA}" --role=roles/run.builder --condition=None >/dev/null 2>&1 || true
for sa in "$RUNTIME_SA" "$BUILD_SA"; do
  gc iam service-accounts delete "$sa" >/dev/null 2>&1 && log "service account $sa deleted" || true
done
log "teardown done. Optional: gcloud billing projects unlink $PROJECT_ID  |  gcloud projects delete $PROJECT_ID"
