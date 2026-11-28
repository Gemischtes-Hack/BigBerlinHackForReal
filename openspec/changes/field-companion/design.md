# Design

Use a small intent classifier and fixed handlers over saved facts. Maintain a rules baseline and benchmark Distil training on held-out paraphrases. Report latency and accuracy separately by device, model and intent.

## Integration

offline-tours. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Decisions

- The classifier is the companion-model student: one sentence in, one of 13 commands out as one line of JSON. Handlers compute every answer from the stored tour; neither the model nor the rules answer a question or judge a danger.
- The command schema moves from tools/companion-training into packages/offline, next to the handlers that consume it. The tooling imports it from there. It is not part of packages/contracts because no tour pack carries it; move it there if a non-TypeScript client needs it as data.
- Emergency rules run on every sentence, in German and English, and override any model output. A negated, past or denied emergency does not fire; a compound such as Notfallset does not either. The emergency answer and call control need neither model nor tour. Position is shown only when measured, with accuracy and age, otherwise as unavailable; the planned position is never used there.
- Handlers read the contract Tour (stages, profile samples, hazards, food, daylight, evidence) rather than the prototype's flat format. Contract 1.x has no huts, shelters, transit stops, toilets or ways down; those answers say "nicht gespeichert" and that absence is not proof. Water is a water stop, Einkehr a meal or shop stop. The way back uses the forward schedule in reverse, which the answer states. Weather uses each sample's source and shows its status at the current time, so a tour reopened after its valid interval reads "veraltet" and missing values read "nicht geprüft".
- Answers follow the question's language (German or English) from a word count; the caller can force one.
- The stored tour is read through a TourSource interface in packages/offline. offline-tours supplies the IndexedDB implementation; until then the shared example backs it. This change implements no storage.
- Browser runtime is wllama 2.3.7, single-threaded. wllama 2.4 and 3.x require WebAssembly Memory64, and loading them hangs on a real iPhone in Safari (measured on the November prototype); 2.3.7 is the last wasm32 build. A single thread needs no cross-origin isolation, so a static host works. Its grammar sampler does not advance, so decoding is constrained in JavaScript to the command lines enumerated from the schema. Loading gives up after 60 s and each sentence after 8 s (the short model takes 2–3 s on an iPhone, long sentences about 6 s); invalid output, errors and timeouts fall back to the rules.
- Each model carries the system prompt it was trained with: the full task description, the short "Befehl als JSON.", a hint after the sentence, or none. The fixed prefix stays in the KV cache when the architecture can roll its cache back; LFM2 cannot, so its whole prompt is read per question and the short prompt keeps that small.
- The 300-sentence sets, Distil runs and evaluation harness live in companion-model. This change provides the schema and the rules baseline they run against.
- The answer and emergency views wait for the apps/web shell from map-workspace. This change ships framework-free models of both views, which the React components render.
