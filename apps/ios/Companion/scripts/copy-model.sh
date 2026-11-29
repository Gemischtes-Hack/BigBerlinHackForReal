#!/bin/sh
# Xcode build phase: puts Models/companion.gguf (set with scripts/use-model.sh)
# into the app bundle, and the Phonon voice if present. Without the GGUF the
# app runs on the fixed rules only.
set -eu
SRC="$SRCROOT/Models/companion.gguf"
DST="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
if [ ! -e "$SRC" ]; then
  echo "warning: no model at $SRC, app uses the fixed rules"
  rm -f "$DST/companion.gguf" "$DST/companion.name" "$DST/companion.prompt"
else
  if [ ! -e "$DST/companion.gguf" ] || [ "$SRC" -nt "$DST/companion.gguf" ] || ! cmp -s "$SRCROOT/Models/companion.name" "$DST/companion.name"; then
    cp -L "$SRC" "$DST/companion.gguf"
  fi
  cp "$SRCROOT/Models/companion.name" "$DST/companion.name" 2>/dev/null || echo "companion.gguf" > "$DST/companion.name"
  cp "$SRCROOT/Models/companion.prompt" "$DST/companion.prompt" 2>/dev/null || echo full > "$DST/companion.prompt"
fi

# Optional smaller model the app falls back to (scripts/use-model.sh --fallback).
FB="$SRCROOT/Models/companion-fallback.gguf"
if [ -e "$FB" ]; then
  if [ ! -e "$DST/companion-fallback.gguf" ] || [ "$FB" -nt "$DST/companion-fallback.gguf" ] || ! cmp -s "$SRCROOT/Models/companion.fallback-name" "$DST/companion.fallback-name"; then
    cp -L "$FB" "$DST/companion-fallback.gguf"
  fi
  cp "$SRCROOT/Models/companion.fallback-name" "$DST/companion.fallback-name"
else
  rm -f "$DST/companion-fallback.gguf" "$DST/companion.fallback-name"
fi

# Phonon (Gradium TTS) Core ML bundle, from the v0.8.0 release asset
# phonon-31m-en-coreml.zip unzipped to Models/phonon-31m-en. Without it the
# app reads answers with the iOS voice.
PH="$SRCROOT/Models/phonon-31m-en"
if [ -f "$PH/bundle.json" ]; then
  rsync -a --delete "$PH/" "$DST/Phonon/"
else
  echo "warning: no Phonon bundle at $PH, answers use the iOS voice"
  rm -rf "$DST/Phonon"
fi

# Offline map per tour (scripts/map-extract.py writes Models/map/<tour id>).
if [ -d "$SRCROOT/Models/map" ]; then
  rsync -a --delete "$SRCROOT/Models/map/" "$DST/Map/"
else
  rm -rf "$DST/Map"
fi
