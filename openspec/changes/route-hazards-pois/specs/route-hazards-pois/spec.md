## ADDED Requirements

### Requirement: Terrain hazards on planned tours
The system SHALL mark terrain hazards along every stage of a planned tour, each with the source it was derived from.

#### Scenario: Steep and demanding stretches
- **WHEN** a hiker opens a planned tour whose route crosses ground of 30° or more, a path graded SAC T3 or higher, a via ferrata, a glacier or scree
- **THEN** each such stretch appears with its severity in the hazard list, on the profile and on the map, and names OpenStreetMap or the elevation model as its source.

#### Scenario: Source not reachable
- **WHEN** map data or the elevation model cannot be reached while the tour is built
- **THEN** the tour still opens, the source is shown as „nicht geprüft“, the affected categories are listed as not checked for those stretches, and no stretch is presented as free of hazards because of the gap.

### Requirement: Places along the route
The system SHALL store places of interest near the route in the tour, with their distance along and off the route, so they show without network.

#### Scenario: Places on map and list
- **WHEN** a hiker opens a planned tour
- **THEN** huts, water, peaks, stops and similar places appear on the map with an icon and name and in a list ordered by kilometre, and opening hours are shown only where the source states them.

#### Scenario: Places offline
- **WHEN** a hiker opens a saved planned tour with the device offline
- **THEN** the same places are listed by kilometre and marked on the profile from the stored tour.

### Requirement: Hazards in the planner
The system SHALL mark hazard stretches and places of the selected variant on the planner map before a tour is built.

#### Scenario: Selecting a variant
- **WHEN** a hiker selects a measured variant
- **THEN** the planner map shows its hazard stretches in the caution and hazard colours and its places, and a text note names the stretches or says that the terrain was not checked.

### Requirement: Readable across contract versions
The system SHALL read tours of schema version 1.0 and 1.1 alike.

#### Scenario: Older tour
- **WHEN** a tour saved as schema version 1.0.0 is opened
- **THEN** it opens as before without a places list.
