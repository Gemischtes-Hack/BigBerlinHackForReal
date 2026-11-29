# Training data of the shipped models

| File | Rows | Model trained on it | distil labs dataset | SHA-256 |
|---|---|---|---|---|
| `r11-train.jsonl` | 8,546 | `wander-lfm2.5-350m-r11-short` (browser, iPhone fallback; schema v1) | `a29112af-b217-43d9-b80c-8fa702497e12` | `5cf57c6deabb7f7bbce430efdd857ed302e52bc8aca6468ed642e7cbb5f53e1c` |
| `r13-train.jsonl` | 14,469 | `wander-lfm2.5-1.2b-r13s7-short` (native app; schema v2, training seed 7) | `78ba1fbf-ce71-434c-80ba-9586e7b6030c` | `64511f95bd3af5483da6654683c9c158e3473a970f2306baaa08cc29b7a67334` |

These are the exact files uploaded to distil labs (`train.jsonl` of the short-prompt dataset), full and uncompressed (1.7 MB and 2.9 MB). Each row is one chat: user = the hiker's sentence, assistant = one line of JSON. The system prompt `Befehl als JSON.` comes from `job_description.json`. `distil-r11/` and `distil-r13/` hold the `config.yaml` and `job_description.json` of those datasets as uploaded; `focus/` holds the extra mutator sets of the targeted top-ups (r6–r13). The platform test split (149 rows from the seed, incl. speech variants) is not included; it contains no sentence from `../test`.

## How it was generated

1. **Seed:** 195 German and 129 English sentences written by GLM-5.3 (open weights), checked by `seed/check.ts` for format, counts and overlap with the test sets (`seed/README.md`), plus speech variants of the seed made with the mild profile `seed`.
2. **Synthetic generation on distil labs:** the teacher writes and labels new rows from the seed, the task description and mutators (`case` × `style` in `config.yaml`; `focus/*.yaml` for contrast pairs on the weakest classes). Teacher: GLM-5.3 in r3–r4, **Kimi K3.1 Pro (low thinking, open weights) from r5 on**; validation judge GLM-5.3. Rows that fail the teacher's validation instruction are rejected by the platform.
3. **Cleaning before every training run** (`export/clean`): schema validation against `src/schema.ts`, duplicates removed, and a **contamination filter against every test set** in `../test` (exact match after normalising, or character-trigram Jaccard ≥ 0.5). Removed as test-near per round: r5 42, r6 45, r7 80, r8 11, r9 48, r10 31, r12 94 (33 of them close to `kesch_v2`), r13 34.
4. Each round adds its cleaned top-up to the previous round's rows. r10 started again from r8 and kept only the r9 rows without the two faulty labels (see `../../TRAINING.md`). r12 dropped 14 r11 rows whose label changes under schema v2.

Rows per round: r4 1,787 · r5 2,122 · r6 2,692 · r7 4,358 · r8 5,450 · r9 6,485 (discarded) · r10 7,921 · **r11 8,546** · r12 13,012 · **r13 14,469**.

No cloud model wrote or labelled a training row; cloud models were used only to compare scores. No personal data: all sentences are synthetic.

## Licence

Seed rows: GLM-5.3 License (MIT-style, outputs may be used for derivative works; see `seed/README.md`). Generated rows: written by the distil labs teacher (Kimi K3.1 Pro from r5, GLM-5.3 before), open-weight models whose licences allow training on outputs. Test sets: Qwen3.5-397B (Apache 2.0) and GLM-5.2 (MIT). All sentences are synthetic; place names are public geographic names. Model licences are listed in `docs/submission/model-card.md` ("Licences and hosting").
