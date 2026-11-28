#!/bin/sh
# Downloads the weights the app bundles (not in git) into Models/ and selects
# the companion model. Map packs are built separately with scripts/map-extract.py.
#   scripts/fetch-models.sh
set -eu
cd "$(dirname "$0")/.."
BASE=${WANDER_MODELS_URL:-https://storage.googleapis.com/wander-bbh-2026-models/v1}
GGUF=wander-lfm2.5-350m-r8-short-Q4_K_M.gguf
SHA=5d6e095bdffafd834f173075e9387878ac5a550d02c02b878b7bb359759f92f3
PHONON=https://github.com/gradium-ai/xn-ptts/releases/download/v0.8.0/phonon-31m-en-coreml.zip
DIR=${WANDER_MODELS_DIR:-$HOME/wander-models}

mkdir -p "$DIR" Models
if [ ! -f "$DIR/$GGUF" ]; then
  curl -fL --progress-bar -o "$DIR/$GGUF.part" "$BASE/$GGUF"
  mv "$DIR/$GGUF.part" "$DIR/$GGUF"
fi
echo "$SHA  $DIR/$GGUF" | shasum -a 256 -c -
scripts/use-model.sh --short "$DIR/$GGUF"

if [ ! -f Models/phonon-31m-en/bundle.json ]; then
  curl -fL --progress-bar -o Models/phonon.zip "$PHONON"
  rm -rf Models/phonon-31m-en
  unzip -q Models/phonon.zip -d Models
  rm Models/phonon.zip
fi
[ -f Models/phonon-31m-en/bundle.json ] || { echo "Phonon bundle not at Models/phonon-31m-en"; exit 1; }
echo "Phonon: Models/phonon-31m-en"
