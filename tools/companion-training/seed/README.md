# Seed

`saat.txt` holds 15 German sentences per command (195), `saat_en.txt` 10 English ones per command (129; 9 for ankunft) with the same commands and field values; English families are named `verspaetung-en` and so on. The distil labs teacher generates the training rows from this seed, so the seed sets style and hard cases. distil labs requires training data from an open-weight model, so the sentences come from GLM-5.3, never from a closed model.

```sh
npm --prefix tools/companion-training run seed:generate              # rewrite saat.txt (needs the key, see below)
npm --prefix tools/companion-training run seed:generate -- --lang en # rewrite saat_en.txt
npm --prefix tools/companion-training run seed:generate -- --probe   # 3 sample sentences, writes nothing
npm --prefix tools/companion-training run seed:check                 # must report "Bereit"
```

## Provenance

| | |
|---|---|
| Model | `z-ai/glm-5.3` via OpenRouter, weights `zai-org/GLM-5.3` |
| Licence | GLM-5.3 License (MIT-style: use, modification and derivative works allowed; an extra clause only for "Model as a Service" providers above 10 billion USD revenue) |
| Date | 28 Nov 2026 |
| Calls | German 13 (one per command, 22 sentences each), English 13 (15 each), plus 2 probes |
| Settings | `temperature` 0.9, `reasoning.effort` low, `response_format` json_object |
| Cost | 0.12 USD (German 0.0625, English 0.048, probes 0.007) |

Compared first with `deepseek/deepseek-v4.1-flash` (MIT) on 3 probe sentences each: GLM wrote more natural sentences with correct answers and used a tenth of the reasoning tokens. Models under the Llama licence and closed models were excluded; the free OpenRouter variants belonged to none of the allowed families.

The prompt is in `generate.ts` (`prompt()`, English `promptEn()` with `FOCUS_EN`): sentence length, dialect (Bavarian, Swiss German, Berlin, Swabian) or British and American hiker slang, typos and speech recognition errors, filler words, numbers in words, denied or past emergencies, two requests, sentences that sound like another command, the field values per command (`FOCUS`) and the task description from `src/schema.ts`. The model returns sentence, answer and tags. The test sets are never sent to the model.

## Filters

Each row is checked locally, in this order:

1. answer valid under `commandSchema` and for the requested command; no `< > [ ] = #`; at most 30 words (`"null"` or `minuten: 0` count as null)
2. not in `verworfen.txt`: dropped on review because the answer was wrong or ambiguous (two equal requests), not German or English, or meaningless; the reason follows each sentence
3. same sentence after `normalize` already kept
4. too close to a test sentence (`data/test/`): character trigrams with Jaccard from 0.5, or word Jaccard from 0.75 as in `check.ts`
5. too close to a seed sentence already kept: trigram Jaccard from 0.7

Why 0.5: between the independently written test sentences the nearest-neighbour similarity has a median of 0.27 and a 90th percentile of 0.44; only 8 % reach 0.5. From 0.5 a sentence shares most of its wording with a test sentence; below it shares the topic.

Then 15 (German) or 10 (English) sentences per command: round-robin over the distinct answers so that every field value appears, within one answer rows with more tags first.

| | German | English |
|---|---|---|
| requested | 286 (13 × 22) | 195 (13 × 15), 194 delivered |
| invalid schema or form | 0 (14 before the null rule) | 1 |
| dropped on review | 36 | 19 |
| duplicate | 0 | 0 |
| too close to test sentences | 12 | 13 |
| too close to other seed sentences | 0 | 1 |
| left | 238 (15 to 21 per command) | 161 (9 to 14 per command) |
| in the file | 195 (15 per command) | 129 (10 per command, ankunft 9) |

The English seed was first checked only against the German test sets. Checked against `englisch.txt` as well, 13 English sentences reached the threshold and were replaced from reviewed spare rows (no new call); models trained on the earlier English seed score slightly too well on the English set.

Tags of both files (set by the model, not checked one by one): dialect or slang 97, typo or speech recognition 48, number in words 45, denied emergency 38, two requests 31.

## Key

`OPENROUTER_API_KEY=sk-or-...` in `tools/companion-training/.env.local` (ignored, see `.env.example`). Responses are cached in `seed/raw/` and `seed/raw/en/` (ignored); with a cache present a second run only filters again and makes no call.

## Adding sentences by hand

Write them directly under the matching `==` line, yourself, without looking into `data/test/`, without real names or numbers. `seed:generate` rewrites the file, so add them afterwards. If the answer differs from the default answer, append:

```
<Satz> [w] => minuten=45
<Satz> [d] => richtung=frueher
```

If a sentence belongs to another command, `=> notfall` or the whole answer `=> {"befehl":"rest","was":"zeit"}`. Tags: `[d]` dialect, `[t]` typo, `[a]` speech recognition, `[w]` number in words, `[n]` denied or past emergency, `[x]` two requests, `[m]` ambiguous, `[o]` out of scope.
