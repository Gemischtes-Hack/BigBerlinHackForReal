## ADDED Requirements

### Requirement: Editable intent
The system SHALL distinguish explicit constraints from assumptions.

#### Scenario: Editable intent acceptance
- **WHEN** a German sentence omits the start date
- **THEN** editable region, date, length, ascent, loop, transport and dog fields show inferred values as angenommen.

### Requirement: Measured alternatives
The system SHALL return up to three distinct measured alternatives and explain shortfalls.

#### Scenario: Measured alternatives acceptance
- **WHEN** a request asks for a lake and a hut
- **THEN** each claimed visit intersects a measured path and each candidate explains matches and misses.

### Requirement: Revision
The system SHALL support shorter routes, direction changes, meal stops and undo.

#### Scenario: Revision acceptance
- **WHEN** a revision fails or the user cancels it
- **THEN** the previous result remains available and successful revisions carry a before/after summary.

### Requirement: GPX intake
The system SHALL evaluate uploaded GPX geometry.

#### Scenario: GPX intake acceptance
- **WHEN** a file contains gaps or invalid coordinates
- **THEN** the preview identifies affected segments before assessment.
