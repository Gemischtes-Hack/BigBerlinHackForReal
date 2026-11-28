## ADDED Requirements

### Requirement: Local hazard evidence
The system SHALL associate hazards with distance, local time, severity and provenance.

#### Scenario: Local hazard evidence acceptance
- **WHEN** steep trail, exposure, via ferrata, glacier, scree, storm, lightning, heat, cold, fog, dark, recent snow, rain on snow or icing affects an interval
- **THEN** each finding identifies its evidence and any unassessed category.

### Requirement: Start window
The system SHALL evaluate candidate dates within the next 15 days using separate model results.

#### Scenario: Start window acceptance
- **WHEN** a date lacks coverage, any required ensemble falls below 80 percent within agreed bounds, or daylight reserve falls below 60 minutes
- **THEN** the candidate is withheld with a reason and model-specific evidence.

### Requirement: Pace changes
The system SHALL recompute arrival times at normal, leisurely and child pace.

#### Scenario: Pace changes acceptance
- **WHEN** departure changes by 15 minutes using the buttons or slider
- **THEN** hazards move on map and profile and eligible windows can be compared.
