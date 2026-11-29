#!/bin/sh
# Writes the system prompt and the GBNF grammar from
# tools/companion-training/src/schema.ts into the app resources. Pass the commit
# the GGUF was trained with; default is the working tree.
# A model trained with the short prompt: scripts/use-model.sh --short <gguf>.
#   scripts/sync-prompt.sh [git-ref]
set -eu
cd "$(dirname "$0")/.."
ROOT=$(git rev-parse --show-toplevel)
SCHEMA=tools/companion-training/src/schema.ts
OUT=WanderCore/Sources/WanderCore/Resources
TMP=.build/schema
mkdir -p "$TMP"
echo '{"type":"module"}' > "$TMP/package.json"
if [ $# -gt 0 ]; then
  git -C "$ROOT" show "$1:$SCHEMA" > "$TMP/schema.ts"
else
  cp "$ROOT/$SCHEMA" "$TMP/schema.ts"
fi
cat > "$TMP/dump.ts" <<'TS'
import { writeFileSync } from "node:fs";
import * as S from "./schema.ts";
const [prompt, grammar, short] = process.argv.slice(2);
writeFileSync(prompt, S.TASK_DESCRIPTION);
writeFileSync(grammar, S.commandGrammar());
writeFileSync(short, S.SHORT_TASK_DESCRIPTION);
TS
# Node 24 strips the types; zod resolves from the root node_modules (npm ci).
node "$TMP/dump.ts" "$OUT/task_description.txt" "$OUT/command.gbnf" "$OUT/short_task_description.txt"
SRC=$([ $# -gt 0 ] && git rev-parse --short "$1" || echo "working tree")
echo "$SRC" > "$OUT/prompt_source.txt"
echo "prompt and grammar from $SRC"
