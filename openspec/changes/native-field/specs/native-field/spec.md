## ADDED Requirements

### Requirement: Offline iPhone
The system SHALL reuse the portable pack and deterministic emergency path.

#### Scenario: Offline iPhone acceptance
- **WHEN** an installed iPhone app cold-launches in airplane mode
- **THEN** the saved route, map, profile and companion work on device.

### Requirement: Tour alerts
The system SHALL show timely local alerts for approaching saved hazard intervals.

#### Scenario: Tour alerts acceptance
- **WHEN** position is stale or background permission is unavailable
- **THEN** location limitations and evidence age are visible.
