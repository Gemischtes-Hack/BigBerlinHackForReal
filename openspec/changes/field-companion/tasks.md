## 1. Delivery

- [ ] 1.1 Define 13 intents and reproducible 300-utterance evaluation with leak-free splits, compare baseline and distilled model on phone.
- [ ] 1.2 Implement fixed emergency UI, measured location with age and accuracy when available, and deliberate call action independent of inference.
- [x] 1.3 Move the command schema, parser, grammar and decoding candidates into packages/offline with tests.
- [x] 1.4 Add emergency rules in German and English with negation, past tense and compound exceptions that override the model.
- [x] 1.5 Answer every command in German and English from the contract tour, citing stage facts and sources and naming missing location or daylight inputs.
- [x] 1.6 Run the model in the browser with wllama 2.3.7 single-threaded, JS-constrained decoding, a 60 s load timeout, the system prompt per model and the rules fallback.
- [x] 1.7 Read the stored tour through a TourSource interface backed by the shared example until offline-tours provides storage.

## 2. Handoff

- [ ] 2.1 Run each acceptance scenario in the delta spec and record the fixture, result and reproduction steps in the PR.
