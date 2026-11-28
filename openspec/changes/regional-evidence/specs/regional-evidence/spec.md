## ADDED Requirements

### Requirement: Regional overlays
The system SHALL attach closures, wildlife restrictions, shooting times, fall exposure, exits, transit, stations and webcams to relevant route intervals.

#### Scenario: Regional overlays acceptance
- **WHEN** an official feed has no coverage for a region
- **THEN** the layer shows nicht geprüft with source and validity.

### Requirement: Hut details
The system SHALL show detour, contact and booking evidence.

#### Scenario: Hut details acceptance
- **WHEN** a hut is near the trail but opening hours cannot be verified
- **THEN** the detour is measured and opening status is unbekannt.
