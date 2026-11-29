#!/usr/bin/env bash
# Public model bucket: companion GGUF + offline voice weights.
#   ./bucket.sh            create bucket (idempotent), public read on THIS bucket only, upload missing files
#   ./bucket.sh cors URL…  set CORS for the given origins (+ $RENDER_ORIGIN and localhost dev ports)
#   ./bucket.sh public     objects readable by anyone, the bucket itself not listable
#   ./bucket.sh private    no public access at all (deploy.sh pause)
# Objects are uploaded uncompressed (no -z/-j): gzip transcoding would break
# Range requests and the Content-Length the companion uses for progress.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
guard_project

CACHE_CONTROL="public, max-age=31536000, immutable"

content_type() {
  case "$1" in
    *.json) echo "application/json" ;;
    *) echo "application/octet-stream" ;;
  esac
}

create_bucket() {
  if gc storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
    log "bucket gs://$BUCKET exists"
  else
    gc storage buckets create "gs://$BUCKET" --location="$REGION" --default-storage-class=STANDARD \
      --uniform-bucket-level-access --soft-delete-duration=0 >/dev/null
    log "bucket gs://$BUCKET created in $REGION"
  fi
  make_public
}

# Public read for objects of this bucket only (uniform access: no per-object ACLs).
# legacyObjectReader reads objects by name; objectViewer would also list the bucket.
make_public() {
  gc storage buckets remove-iam-policy-binding "gs://$BUCKET" --member=allUsers --role=roles/storage.objectViewer >/dev/null 2>&1 || true
  gc storage buckets add-iam-policy-binding "gs://$BUCKET" --member=allUsers --role=roles/storage.legacyObjectReader >/dev/null
  log "allUsers can read objects of gs://$BUCKET by name; listing stays private"
}

make_private() {
  local role
  for role in roles/storage.objectViewer roles/storage.legacyObjectReader; do
    gc storage buckets remove-iam-policy-binding "gs://$BUCKET" --member=allUsers --role="$role" >/dev/null 2>&1 || true
  done
  log "gs://$BUCKET is not public"
}

upload() {
  local src dst object local_size remote_size
  while IFS=$'\t' read -r src dst; do
    [[ -f "$src" ]] || die "missing model file: $src"
    object="gs://$BUCKET/$MODELS_PREFIX/$dst"
    local_size="$(stat -L -f %z "$src" 2>/dev/null || stat -L -c %s "$src")"
    remote_size="$(gc storage objects describe "$object" --format='value(size)' 2>/dev/null || true)"
    if [[ "$remote_size" == "$local_size" ]]; then
      log "up to date: $dst ($local_size bytes)"
      gc storage objects update "$object" --cache-control="$CACHE_CONTROL" >/dev/null
      continue
    fi
    log "uploading $dst ($((local_size / 1000000)) MB)"
    gc storage cp "$src" "$object" --cache-control="$CACHE_CONTROL" --content-type="$(content_type "$dst")" >/dev/null
  done < <(model_files)
}

set_cors() {
  local file origins
  origins="$( { printf '%s\n' "$@"; printf '%s\n' "$RENDER_ORIGIN" http://localhost:4870 http://127.0.0.1:4870 http://localhost:5173 http://localhost:5180 http://localhost:4173 ${EXTRA_ORIGINS:-}; } | awk 'NF' | sort -u)"
  file="$(mktemp -t wander-cors)"
  ORIGINS="$origins" node -e '
    const origin = process.env.ORIGINS.split("\n").filter(Boolean);
    process.stdout.write(JSON.stringify([{
      origin, method: ["GET", "HEAD"], maxAgeSeconds: 3600,
      responseHeader: ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Range", "ETag", "Cache-Control", "Last-Modified"],
    }], null, 2));' > "$file"
  gc storage buckets update "gs://$BUCKET" --cors-file="$file" >/dev/null
  rm -f "$file"
  log "CORS on gs://$BUCKET for: $(echo "$origins" | tr '\n' ' ')"
}

case "${1:-all}" in
  all) create_bucket; upload ;;
  create) create_bucket ;;
  upload) upload ;;
  cors) shift; set_cors "$@" ;;
  public) make_public ;;
  private) make_private ;;
  *) die "usage: $0 [all|create|upload|cors URL…|public|private]" ;;
esac
