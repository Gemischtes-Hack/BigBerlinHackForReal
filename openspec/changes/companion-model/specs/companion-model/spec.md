## ADDED Requirements

### Requirement: Command task
The system SHALL map one German or English sentence to exactly one of 13 commands as one line of JSON with fields in a fixed order, and treat any other output as no answer.

#### Scenario: Command task acceptance
- **WHEN** the model is asked Wie weit ist es noch, Wann wird es dunkel or Mein Freund ist gestürzt und blutet
- **THEN** it returns rest, tageslicht or notfall as valid lines, and an unparsable output falls back to the rules.

### Requirement: Open-weight seed data
The system SHALL generate training seed text only with open-weight models and record model ID, licence, date, call count, cost and per-filter counts.

#### Scenario: Open-weight seed data acceptance
- **WHEN** a contributor runs the seed check on the committed seed
- **THEN** every row validates against the schema, no row repeats another, and no row reaches the similarity threshold to any test sentence.

### Requirement: Contamination check
The system SHALL compare generated training rows of each run with all held-out sets before training.

#### Scenario: Contamination check acceptance
- **WHEN** a generated training set is checked against the development, locked, English and human sets
- **THEN** rows at or above the threshold are listed and removed or excluded from scoring, with their count in the run notes.

### Requirement: Held-out evaluation
The system SHALL report exact match, command, fields, invalid output, missed and false emergencies and latency for base, tuned and rules on the same sets.

#### Scenario: Held-out evaluation acceptance
- **WHEN** the locked set is run for a final number
- **THEN** its checksum is verified, the run is logged, and base and tuned models use the same server, prompt and grammar.

### Requirement: Phone runtime
The system SHALL run the shipped model on the phone without network and fall back to the rules when loading, decoding or parsing fails.

#### Scenario: Phone runtime acceptance
- **WHEN** the companion runs in airplane mode on an iPhone and the model is unavailable or times out
- **THEN** the rules answer, the emergency control stays available, and measured latency is recorded with device and prompt variant.
