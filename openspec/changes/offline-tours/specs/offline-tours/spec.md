## ADDED Requirements

### Requirement: Complete offline tour
The system SHALL cold-open six prepared tours and user-saved tours on a phone without a server.

#### Scenario: Complete offline tour acceptance
- **WHEN** the user selects Für unterwegs speichern, closes the app and relaunches in airplane mode
- **THEN** map, terrain, route, profile, cached weather and bulletin remain navigable with timestamps.

### Requirement: Interrupted download
The system SHALL preserve the previous complete pack during refresh.

#### Scenario: Interrupted download acceptance
- **WHEN** a download fails or storage is exhausted
- **THEN** the old version opens and the incomplete transfer is identified.
