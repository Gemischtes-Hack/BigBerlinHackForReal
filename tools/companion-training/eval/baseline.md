# Base models, untrained (28 Nov 2026)

Development set (180 sentences), never the locked set. M1, 16 GB, llama.cpp b12774 (`llama-server`, Metal), 4-bit GGUF, temperature 0, at most 64 tokens, system prompt `TASK_DESCRIPTION` (state of that day), no examples. `gbnf` = output constrained to the command grammar (`grammar/command.gbnf`), `none` = free.

| Model | Grammar | Set | n | exact | command | fields | invalid | emergency missed | emergency false | median |
|---|---|---|---|---|---|---|---|---|---|---|
| Rules (prototype) | – | entwicklung | 180 | 93.3 % | 95.6 % | 93.8 % | 0 | 0/10 | 0/170 | <1 ms |
| LFM2.5-350M-Q4_K_M | gbnf | entwicklung | 180 | 12.8 % | 36.7 % | 17.3 % | 0 | 10/10 | 5/170 | 486 ms |
| Qwen3-0.6B-Q4_K_M | gbnf | entwicklung | 180 | 7.2 % | 23.3 % | 9.3 % | 0 | 9/10 | 8/170 | 429 ms |
| SmolLM2-135M-Instruct-Q4_K_M | gbnf | entwicklung | 180 | 2.2 % | 9.4 % | 3.5 % | 0 | 10/10 | 7/170 | 253 ms |
| LFM2.5-350M-Q4_K_M | none | entwicklung | 180 | 0.0 % | 0.0 % | 0.0 % | 180 | 10/10 | 0/170 | 338 ms |
| Qwen3-0.6B-Q4_K_M | none | entwicklung | 180 | 0.0 % | 0.0 % | 0.0 % | 180 | 10/10 | 0/170 | 812 ms |
| SmolLM2-135M-Instruct-Q4_K_M | none | entwicklung | 180 | 0.0 % | 0.0 % | 0.0 % | 180 | 10/10 | 0/170 | 414 ms |

- Without a grammar no base model produces a valid line (code blocks, invented keys, cut off). With the grammar everything is valid but almost everything is wrong, and no model recognises the emergencies. This is the starting point for training.
- The rules were written against this set; their score here says nothing about new sentences. Only the locked set is comparable.
- Times through the local server including HTTP, sequential, after one warm-up call. In the browser (wllama) it gets slower; that is measured on the phone.

Regenerate: `npm --prefix tools/companion-training run table -- --set entwicklung --out eval/baseline.md`, then update these notes.
