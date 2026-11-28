## 1. Delivery

- [ ] 1.1 Port the command schema, grammar export and the four held-out test sets with checksum into tools/companion-training and check that the locked set still matches its checksum.
- [ ] 1.2 Port seed generation, seed check, reject list and provenance notes; `seed:check` reports ready for the German and English seed.
- [ ] 1.3 Port the Distil export (job description, mutators, run configs per teacher and student, full and short prompt) and the evaluation harness with metrics and table.
- [ ] 1.4 Check generated rows of each training run against all test sets before training and record the excluded rows.
- [ ] 1.5 Measure base and tuned students on development, English and human sets, then once on the locked set, and record results with model IDs.
- [ ] 1.6 Measure the shipped GGUF on an actual iPhone and record device, OS, prompt variant and latency.

## 2. Handoff

- [ ] 2.1 Run each acceptance scenario in the delta spec and record the fixture, result and reproduction steps in the PR; hand the schema, grammar and GGUF location to field-companion.
