# Model card: Wander field companion

Two students trained on the Distil Labs platform for the same task:

| Model | Base | Size (GGUF Q4_K_M) | Used in |
|---|---|---|---|
| `wander-lfm2.5-350m-r11-short` | LFM2.5-350M (Liquid AI) | 229 MB | Browser version (wllama), iPhone fallback |
| `wander-lfm2.5-1.2b-r13s7-short` | LFM2.5-1.2B-Instruct (Liquid AI) | 731 MB | Native app demo (llama.cpp with Metal) |

SHA-256: 350M r11 `af51bf95db3b79273ecac2018edc736c671ea53160664cdda93df8e7b9f7ec7d`, 1.2B r13s7 `21d1650d94cfc7678eda581237ccb3ec3406b439c6fb57391f583b940dce5179`.

## Task

Turn one spoken or typed hiker question into exactly one JSON command, so the app can compute the answer from the stored tour without a connection.

- **Input:** one sentence, as typed or as transcribed by speech recognition. System prompt: `Befehl als JSON.`
- **Output:** one line of JSON, one of 13 commands with fixed fields (`tools/companion-training/src/schema.ts`): `verspaetung`, `pause`, `abstieg`, `umkehr`, `tageslicht`, `finde`, `ankunft`, `rest`, `position`, `wetter`, `stellen`, `notfall`, `unklar`. Schema v1 allows 56 output lines; schema v2 (from r12) adds reception, peak, avalanche bulletin and tomorrow's stage for 60 lines.
- **Examples** (from the English test set): "False alarm, nobody is lost, what time do we reach the summit?" → `{"befehl":"ankunft","ziel":"hoechster_punkt"}`. Any question whether something is safe → `{"befehl":"unklar","grund":"beurteilung"}`.
- **Not the model's job:** answering, judging a danger, or detecting emergencies alone. Fixed keyword rules run first for emergencies, and the answer is computed by code from the stored tour.

Why a model and not just rules: hikers phrase the same need in many ways ("wie lang hemmer no", "are we gonna make it before sunset", "where can I bail out"), speech recognition drops words and question marks, and the main need often comes late in the sentence ("actually, mainly…").

## Data

- **Teachers and writers: open-weight models only.** Seed sentences: GLM-5.3. Teacher for labelling and synthetic generation on the Distil platform: GLM-5.3 in r3–r4, then Kimi K3.1 Pro (low thinking) from r5 on. Test sets: written by Qwen3.5-397B, labelled blind by GLM-5.2, kept only where both agree. Cloud models were used only to compare scores, never to write training rows.
- **Seed:** 195 German and 129 English seed sentences written by GLM-5.3 and checked by `seed/check.ts` for format, counts and overlap with the test sets (`tools/companion-training/seed/`).
- **Synthetic generation on Distil:** each round adds a top-up driven by mutators (style, dialect, speech style, place names, contrast pairs for the weakest classes). Rows that fail the schema validator are dropped.
- **Speech style:** a speech-recognition noise profile (lower case, no punctuation, fillers, repetitions, number words, mishearings, missing question words) is applied to part of the data. Training uses a milder profile than the test sets, so the spoken test sets are not a copy of the training variant.
- **Contamination filter:** before every training run, each new row is compared with every test sentence. Rows that equal a test sentence or have a character-trigram Jaccard similarity of 0.5 or more to one are removed, together with invalid and duplicate rows (for example 80 rows in r7, 48 in r9, 94 in r12). The scoring script also reports a "clean" score without test sentences close to any training row; it was identical to the full score because the sets were already filtered.
- **Final sizes:** r11 8,546 rows (350M shipped), r13 14,469 rows (1.2B shipped).

## Frozen test sets

All test sets were frozen before the training data they guard was generated and never went into training, seed, task description or any example shown to a model. Checksums are SHA-256 of the files.

| Set | Sentences | Language | Content | SHA-256 |
|---|---|---|---|---|
| `englisch` | 100 | English | Held-out written questions | `a35b15be090dcbb58e234b8eafd9b694829e752a405239b7a539dff41485187f` ¹ |
| `englisch2` | 178 | English | Harder second set, written by another model family | `689fcdc7f9072d6547aa02b3248719314204bdd20785283375c7cad33da53ce9` |
| `sprache_en` | 250 | English | `englisch` + `englisch2` through the speech noise profile | derived |
| `kesch` | 175 | English | Questions with the real place names of the Kesch-Trek, frozen before any Kesch training row | `0d8ddf10c2cf0d8d7b889e865f03f6117c1c85850c5ddfc6ef89eb02785dca43` |
| `sprache_kesch` | 159 | English | `kesch` through the speech profile | derived |
| `kesch_v2` | 105 | English | The four schema v2 values and near misses | `6635f8153d7e7ddccaca5c0973fa5b2d301358c845b8d6ba6c016eacc3f8166b` |
| `entwicklung` | 180 | German | German development set | `d95ab07a8a6e944293ab924924ad04478d40d889ba28f42ea4f09064898a2dc7` |
| `gesperrt` (locked) | 120 | German | Locked set, run exactly once at the end | `fca48f7ac69c0e99203012aa059ccf4c27d0fa1d34b8c225e20c3a3f3ee3e38c` |

All sets, including the derived spoken sets and `sprache_de` (165), are in [`tools/companion-training/data/test`](../../tools/companion-training/data/test/README.md) with a checksum manifest `SHA256SUMS` (`gesperrt.sha256` next to it). ¹ The copy of `englisch` in this repository differs only in its first comment line (the path of the format description), so its checksum is `e60af74d…`. The final training data of both shipped models (r11, 8,546 rows; r13, 14,469 rows), the distil labs configs and the round-by-round log are in [`tools/companion-training/data/train`](../../tools/companion-training/data/train/README.md) and [`tools/companion-training/TRAINING.md`](../../tools/companion-training/TRAINING.md).

`englisch`, `englisch2`, `kesch` and `kesch_v2` were used to choose between training runs. Their numbers are therefore development numbers and somewhat optimistic. Only `gesperrt` was never looked at before the final measurement.

## Metric and measurement

- **Exact match:** the whole command must be equal, name and every field. A right command with a wrong field counts as wrong.
- **Phone decoding:** every number below except the Distil platform test uses the same path as the app: system prompt `Befehl als JSON.`, grammar-constrained decoding with token healing, llama.cpp b12774, Q4_K_M, temperature 0.
- **Emergencies** are counted separately: missed emergencies by the model alone, and by the app (rules + model).
- 95 % intervals for the locked set: bootstrap over sentences, 10,000 draws.

## Results: base vs trained (English, held out)

Exact match. Base = untrained LFM2.5-350M, given the full task description with all commands as its prompt (with only the short prompt it scores 0 %). Trained models use the short prompt.

| Set | n | Base LFM2.5-350M | **350M r11** | 1.2B r13s7 |
|---|---|---|---|---|
| English, held out (`englisch`) | 100 | 13.0 % | **98.0 %** | 100.0 % |
| English, harder set (`englisch2`) | 178 | 14.0 % | **93.3 %** | 93.3 % |
| English, spoken style (`sprache_en`) | 250 | 7.6 % | **91.6 %** | 95.2 % |
| Kesch-Trek place names (`kesch`) | 175 | 8.0 % | **88.0 %** | 89.7 % |
| Kesch-Trek, spoken style (`sprache_kesch`) | 159 | 5.7 % | **84.9 %** | 88.1 % |
| Schema v2 values (`kesch_v2`) | 105 | – | – (schema v1) | 100.0 % |

Emergencies across `englisch`, `englisch2`, `sprache_en`, `kesch`, `sprache_kesch` and `entwicklung` (90 emergency sentences): the base model alone caught 8/90; 350M r11 alone caught 88/90, with the rules 90/90. 1.2B r13s7 alone 88/90, with the rules all 110 emergencies including both schema v2 sets, with 15 false alarms in 1,137 non-emergency sentences.

Speed (median per sentence): 73–108 ms for r11 through llama-server on a Mac; base 344–432 ms because it writes longer, invalid output. On an iPhone 14 natively (llama.cpp, Metal), 30–130 ms for the 350M model. In iPhone Safari (wllama, one thread), about 2 s.

## Student vs teacher

| | Distil platform test (149 sentences incl. speech variants) | Size |
|---|---|---|
| Teacher Kimi K3.1 Pro (open weights, low thinking) | 94.0–96.0 % (two runs) | Cloud-scale model, cannot run on a phone |
| **Student LFM2.5-350M r11** | **93.3 %** | 350M parameters, 229 MB in 4 bit |
| Student LFM2.5-1.2B r11 | 89.9 % | 1.2B parameters, 731 MB |
| Base LFM2.5-350M | 0 % | 229 MB |

The 350M student is within 1–3 points of its teacher on the platform test.

## Training rounds

Each round changed one thing. Decisions were made on the development sets; training noise between two seeds of the same data was about 1–3 points on the English sets and up to 4–6 points on German and spoken Kesch.

| Round | Change | Rows | Result |
|---|---|---|---|
| r3 | Pipeline test (long system prompt) | 1,802 | Platform 78.0 % (base 0 %) |
| r4 | First real run: short prompt `Befehl als JSON.`, German + English; students compared: Qwen3-0.6B 81.3 %, LFM2.5-350M 79.1 %, Qwen3.5-0.8B 78.0 % (platform) | 1,787 | English 90 %, German 73 % |
| r5 | Kimi K3.1 Pro becomes teacher (95.7–96.7 % on the r5 platform test; GLM-5.3 had 82–87 % on the r3/r4 tests) | 2,122 | Slightly worse than r4 in integration tests |
| r6 | Contrast pairs for "how far / how long / is it dangerous"; **decoder fix** found | 2,692 | English 89 → 96 % after the fix |
| r7 | English and speech first; new frozen `englisch2` and `sprache_en`; 3 teachers compared (all within noise); Qwen3-0.6B no better at 1.7× size | 4,358 | `englisch2` 87.6 % |
| r8 | Main need late in the sentence, place names | 5,450 | `englisch2` 87.6 → 91.0 % |
| **r9** | **Failed and discarded** (see below) | 6,485 | Kesch 84.0 → 78.3 % |
| r10 | r8 + cleaned r9 rows + 1,583 Kesch-Trek rows | 7,921 | Spoken Kesch +3.2, German +2.2 |
| **r11** | 600 contrast pairs "pain but walking on" vs "injured, cannot continue" | 8,546 | Kesch +4.0, `englisch2` +2.3, platform 93.3 %. **Shipped (350M)** |
| r12 | Schema v2 (reception, peak, avalanche bulletin, tomorrow) + weakest classes; new frozen `kesch_v2` | 13,012 | 350M loses 3–6 points on some old sets (capacity); 1.2B holds them |
| **r13** | Contrast pairs "normal weather" vs "avalanche bulletin" | 14,469 | 1.2B seed 7: held-out English 100 %, harder English 93.3 %, spoken 95.2 %, Kesch 89.7 %. **Shipped (1.2B)** |

Platform cost for all rounds: about $75.

### Iteration that worked: r11 "pain is not an emergency"

After r10 the model confused "my knee hurts, where is the way down" (a descent) with "he is injured and can't continue" (an emergency) in both directions. We generated 600 contrast pairs that differ only in whether the person can still walk. Result on the frozen sets: `kesch` 84.0 → 88.0 %, `sprache_kesch` 81.8 → 84.9 %, `englisch2` 91.0 → 93.3 %, emergencies by the model alone 86/90 → 88/90, platform 89.9 → 93.3 %.

### Iteration that failed: r9

r9 added 1,000 rows for "emergency first", fragments, impossible requests and arrival questions with place names. The Distil platform score went **up** from 85.9 % to 90.6 %. On the frozen Kesch-Trek test, which was written before any Kesch training row, it went **down** from 84.0 % to 78.3 % (spoken 78.6 → 74.8 %). Cause: one mutator ("whether we reach the end, named by its village, before dark") taught `ankunft·ende` instead of `tageslicht·ankunft`, and "how long until <place>" became an arrival question instead of remaining time. r9 was not shipped. r10 started again from r8 and kept only the r9 rows without these two labels. Lesson: a platform score on a test drawn from the same generator does not catch a systematic label error; a separately written frozen set does.

### Decoder fix: token healing

In r6 the trained model scored 96 % with free decoding but only 89 % with the app's constrained decoding on the same sentences. The constrained decoder forced the fixed text between fields, for example `,"grund":`, token by token. Tokenised on its own, that text ends in the token `":`, but in training the model had only seen that token before `null`; before a string value it saw `":"` as one token. After the forced text the model was steered towards `null`, and `abstieg` lost its reason. The fix leaves the last token of forced text to the model, restricted to tokens that continue the text (`packages/offline/src/companion/constrained.ts`). English went from 89 % to 96 % without retraining.

## Locked German set (secondary)

We optimised and present English. The locked set is German, 120 sentences with 10 emergencies, checksum above. It was run exactly once on 29 Nov 2026 at 09:22, after all training had ended, and nothing was changed or repeated afterwards. The base model was measured with the short prompt only.

| Model | Exact | Exact in the app (rules + model) | Command right | Emergencies, model alone | Emergencies with rules | False alarms with rules |
|---|---|---|---|---|---|---|
| Base LFM2.5-350M | 0.0 % | 3.3 % | 10.8 % | 0/10 | 4/10 | 6/110 |
| 350M r11 | 73.3 % [65.0–80.8] | 74.2 % | 81.7 % | 8/10 | 9/10 | 1/110 |
| 1.2B r13s7 | 78.3 % [70.8–85.8] | 78.3 % | 86.7 % | 9/10 | 9/10 | 2/110 |

Why this is lower than the English numbers:

- **Never used for selection.** Every other set influenced which round we kept. This one did not, so it is the unbiased number, and the gap to the German development set (84.4 % for r11) shows how optimistic development numbers are.
- **German.** The r7–r13 top-ups targeted English, speech and the Kesch-Trek, not German.
- **Strict exact match.** A right command with one wrong field counts as wrong. The command alone is right in 81.7 % (r11) and 86.7 % (1.2B).

The one emergency missed even with the rules is "hilffe schnell", a typo that neither the model nor the keyword rules catch. With ten emergencies, one sentence is ten points.

## Limitations

- **Mistakes happen.** About 1 in 8 Kesch-Trek questions maps to a wrong command, more when spoken. A wrong command gives an unhelpful calculation, never an all-clear; safety judgements always answer "unclear".
- **Emergencies are not left to the model.** The rules catch every emergency in the English and Kesch sets, but they also fire on some normal sentences (on the locked set: "Wir haben verschlafen und sind gerade erst los").
- **German is weaker**, and offline speech recognition is English only.
- **Synthetic data.** All training and test sentences are model-written; there are no real hiker recordings. Speech is imitated by a noise profile.
- **Small locked set.** 120 sentences and 10 emergencies give wide intervals.
- **Training noise.** Two seeds on the same data differ by up to 6 points on some sets; the 1.2B seed was chosen on the development sets.

## Licences and hosting

- Base models: LFM2.5-350M and LFM2.5-1.2B-Instruct by Liquid AI under the LFM Open License.
- The trained weights were produced on the Distil Labs platform. Distil Labs allowed us to serve them to visitors' devices for the Big Berlin Hack demo. Any use beyond the hackathon needs their permission again.
- The weights are not in git. They are served from the Google Cloud Storage bucket `wander-bbh-2026-models` (`apps/web/MODELS.md`, `apps/ios/Companion/scripts/fetch-models.sh`).
