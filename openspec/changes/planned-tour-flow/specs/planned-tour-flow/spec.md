## ADDED Requirements

### Requirement: App navigation
The system SHALL let a signed-in hiker reach planning, map, saved tours, the companion and regional coverage from every page.

#### Scenario: Sections from any page
- **WHEN** a hiker is on any section
- **THEN** the header links to every other section and marks the current one.

### Requirement: Planned tour on the map
The system SHALL open a measured alternative as a contract tour on the map with the start check in the route's local time.

#### Scenario: Check a variant
- **WHEN** a hiker picks a variant and chooses „Auf der Karte prüfen“
- **THEN** the map shows that tour, its walking times and the start check, and no weather value is shown that was not obtained.

### Requirement: Save a planned tour
The system SHALL save a planned tour, with the forecast it was checked against, for use without reception.

#### Scenario: Saved and reopened
- **WHEN** a hiker chooses „Offline speichern“ on a planned tour
- **THEN** the tour appears under Meine Touren and opens from device storage.
