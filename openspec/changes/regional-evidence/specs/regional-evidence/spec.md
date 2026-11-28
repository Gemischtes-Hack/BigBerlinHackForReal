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

### Requirement: Avalanche region coverage
The system SHALL place each route stretch in an official avalanche warning region from SLF or the Euregio service and show the bulletin validity in that region's local time.

#### Scenario: Tyrol route
- **WHEN** a route lies in Tyrol
- **THEN** the stretch shows the Euregio bulletin level and validity in Europe/Vienna with its source.

#### Scenario: Unsupported region
- **WHEN** a route lies outside every supported warning region, such as Berlin or Chamonix
- **THEN** the stretch shows nicht geprüft with the providers asked, their sources and the check time.

### Requirement: Glacier intersection
The system SHALL mark route stretches that cross mapped glacier polygons with their length and map source.

#### Scenario: Glacier crossing
- **WHEN** a route crosses an OpenStreetMap glacier
- **THEN** the stretch, its length and a link to the glacier object are shown.
