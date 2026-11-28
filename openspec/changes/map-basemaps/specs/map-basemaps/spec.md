## ADDED Requirements

### Requirement: Planning basemaps
The system SHALL open the map on a detailed topographic basemap that covers every region and SHALL let the hiker switch to a precise national map, imagery or a simplified map, each with its credit.

#### Scenario: Default topographic map
- **WHEN** a hiker opens a tour on the map or in the planner for the first time
- **THEN** the map shows the topographic basemap with paths, contours and names, and the route stays readable on it in light and dark mode.

#### Scenario: National map outside its coverage
- **WHEN** a hiker chooses Swisstopo for a stage outside Switzerland
- **THEN** the map shows the topographic basemap there and says that Swisstopo covers only Switzerland.

#### Scenario: Credits
- **WHEN** any basemap is shown
- **THEN** its source and licence are named in the map attribution and in the stage sources.

### Requirement: Free 3D camera
The system SHALL let the hiker turn and tilt the 3D view from any direction with mouse, keyboard and touch, and return to north.

#### Scenario: Turn with the keyboard modifier
- **WHEN** a hiker in 3D drags with ⌘ (Mac), Ctrl or the right mouse button
- **THEN** the view turns and tilts up to 85°, the compass follows and the hint disappears.

#### Scenario: Back to 2D
- **WHEN** the hiker leaves 3D
- **THEN** the map returns flat and north-up with the selection unchanged.
