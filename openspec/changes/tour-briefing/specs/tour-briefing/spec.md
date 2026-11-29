## ADDED Requirements

### Requirement: Briefing from stored facts
The system SHALL build a tour briefing only from the saved tour's stages, hazards with their windows, forecast evidence with source and time, daylight, places along the route, bulletin and coverage gaps, and SHALL show the sources with their issue and retrieval times.

#### Scenario: Facts with sources
- **WHEN** a user opens **Briefing** for the Zermatt → Schwarzsee example
- **THEN** the text names 3 stages and the timed icing window, lists the missing weather source as not checked, and the source list shows each model with its issue time

### Requirement: Rephrasing is validated
The system SHALL accept generated briefing text only when every number, time and date appears in the cited facts, every required fact is covered and no reassuring word appears, and SHALL otherwise return the deterministic template.

#### Scenario: Invented number falls back
- **WHEN** the language model answers with a distance that is not in the facts
- **THEN** the API returns the template text with method "template" and the reason

#### Scenario: Never reassure
- **WHEN** the language model calls the tour "sicher" or "safe"
- **THEN** the answer is rejected and the template is returned

### Requirement: Spoken and offline briefing
The system SHALL read the briefing aloud with Gradium when online, follow the UI language with an English option, and keep the text with the saved tour so it opens without a connection.

#### Scenario: Offline text
- **WHEN** a user generated a briefing, downloaded the tour and opens it without a connection
- **THEN** the saved tour shows the same briefing text with its sources and generation time

### Requirement: On-device companion label
The system SHALL label companion answers understood by the on-device model with „Läuft auf dem Gerät“.

#### Scenario: Model answer
- **WHEN** the on-device model understood a question
- **THEN** the answer card shows „Läuft auf dem Gerät“
