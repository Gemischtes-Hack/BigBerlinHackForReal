## ADDED Requirements

### Requirement: Offline answers
The system SHALL resolve 13 documented intent classes from stored tour data or ask for clarification.

#### Scenario: Offline answers acceptance
- **WHEN** the user asks Wie weit noch, Wo ist Wasser or Schaff ich es vor Dunkelheit
- **THEN** the answer cites the matching tour facts and identifies missing location or daylight inputs.

### Requirement: Emergency path
The system SHALL route emergencies through deterministic rules.

#### Scenario: Emergency path acceptance
- **WHEN** the user asks for emergency help with location permission denied
- **THEN** the call control remains available and position is explicitly unavailable.
