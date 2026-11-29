# Training log: Wander command model

Everything needed to check the numbers in [`docs/submission/model-card.md`](../../docs/submission/model-card.md): the test sets ([`data/test/`](data/test/README.md)), the final training data and the exact distil labs configs ([`data/train/`](data/train/README.md)), and how each round went.

## Task, teacher, student

- **Task:** one hiker sentence (typed or speech-recognised, English or German) → exactly one line of JSON, one of 13 commands with fixed fields (`src/schema.ts`). distil labs task type `question-answering` with `output_is_json: true`.
- **Task description for the student:** `Befehl als JSON.` (short prompt; the long rules text `TASK_DESCRIPTION` in `src/schema.ts` is given to the teacher via `synthetic_data_generation_instructions`, see `data/train/distil-r13/job_description.json`). The short prompt keeps the on-device prefill small.
- **Teacher:** Kimi K3.1 Pro, low thinking (`moonshotai.kimi-k3.1-pro-low-thinking`, open weights) from r5 on; GLM-5.3 in r3–r4. Judge: `zai.glm-5.3-low-thinking`. Kimi max-thinking and Qwen3.8-2.4T were also evaluated as teachers in r7; all within noise (140–143 of 149), so the cheaper Kimi low stayed.
- **Students:** LFM2.5-350M (shipped, browser/iPhone) and LFM2.5-1.2B-Instruct (shipped, native app). Also tried: Qwen3-0.6B (no better at 1.7× size), Qwen3.5-0.8B (does not load in wllama), gemma-3-270m (platform error, LoRA on `lm_head`).

### distil labs config (as used for r11 and r13)

```yaml
base:
  task: question-answering
  student_model_name: LFM2.5-350M          # LFM2.5-1.2B-Instruct for the 1.2B run
  teacher_model_name: moonshotai.kimi-k3.1-pro-low-thinking
  llm_num_parallel_requests: 32
tuning:
  num_train_epochs: 3
  per_device_train_batch_size: 16
  gradient_accumulation_steps: 1
  learning_rate: 0.0002
evaluation:
  llm_as_a_judge_model_name: zai.glm-5.3-low-thinking
synthgen:
  output_is_json: true
  teacher_temperature: 0.7
  train_generation_target: 1500             # per top-up, e.g. 600 in r11
```

Full files with validation instruction and mutators: `data/train/distil-r11/`, `data/train/distil-r13/`. Training seeds: 123 (default) and 7; the shipped 1.2B is seed 7. Export to GGUF Q4_K_M with llama.cpp b12774 (`export/merge.py`).

## Rounds r4 → r13

Exact match, phone decoding (grammar-constrained, token healing, temperature 0), short prompt. "Platform" = distil labs test split (91–149 seed sentences). Training noise between two seeds on the same data: about 1–3 points on the English sets, up to 4–6 on German and spoken Kesch.

| Round | Change (one per round) | Rows | Student | englisch (100) | englisch2 (178) | sprache_en (250) | kesch (175) | sprache_kesch (159) | DE (180) | Platform | Outcome |
|---|---|---|---|---|---|---|---|---|---|---|---|
| r4 | First real run, short prompt, DE+EN | 1,787 | 350M | 90.0 | 79.8 | 80.0 | – | – | 72.8 | 79.1 | Baseline |
| r5 | Kimi K3.1 Pro as teacher, sharper rules | 2,122 | 350M | – | – | – | – | – | – | 83.7 | Worse than r4 in integration test |
| r6 | Contrast pairs "how far / how long / is it dangerous"; decoder fix | 2,692 | 350M | 89.0 → 96.0 ¹ | 82.6 | 84.4 | – | – | 73.3 | 83.7 | Kept |
| r7 | English + speech first; new `englisch2`, `sprache_en` | 4,358 | 350M | 96.0 | 87.6 | 90.4 | – | – | 80.0 | 85.2 | Kept |
| r7 | same data | 4,358 | 1.2B | 96.0 | 93.8 | 91.2 | 85.1 | 81.1 | 83.3 | – | Mac default until r13 |
| r8 | Main request late in the sentence, place names | 5,450 | 350M | 97.0 | 91.0 | 90.4 | 84.0 | 78.6 | 81.1 | 85.9 | Kept |
| **r9** | Emergency first, fragments, impossible requests, arrival with village names | 6,485 | 350M | 97.0 | 89.9 | 90.4 | **78.3** | **74.8** | 79.4 | **90.6** | **Rejected** |
| r10 | r8 + cleaned r9 rows + 1,583 Kesch-Trek rows | 7,921 | 350M | 97.0 | 91.0 | 92.0 | 84.0 | 81.8 | 83.3 | 89.9 | Kept |
| **r11** | 600 contrast pairs: pain but walking on (`abstieg`) vs injured, cannot continue (`notfall`) | 8,546 | **350M** | **98.0** | **93.3** | **91.6** | **88.0** | **84.9** | **84.4** | **93.3** | **Shipped (browser/iPhone)** |
| r11 | same data | 8,546 | 1.2B | 97.0 | 93.8 | 93.2 | 84.0 | 81.8 | 86.1 | 89.9 | – |
| r12 | Schema v2 (reception, peak, avalanche bulletin, tomorrow) + weakest classes; new `kesch_v2` | 13,012 | 350M | 98.0 | 89.9 | 91.2 | 85.1 | 86.2 | 84.4 | – | 350M loses old sets (capacity) |
| r12 | same data | 13,012 | 1.2B | 99.0 | 92.1 | 93.6 | 87.4 | 83.6 | 83.9 | – | Mac default until r13 |
| **r13** | Contrast pairs: normal weather vs avalanche bulletin | 14,469 | **1.2B s7** | **100.0** | **93.3** | **95.2** | **89.7** | **88.1** | **87.8** | – | **Shipped (native app)**; `kesch_v2` 100.0 |
| r13 | same data | 14,469 | 1.2B s123 | 99.0 | 93.3 | 92.8 | 87.4 | 86.2 | 84.4 | – | Misses a "lost" sentence → not chosen |
| r13 | same data | 14,469 | 350M | 97.0 | 90.4 | 90.8 | 84.6 | 85.5 | 85.6 | – | Below r11 on old sets |

¹ r6 with the old decoder 89.0; after the token-healing fix 96.0 without retraining. r5 was only measured on the platform and in integration tests. Base LFM2.5-350M (untrained): 0 % with the short prompt; 13.0 / 14.0 / 7.6 / 8.0 / 5.7 % on englisch / englisch2 / sprache_en / kesch / sprache_kesch with the full task description.

**What worked:** one targeted top-up per round aimed at the error class seen on the development sets (r8 late main request: englisch2 +3.4; r11 pain vs emergency: kesch +4.0, englisch2 +2.3, platform 93.3 % vs teacher 94–96 %); the decoder fix (+7 points on englisch without training); the 1.2B student once schema v2 grew the output space.

**What failed:** r9. The platform score rose (85.9 → 90.6 %) but the frozen Kesch set, written before any Kesch training row, fell (84.0 → 78.3 %): one mutator taught `ankunft·ende` instead of `tageslicht·ankunft`, and "how long until <place>" became arrival instead of remaining time. r9 was discarded; r10 restarted from r8 and kept only the r9 rows without those labels. Also failed: r5 (new teacher alone did not help in integration), Qwen3-0.6B (bigger, not better), 350M on schema v2 (r12/r13 lose 3–6 points on old sets).

**Locked German set** (run once, 29 Nov 09:22, after all training): base 0.0 %, 350M r11 73.3 % [65.0–80.8], 1.2B r13s7 78.3 % [70.8–85.8] exact match; details in the model card.

Platform cost for all rounds: about $75.

## Reproduce the evaluation

```sh
npm --prefix tools/companion-training ci
# serve a GGUF with an OpenAI-compatible server, e.g. llama.cpp b12774
llama-server -m wander-lfm2.5-350m-r11-short-Q4_K_M.gguf --port 3209 --no-jinja
# score a set (named sets: entwicklung, englisch, mensch; any other set by path, relative to tools/companion-training)
npm --prefix tools/companion-training run eval -- --set data/test/englisch2.txt --url http://127.0.0.1:3209/v1 --name r11
npm --prefix tools/companion-training run eval -- --set data/test/kesch.txt --url http://127.0.0.1:3209/v1 --name r11
npm --prefix tools/companion-training run table -- --set englisch2
# locked set: once per model, logged in eval/runs/gesperrt-log.txt
npm --prefix tools/companion-training run eval -- --set gesperrt --confirm-gesperrt --url http://127.0.0.1:3209/v1 --name r11
```

This scores free decoding through the server. The published numbers use the app's phone decoding (grammar plus token healing, `packages/offline/src/companion/constrained.ts`), which is 0–1 point different on the English sets. Model downloads: `apps/web/MODELS.md`. Check the data first: `shasum -a 256 -c SHA256SUMS` in `data/test/` and `data/train/`.
