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

### Requirement: Slope classes
The system SHALL shade slope classes computed from the elevation tiles, with 30° and above as steep and 35° and above as very steep, using the caution and hazard roles, and SHALL show a legend that names both thresholds in text.

#### Scenario: Slope legend
- **WHEN** a user turns on the slope layer
- **THEN** steep and very steep ground is shaded below roads and the route, and a legend lists "≥ 30° steil" and "≥ 35° sehr steil" with the elevation source note.

### Requirement: Mobile performance fallback
The system SHALL leave 3D for 2D when frame pacing stays below 20 frames per second during rendering, SHALL say so in a status notice, and SHALL keep the current selection.

#### Scenario: Slow device
- **WHEN** the 3D view cannot keep 20 frames per second for two consecutive measurement windows (or `?terrain=slow` is set)
- **THEN** the map returns to the 2D view, the 3D toggle is released, a status notice explains why, and the selected position and callout stay as they were.
