#!/usr/bin/env bash
# Smoke test of the deployed service. Free checks always run; SMOKE_PAID=1 also
# calls Gemini planning and Gradium TTS once each (a few cents at most).
#   ./smoke.sh [URL]
set -uo pipefail
source "$(dirname "$0")/lib.sh"
guard_project

URL="${1:-$(service_url)}"
[[ -n "$URL" ]] || die "no service URL (deploy first or pass it)"
TMP="$(mktemp -d -t wander-smoke)"
trap 'rm -rf "$TMP"' EXIT
fails=0
ok() { printf '  \033[32mok\033[0m   %s\n' "$*"; }
bad() { printf '  \033[31mFAIL\033[0m %s\n' "$*"; fails=$((fails + 1)); }
check() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }

log "smoke test $URL"

# 1. page + headers
code="$(curl -s -o "$TMP/index.html" -D "$TMP/index.h" -w '%{http_code}' "$URL/")"
check "GET / -> 200 html" '[[ $code == 200 ]] && grep -qi "<html" "$TMP/index.html"'
check "security headers (HSTS, nosniff, frame-ancestors)" 'grep -qi "^strict-transport-security" "$TMP/index.h" && grep -qi "^x-content-type-options: nosniff" "$TMP/index.h" && grep -qi "frame-ancestors" "$TMP/index.h"'
check "index.html not cached long" 'grep -qi "^cache-control: no-cache" "$TMP/index.h"'
check "no COEP header (not needed, would block tiles)" '! grep -qi "^cross-origin-embedder-policy" "$TMP/index.h"'
code="$(curl -s -o /dev/null -w '%{http_code}' "$URL/some/deep/route")"
check "SPA fallback /some/deep/route -> 200" '[[ $code == 200 ]]'
curl -s -D "$TMP/sw.h" -o "$TMP/sw.js" "$URL/sw.js"
check "sw.js no-cache" 'grep -qi "^cache-control: no-cache" "$TMP/sw.h"'
asset="$(grep -o -E '/assets/index-[A-Za-z0-9_-]+\.js' "$TMP/index.html" | head -1)"
curl -s -D "$TMP/asset.h" -o /dev/null -H 'accept-encoding: br, gzip' "$URL$asset"
check "hashed asset immutable + compressed ($asset)" 'grep -qi "immutable" "$TMP/asset.h" && grep -qi "^content-encoding: \(br\|gzip\)" "$TMP/asset.h"'

# 2. API
body="$(curl -s "$URL/health")"
check "/health -> ok" '[[ $body == *"\"ok\":true"* ]]'
cfg="$(curl -s "$URL/api/planning/config")"
check "/api/planning/config answers" '[[ $cfg == *"router"* || $cfg == *"unauthenticated"* ]]'
[[ $cfg == *'"gemini":true'* ]] && ok "Gemini key present on the server" || warn "Gemini key not visible in /api/planning/config ($cfg)"
code="$(curl -s -o /dev/null -w '%{http_code}' "$URL/api/forecast/example/start?source=auto&departureShiftMin=0")"
check "/api/forecast -> 200 (or 401 behind gate)" '[[ $code == 200 || $code == 401 ]]'
acao="$(curl -s -D - -o /dev/null -X OPTIONS "$URL/api/planning/plan" | grep -ci '^access-control-allow-origin' || true)"
check "no wildcard CORS on the API" '[[ $acao == 0 ]]'

# 3. models: same-origin redirect, bucket CORS + Range
gguf="$MODEL_FILE"
loc="$(curl -s -o /dev/null -w '%{redirect_url}' "$URL/models/$gguf")"
check "/models/$gguf -> 302 bucket" '[[ $loc == "$MODELS_BASE_URL/$gguf" ]]'
curl -s -D "$TMP/range.h" -o "$TMP/range.bin" -H "Origin: $URL" -H 'Range: bytes=0-1023' "$MODELS_BASE_URL/$gguf"
check "bucket Range -> 206, 1024 bytes, GGUF magic" 'grep -q " 206" "$TMP/range.h" && [[ $(wc -c < "$TMP/range.bin" | tr -d " ") == 1024 ]] && [[ $(head -c 4 "$TMP/range.bin") == GGUF ]]'
check "bucket CORS allows $URL" 'grep -qi "^access-control-allow-origin: $URL" "$TMP/range.h"'
check "bucket cache-control immutable" 'grep -qi "^cache-control: public, max-age=31536000, immutable" "$TMP/range.h"'
check "bucket no content-encoding (Range-safe)" '! grep -qi "^content-encoding" "$TMP/range.h"'
for path in voice/whisper/ggml-tiny.en-q8_0.bin voice/phonon/model.q8.gguf voice/phonon/tokenizer.json voice/phonon/config.json voice/phonon/default-voice.safetensors; do
  code="$(curl -s -o /dev/null -w '%{http_code}' -I "$MODELS_BASE_URL/$path")"
  check "bucket HEAD $path -> 200" '[[ $code == 200 ]]'
done
code="$(curl -s -o /dev/null -w '%{http_code}' "https://storage.googleapis.com/storage/v1/b/$BUCKET/o")"
check "bucket listing not public (expect 401/403)" '[[ $code == 401 || $code == 403 ]]'

# 4. live bundle: every shell file the service worker precaches, scanned for key patterns and exact values
mkdir -p "$TMP/live"
# The precache list is a quoted array in older builds and one comma-joined string since the route split.
for p in $(grep -o -E '/[A-Za-z0-9_][A-Za-z0-9_./-]*\.(js|mjs|css|json|webmanifest|html)' "$TMP/sw.js" | sort -u) /sw.js; do
  mkdir -p "$TMP/live$(dirname "$p")"
  curl -s -o "$TMP/live$p" "$URL$p"
done
if secret_values | node "$HERE/server/scan-bundle.mjs" "$TMP/live" --values-from-stdin >"$TMP/scan.log" 2>&1; then
  ok "live bundle key scan: $(cat "$TMP/scan.log")"
else
  bad "live bundle key scan: $(cat "$TMP/scan.log")"
fi

# 5. paid calls (optional)
if [[ "${SMOKE_PAID:-0}" == 1 ]]; then
  out="$(curl -s -m 90 -X POST -H 'content-type: application/json' -d '{"sentence":"Rundwanderung ab Zermatt zum Schwarzsee, drei Stunden"}' "$URL/api/planning/plan" | tail -1)"
  check "planning answers with a result" '[[ $out == *"\"type\":\"result\""* ]]'
  [[ $out == *"Gemini nicht"* ]] && warn "planning fell back to rules (Gemini not used)"
  code="$(curl -s -o "$TMP/speak.wav" -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{"text":"Hallo vom Berg.","lang":"de"}' "$URL/api/voice/speak")"
  check "voice speak -> 200 audio" '[[ $code == 200 ]] && [[ $(head -c 4 "$TMP/speak.wav") == RIFF ]]'
fi

if ((fails)); then
  die "$fails check(s) failed"
fi
log "all checks passed"
