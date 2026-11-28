# Design

## Task

The model translates one sentence into exactly one command and answers with one line of JSON: `befehl` first, then that command's fields in a fixed order. It never answers the question and never judges a danger. Thirteen commands: verspaetung (minuten, richtung), pause (minuten), abstieg (grund, art), umkehr, tageslicht (frage), finde (was, richtung), ankunft (ziel), rest (was), position (was), wetter (wann), stellen, notfall, unklar (grund: unverstaendlich, ausserhalb, beurteilung). A Zod schema is the single definition; the GBNF grammar for constrained decoding and the JSON Schema are generated from it. Output that does not parse is null and the rules take over. Emergency words are always also caught by fixed rules, and the emergency control never waits for inference.

The task description doubles as the on-device system prompt and the Distil task description. A short system prompt variant exists for students trained with it.

## Seed data

Training text comes only from open-weight models; closed models may evaluate or check but never write training rows. The seed is generated with GLM-5.3 (weights zai-org/GLM-5.3, GLM-5.3 License) via OpenRouter, one request per command: 195 German sentences (15 per command) and 130 English (10 per command), with dialect, typos, speech recognition errors, numbers in words, denied or past emergencies, two requests, out-of-scope and judgement questions. Every row is validated against the schema, read by a person, listed with a reason in a reject file when dropped, de-duplicated after normalisation, and dropped when its character-trigram Jaccard similarity to any test sentence reaches 0.5 (above the 90th percentile of nearest-neighbour similarity between independently written test sentences). Test sentences are never sent to a model. Provenance (model ID, licence, date, call count, settings, cost, counts per filter) is recorded next to the seed. Raw model responses and API keys stay out of git.

A reference model of a different family may relabel a sample blind for quality control. Its labels are only a signal; each disagreement is decided against the written rules, and corrections are made by people.

## Distil training

Teacher zai.glm-5.3-low-thinking writes the synthetic rows from the seed with two mutators (case and style, German and English) and a validation instruction. Students: LFM2.5-350M (phone), gemma-3-270m and Qwen3-0.6B (phone candidates), Qwen3.5-0.8B (laptop only; wllama 2.3.7 lacks its architecture). Each student is trained with the full task description and with the short system prompt; the shorter prompt keeps the cached prefix small on the phone. Generated rows are checked for schema, duplicates and closeness to every test set before a training run; rows that come too close are removed or excluded from scoring and reported. Teacher evaluations run twice to show the noise; a cloud model may be evaluated for comparison only.

## Evaluation

Held-out sets in the shared text format, never used for training, prompts or examples: development (180 sentences, 36 families, inspect freely), locked (120 sentences, 24 families, sha256 checksum, run once per model for final numbers and logged), English (100 sentences, 20 families) and human (sentences typed by the team at the event). Metrics: exact match, command correct, fields correct, invalid output, emergency missed and emergency false reported separately, median and p90 latency. Base and tuned models run through the same server, prompt and grammar; the rules baseline is reported alongside. Families are the resampling unit for confidence intervals.

## Phone runtime

The shipped model is a Q4_K_M GGUF of about 230 MB, loaded in wllama 2.3.7 single-threaded (newer versions hang on real iOS Safari) with grammar-constrained decoding and a cached system prompt prefix. If loading fails, the model times out or the output is invalid, the rules answer. Latency is measured on an actual iPhone with a fixed sentence list after one warm-up call and reported with device, OS and prompt variant. Model weights are distributed outside git.

## Location

tools/companion-training holds the tooling: seed generation and checks, export to Distil, evaluation harness, grammar export and test sets. It ships to no client, carries data files and its own dependencies (zod, a Python merge script), so it stays outside the npm workspaces and does not touch the root lockfile. The command schema lives there until field-companion moves it into packages/offline; the tooling then imports it from there so the runtime and training read one definition.

## Integration

field-companion consumes the command schema, grammar, task description and the trained GGUF. Document any change to commands or fields with updated test sets and grammar in the same PR.
