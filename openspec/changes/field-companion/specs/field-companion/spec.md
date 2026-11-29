## ADDED Requirements

### Requirement: Offline answers
The system SHALL resolve 13 documented intent classes from stored tour data or ask for clarification.

#### Scenario: Offline answers acceptance
- **WHEN** the user asks Wie weit noch, Wo ist Wasser or Schaff ich es vor Dunkelheit
- **THEN** the answer cites the matching tour facts and identifies missing location or daylight inputs.

#### Scenario: Planned tour without timetable or coverage map
- **WHEN** the user asks for the last train or for reception on a planned tour that stores neither departures nor a coverage map
- **THEN** the answer names the stored stops or the nearest stored stop, hut or inn on the route and states that no timetable or coverage data is stored, without leaving the answer empty

#### Scenario: Stage of a multi-day tour
- **WHEN** the user opens Unterwegs for a multi-day account tour
- **THEN** the stage in the address, else the stage saved with the tour, else the stage planned for today, else the first stage opens
- **AND** the bundled Kesch-Trek keeps its demo stage from the build setting

### Requirement: Emergency path
The system SHALL route emergencies through deterministic rules.

#### Scenario: Emergency path acceptance
- **WHEN** the user asks for emergency help with location permission denied
- **THEN** the call control remains available and position is explicitly unavailable.
