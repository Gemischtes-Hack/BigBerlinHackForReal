## ADDED Requirements

### Requirement: Portable example
The system SHALL expose a versioned example without AI or credentials.

#### Scenario: Portable example acceptance
- **WHEN** a contributor opens the synthetic three-stage Swiss fixture
- **THEN** geometry, timed profile, kit, food and example hazards refer to the same stages.

### Requirement: Evidence status
The system SHALL record provider, model, issue time, valid interval, coverage and check status.

#### Scenario: Evidence status acceptance
- **WHEN** one source is unavailable or an unsupported schema arrives
- **THEN** consumers can distinguish missing evidence and explain incompatible versions.
