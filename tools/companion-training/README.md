# Companion training

Training log with all rounds, configs and results: [TRAINING.md](TRAINING.md).

Tooling for the on-device command model (OpenSpec change `companion-model`). The model does one thing: turn a German or English sentence into one line of JSON, one of 13 commands with fixed fields (`src/schema.ts`). It never answers and never judges a danger; the field companion computes the answer from the saved tour. Invalid output is `null` and the rules take over. Emergency words are always also caught by fixed rules.

This folder ships to no client and keeps its own dependencies and lockfile, so it sits outside the npm workspaces. The command schema moves to `packages/offline` with field-companion; this tooling then imports it from there.

Node 24 runs the TypeScript directly.

```sh
npm --prefix tools/companion-training ci
npm --prefix tools/companion-training test
npm --prefix tools/companion-training run typecheck
npm --prefix tools/companion-training run seed:check      # seed format, counts, overlap with test sets
npm --prefix tools/companion-training run export          # upload folder for distil labs
npm --prefix tools/companion-training run grammar         # rewrite grammar/command.gbnf and command.schema.json
npm --prefix tools/companion-training run eval -- --set entwicklung --url http://127.0.0.1:3209/v1 --name NAME
npm --prefix tools/companion-training run table -- --set entwicklung
```

| Folder | |
|---|---|
| `src/` | command schema, task description, grammar generators, shared text format |
| `seed/` | seed sentences from an open-weight model, generator, checks, provenance (`seed/README.md`) |
| `export/` | distil labs upload folder and the step-by-step training guide (`export/README.md`) |
| `eval/` | scoring against any OpenAI-compatible server (llama-server, distil, cloud) or a local function |
| `grammar/` | GBNF for llama.cpp and wllama, JSON Schema for `response_format` |
| `data/test/` | held-out test sets, for measuring only (`data/test/README.md`) |
| `data/train/` | final training data of the shipped models r11 and r13, distil labs configs (`data/train/README.md`) |

## Data rules

- Training text comes only from open-weight models (seed: GLM-5.3; distil teacher: GLM-5.3 in rounds r3–r4, Kimi K3.1 Pro from r5 on). Cloud models may evaluate, never write training rows.
- The test sets never go into `train.jsonl`, the seed, the task description or any example shown to a model.
- Raw model responses, runs, models and keys stay out of git (`.gitignore`, `.env.example`). Exception: the final training data of the two shipped models and their distil labs configs, published for review in `data/train/`.

## Metrics

**exact**: whole command equal. **command**: name only. **fields**: fields of the expected command, all wrong if the command is wrong. **invalid**: no valid JSON line. **emergency missed / false** apart, because they weigh differently. **median, p90**: time per sentence through the server, sequential, after one warm-up call.

Limits: 120 locked sentences are few (one sentence = 0.8 points), only 10 real emergencies per set, dialect is imitated, no real voice recordings.
