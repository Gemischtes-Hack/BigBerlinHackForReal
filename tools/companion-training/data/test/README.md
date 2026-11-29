# Test sets

Held-out sets in the shared text format (`src/data.ts`), never used for training. None of them went into `train.jsonl`, the seed, the task description, the mutators or any example shown to a teacher model, and none was uploaded to distil labs. Before every training run, each new row was compared with every sentence here and dropped if it was equal or had a character-trigram Jaccard similarity of 0.5 or more (`../train/README.md`).

Checksums of every file: `SHA256SUMS` (`shasum -a 256 -c SHA256SUMS`). The locked set also has `gesperrt.sha256`, which `loadTestSet` checks.

| File | n | Language | What it tests | Written / frozen | Role |
|---|---|---|---|---|---|
| `gesperrt.txt` | 120 | German | 24 families, 10 emergencies; written after the rules were frozen | before the event | **Locked.** Never used for training or model selection; run exactly once on 29 Nov 09:22 for the final numbers |
| `entwicklung.txt` | 180 | German | 36 families: dialect, typos, speech errors, ambiguous, out of scope | before the event | Development (model selection) |
| `sprache_de.txt` | 165 | German | `entwicklung` through the speech noise profile | 28 Nov, r7 | Development |
| `englisch.txt` | 100 | English | 20 families, written questions | before the first training run | Development |
| `englisch2.txt` | 178 | English | Harder set from another model family: main request at the end ("actually / mainly / never mind"), Alpine place names, distractors and two requests in one sentence, near-miss commands, typos | 28 Nov, before r7 | Development |
| `sprache_en.txt` | 250 | English | `englisch` + `englisch2` as speech-recognition text: lower case, no punctuation, fillers (uh, um, like), repeated words, number words, slurring, misheard words, missing question word, trailing add-ons | 28 Nov, before r7 | Development |
| `kesch.txt` | 175 | English | Questions with the real place names of the Kesch-Trek demo route | 28 Nov 20:10, before any Kesch training row (r10) | Development |
| `sprache_kesch.txt` | 159 | English | `kesch` through the speech profile | 28 Nov, with `kesch` | Development |
| `kesch_v2.txt` | 105 | English | 21 families: the four schema v2 values (reception, peak, avalanche bulletin, tomorrow) and 9 near-miss families | 29 Nov, before r12 generation | Development |
| `sprache_kesch_v2.txt` | 100 | English | `kesch_v2` through the speech profile | 29 Nov, with `kesch_v2` | Development |
| `mensch.txt` | – | mixed | Sentences typed by the team at the event (instructions in the file) | at the event | Spot checks only |

How the English sets were made: `englisch2`, `kesch` and `kesch_v2` were written by Qwen3.5-397B-A17B (Apache 2.0) and labelled blind by GLM-5.2 (MIT); only sentences where both labels agree were kept. They were then filtered against all other test sets and against the training rows of the round before (for `englisch2`: 6 test-near and 10 train-near sentences removed). The `sprache_*` sets are generated from the written sets with the speech profile `test`, which is harsher than the profile `seed` used for training variants, so the spoken test sets are not a copy of what the model saw.

Development sets were used to choose between runs and seeds, so their numbers are somewhat optimistic. Only `gesperrt` was never looked at before the final measurement. No family appears in two sets. Tags: `[d]` dialect, `[t]` typo, `[a]` speech recognition error, `[m]` ambiguous, `[o]` out of scope.

The header comments of the files copied from the training workspace name its paths (`training/lib/data.mts`, `seed/testset.mts`, `lib/asr.mts`); the format is the same as `src/data.ts`. Labels in `kesch_v2` and `sprache_kesch_v2` use schema v2.

Score any of them: `npm --prefix tools/companion-training run eval -- --set data/test/englisch2.txt --url http://127.0.0.1:3209/v1 --name NAME`.
