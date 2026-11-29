#!/bin/sh
# Downloads the weights the app bundles (not in git) into Models/ and selects
# the companion model. Map packs are built separately with scripts/map-extract.py.
#   scripts/fetch-models.sh           1.2B r13s7, 350M r11 as fallback (~1.1 GB app)
#   scripts/fetch-models.sh --small   350M r11 only (~0.45 GB app)
set -eu
cd "$(dirname "$0")/.."
BASE=${WANDER_MODELS_URL:-https://storage.googleapis.com/wander-bbh-2026-models/v1}
BIG=wander-lfm2.5-1.2b-r13s7-short-Q4_K_M.gguf
BIG_SHA=21d1650d94cfc7678eda581237ccb3ec3406b439c6fb57391f583b940dce5179
SMALL=wander-lfm2.5-350m-r11-short-Q4_K_M.gguf
SMALL_SHA=af51bf95db3b79273ecac2018edc736c671ea53160664cdda93df8e7b9f7ec7d
PHONON=https://github.com/gradium-ai/xn-ptts/releases/download/v0.8.0/phonon-31m-en-coreml.zip
DIR=${WANDER_MODELS_DIR:-$HOME/wander-models}

fetch() {
  if [ ! -f "$DIR/$1" ]; then
    curl -fL --progress-bar -o "$DIR/$1.part" "$BASE/$1"
    mv "$DIR/$1.part" "$DIR/$1"
  fi
  echo "$2  $DIR/$1" | shasum -a 256 -c -
}

mkdir -p "$DIR" Models
fetch "$SMALL" "$SMALL_SHA"
if [ "${1:-}" = "--small" ]; then
  scripts/use-model.sh --short "$DIR/$SMALL"
else
  fetch "$BIG" "$BIG_SHA"
  scripts/use-model.sh --short --fallback "$DIR/$SMALL" "$DIR/$BIG"
fi

if [ ! -f Models/phonon-31m-en/bundle.json ]; then
  curl -fL --progress-bar -o Models/phonon.zip "$PHONON"
  rm -rf Models/phonon-31m-en
  unzip -q Models/phonon.zip -d Models
  rm Models/phonon.zip
fi
[ -f Models/phonon-31m-en/bundle.json ] || { echo "Phonon bundle not at Models/phonon-31m-en"; exit 1; }
echo "Phonon: Models/phonon-31m-en"
