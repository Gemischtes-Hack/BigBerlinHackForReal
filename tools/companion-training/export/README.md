# Training at distil labs, step by step

For the person training. Run everything from the repository root. `$DS`, `$SLM` and so on are the IDs the commands print; note them in `tools/companion-training/export/ids.txt` (ignored).

## 0. Set up once

```sh
npm --prefix tools/companion-training ci
brew install llama.cpp
curl -fsSL https://cli-assets.distillabs.ai/install.sh | sh
distil update
distil auth
distil billing balance
```

Before every job that costs money, check the price with `--dry-run` first.

## 1. Seed

See `seed/README.md`. Continue only when this reports "Bereit":

```sh
npm --prefix tools/companion-training run seed:check
```

## 2. Export

```sh
npm --prefix tools/companion-training run export
```

Writes `tools/companion-training/export/out/`:

| Folder | Contents | Used for |
|---|---|---|
| `dataset/` | `job_description.json`, `config.yaml`, `train.jsonl`, `test.jsonl` | creating the dataset |
| `teacher-glm/`, `teacher-gemini/` | config | teacher evaluation, cloud comparison |
| `smoke/`, `topup/` | 128 and 500 rows | trial run, top-up |
| `train-<student>/` | config per student | parallel trainings |
| `short/` | job description with `SHORT_TASK_DESCRIPTION` | same rows, short system prompt |

`train.jsonl` gets 3 sentences per command, split per language; `test.jsonl` the remaining seed sentences. The system prompt is `TASK_DESCRIPTION` from `src/schema.ts`, the same text the app uses. Changing it makes every trained model stale.

With an own platform test set in seed format: `-- --test FILE`, then the whole seed goes into `train.jsonl` (sentences also in the seed are removed from the test set). The held-out sets in `data/test/` never go to distil labs; they are scored locally (step 8). Never upload the locked set.

## 3. Create the dataset

```sh
distil dataset create --data tools/companion-training/export/out/dataset          # -> $DS
```

## 4. Evaluate the teacher

Start all three at once: GLM twice (the gap is the noise), the cloud model once for comparison. The cloud model only evaluates and never writes training data.

```sh
distil teacher-evaluation create-from-dataset --config tools/companion-training/export/out/teacher-glm/config.yaml $DS
distil teacher-evaluation create-from-dataset --config tools/companion-training/export/out/teacher-glm/config.yaml $DS
distil teacher-evaluation create-from-dataset --config tools/companion-training/export/out/teacher-gemini/config.yaml $DS
distil teacher-evaluation metrics <id>
```

Read GLM's wrong answers. If a rule is missing (for example when `richtung` is `voraus`), add one short rule to `TASK_DESCRIPTION`, export again, create a new dataset and evaluate twice again. At most three rounds; keep the best round, not the last. Then the text is frozen.

## 5. Trial run, then training data

```sh
distil dataset generate-synthetic-data-train --dry-run --config tools/companion-training/export/out/smoke/config.yaml $DS
distil dataset generate-synthetic-data-train --config tools/companion-training/export/out/smoke/config.yaml $DS
```

Read the 128 rows on app.distillabs.ai: are the answers right, and do dialect, numbers in words, denied emergencies, `unklar` and emergencies without the word Notfall appear? If not, change the weights under `mutators` in `export/distil.ts`, export again and repeat the trial. Then the full run with 1500 rows:

```sh
distil dataset generate-synthetic-data-train --dry-run $DS
distil dataset generate-synthetic-data-train $DS                  # may print a new dataset ID -> $DS2
```

Download the generated rows and check them against every held-out set before training (schema, duplicates, trigram similarity from 0.5 as in `seed/README.md`). Remove rows that come too close and note the count in the run notes.

## 6. Train students in parallel

```sh
distil slm create-from-dataset --dry-run --config tools/companion-training/export/out/train-LFM2.5-350M/config.yaml $DS2
distil slm create-from-dataset --config tools/companion-training/export/out/train-LFM2.5-350M/config.yaml $DS2    # -> $SLM_LFM
distil slm status $SLM_LFM
distil slm metrics $SLM_LFM
```

LFM2.5-350M is the phone model (about 230 MB at Q4_K_M), gemma-3-270m and Qwen3-0.6B are further phone candidates, Qwen3.5-0.8B is laptop only: wllama 2.3.7 on the iPhone does not know the `qwen35` architecture, while `lfm2`, `qwen3`, `gemma3` and `llama` load. Train each student with the full and with the short system prompt.

Then inspect errors on the development set (step 8) and make one change per round, for example a targeted top-up of 300 to 700 rows with `topup/config.yaml` and more weight on the weakest case. Only add training data, never replace it.

## 7. Download and convert to GGUF

```sh
mkdir -p tools/companion-training/models && cd tools/companion-training/models
distil slm download --destination lfm $SLM_LFM && tar -xf lfm/model.tar -C lfm
git clone --depth 1 --branch b$(llama-server --version 2>&1 | sed -n 's/.*build \([0-9]*\).*/\1/p') https://github.com/ggml-org/llama.cpp llama.cpp-src
python3 -m venv .venv && .venv/bin/pip install torch transformers peft accelerate ./llama.cpp-src/gguf-py
.venv/bin/python ../export/merge.py lfm lfm-merged
.venv/bin/python llama.cpp-src/convert_hf_to_gguf.py lfm-merged --outfile lfm-f16.gguf --outtype f16
llama-quantize lfm-f16.gguf wander-lfm2.5-350m-Q8_0.gguf Q8_0
llama-quantize lfm-f16.gguf wander-lfm2.5-350m-Q4_K_M.gguf Q4_K_M
rm -rf lfm-merged lfm-f16.gguf
```

Below 1B distil labs recommends Q8_0. Q4_K_M is smaller for the phone; measure both (step 8) and take Q4_K_M only if it scores no worse. `models/` is ignored. Weights stay out of git; field-companion loads the chosen GGUF from where its runtime expects it.

## 8. Score locally: base against tuned

```sh
llama-server -m tools/companion-training/models/wander-lfm2.5-350m-Q8_0.gguf --jinja --port 3209 --chat-template-kwargs '{"enable_thinking": false}'
npm --prefix tools/companion-training run eval -- --set entwicklung --url http://127.0.0.1:3209/v1 --name LFM2.5-350M-tuned-Q8_0 --grammar gbnf
npm --prefix tools/companion-training run eval -- --set englisch --url http://127.0.0.1:3209/v1 --name LFM2.5-350M-tuned-Q8_0 --grammar gbnf
npm --prefix tools/companion-training run table -- --set entwicklung --tags
```

Run the base model the same way through the same server (see `eval/baseline.md`). `eval/runs/<set>__<name>.jsonl` shows every wrong answer.

Cloud comparison, only with `GEMINI_API_KEY` in `.env.local`:

```sh
npm --prefix tools/companion-training run eval -- --set entwicklung --url https://generativelanguage.googleapis.com/v1beta/openai \
  --model gemini-3.8-flash --name gemini-3.8-flash --key-env GEMINI_API_KEY --grammar json
```

## 9. Locked set, exactly once

Base model and the chosen tuned model, same server, same settings, then change nothing:

```sh
npm --prefix tools/companion-training run eval -- --set gesperrt --confirm-gesperrt --url http://127.0.0.1:3209/v1 --name <name>
npm --prefix tools/companion-training run table -- --set gesperrt --out tools/companion-training/eval/final.md
```
