# Test sets

Held-out sets in the shared text format (`src/data.ts`), never used for training. Never put them into `train.jsonl`, the seed, the task description or any example shown to a teacher model, and never upload them to distil labs.

- `entwicklung.txt`: 180 German sentences, 36 families. Inspect errors here as often as you like.
- `gesperrt.txt`: 120 German sentences, 24 families, locked with `gesperrt.sha256`. Run it once per model for the final numbers (base and tuned through the same server), then change nothing. `loadTestSet` refuses it if the checksum differs, and `eval` logs every run.
- `englisch.txt`: 100 English sentences, 20 families, same labels.
- `mensch.txt`: sentences typed by the team at the event (instructions in the file).

`entwicklung` and `gesperrt` were written before the event, `englisch` before the first training run. No family appears in two sets. Tags: `[d]` dialect, `[t]` typo, `[a]` speech recognition error, `[m]` ambiguous, `[o]` out of scope.
