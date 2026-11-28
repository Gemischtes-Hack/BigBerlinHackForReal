## ADDED Requirements

### Requirement: Responsive map
The system SHALL open the topographic map with floating desktop panels or a mobile bottom sheet.

#### Scenario: Responsive map acceptance
- **WHEN** a hiker opens the example on a phone in dark mode
- **THEN** the route stays visible while the sheet exposes stage metrics and hazards.

### Requirement: Linked exploration
The system SHALL synchronize hazard selection and playback between map and elevation profile.

#### Scenario: Linked exploration acceptance
- **WHEN** the user taps an icy segment or scrubs the profile
- **THEN** the same interval, route-local time, temperature, wind, precipitation and freezing level appear in both views.
