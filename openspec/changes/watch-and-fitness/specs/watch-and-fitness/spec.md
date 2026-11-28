## ADDED Requirements

### Requirement: Wrist question
The system SHALL relay push-to-talk to the companion.

#### Scenario: Wrist question acceptance
- **WHEN** a paired watch asks Wie weit noch
- **THEN** it receives a short text and vibration or a visible disconnected state.

### Requirement: Adjustable fitness
The system SHALL offer optional Apple Health or Strava import.

#### Scenario: Adjustable fitness acceptance
- **WHEN** a user declines, overrides an estimate or revokes access
- **THEN** manual pace remains usable and the updated estimate is explained.
