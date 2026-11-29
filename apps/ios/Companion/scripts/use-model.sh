#!/bin/sh
# Picks the GGUF that goes into the app (weights stay out of git).
#   scripts/use-model.sh [--short] [--ref <commit>] [--fallback <small.gguf>] /path/to/model-Q4_K_M.gguf
# --short: the model was trained with SHORT_TASK_DESCRIPTION as system prompt.
# --ref: commit of tools/companion-training/src/schema.ts it was trained with; syncs the prompt.
# --fallback: a second, smaller model (same prompt) the app loads if the first
#   one fails, or right away when launched with -small. Adds its size to the app.
#   Without it any earlier fallback is removed.
# Two variants for the iPhone, e.g.:
#   scripts/use-model.sh --short $M/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf    (~0.45 GB app)
#   scripts/use-model.sh --short --fallback $M/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf \
#       $M/wander-lfm2.5-1.2b-r13s7-short-Q4_K_M.gguf                           (~1.1 GB app)
set -eu
PROMPT=full
REF=
FALLBACK=
while [ $# -gt 1 ]; do
  case "$1" in
    --short) PROMPT=short; shift ;;
    --ref) REF=$2; shift 2 ;;
    --fallback) FALLBACK=$2; shift 2 ;;
    *) break ;;
  esac
done
cd "$(dirname "$0")/.."
rm -f Models/companion-fallback.gguf Models/companion.fallback-name
if [ -n "$FALLBACK" ]; then
  [ -f "$FALLBACK" ] || { echo "no file: $FALLBACK"; exit 1; }
  ln -sf "$(cd "$(dirname "$FALLBACK")" && pwd)/$(basename "$FALLBACK")" Models/companion-fallback.gguf
  basename "$FALLBACK" > Models/companion.fallback-name
fi
[ -n "$REF" ] && scripts/sync-prompt.sh "$REF"
echo "$PROMPT" > Models/companion.prompt
[ -f "$1" ] || { echo "no file: $1"; exit 1; }
ln -sf "$(cd "$(dirname "$1")" && pwd)/$(basename "$1")" Models/companion.gguf
basename "$1" > Models/companion.name
echo "model: $(basename "$1"), $PROMPT prompt ($(du -hL Models/companion.gguf | cut -f1))"
