## ADDED Requirements

### Requirement: Terrain controls
The system SHALL offer aerial, topo, slope and 3D views with overview and walk modes.

#### Scenario: Terrain controls acceptance
- **WHEN** a user enters walk mode
- **THEN** WASD, arrows and mouse move through terrain with time-of-day lighting.

### Requirement: Seasonal simulation
The system SHALL toggle forest, snow and seasons and identify simulated conditions.

#### Scenario: Seasonal simulation acceptance
- **WHEN** a future date is selected
- **THEN** layers show sources and uncertainty for satellite, monitoring, forecast and historical inputs.

### Requirement: 3D terrain camera
The system SHALL offer a 3D camera mode in the WebGL map that tilts over terrain built from the keyless elevation source, and SHALL keep route, markers and the place callout anchored while tilted.

#### Scenario: Entering and leaving 3D
- **WHEN** a user switches the map to 3D and back to 2D
- **THEN** the camera tilts over exaggerated terrain, and leaving 3D returns to the 2D centre and zoom the user left with pitch and bearing reset.

#### Scenario: Relief, not a tilted flat map
- **WHEN** a user switches the map to 3D online
- **THEN** the camera tilts to 60° and turns to look along the stage from its start, the terrain rises with an exaggeration between 1.3 and 1.5 under a sky with haze, the route is draped on the terrain, start, end and hazard markers stand on it, and a status says "Loading terrain …" until the relief under the view has arrived.

#### Scenario: 3D without a connection
- **WHEN** a user switches the map to 3D offline and no elevation tiles for the view are available on the device
- **THEN** the map stays flat and a status says that 3D needs a connection, and the camera tilts as soon as the device is back online.

### Requirement: Slope classes
The system SHALL shade slope classes computed from the elevation tiles, with 30° and above as steep and 35° and above as very steep, using the caution and hazard roles, and SHALL show a legend that names both thresholds in text.

#### Scenario: Slope legend
- **WHEN** a user turns on the slope layer
- **THEN** steep and very steep ground is shaded below roads and the route, and a legend lists "≥ 30° steil" and "≥ 35° sehr steil" with the elevation source note.

### Requirement: Mobile performance fallback
The system SHALL leave 3D for 2D when frame pacing stays below 15 frames per second while the camera moves, not counting the first 2.5 seconds after 3D opens, SHALL say so in a status notice, and SHALL keep the current selection.

#### Scenario: Slow device
- **WHEN** the 3D view cannot keep 15 frames per second for two consecutive measurement windows while the camera moves (or `?terrain=slow` is set)
- **THEN** the map returns to the 2D view, the 3D toggle is released, a status notice explains why, and the selected position and callout stay as they were.
