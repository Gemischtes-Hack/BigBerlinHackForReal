## ADDED Requirements

### Requirement: English display language
The system SHALL show every user-facing text in English by default and SHALL format numbers, dates and times as `en-GB` with a 24-hour clock.

#### Scenario: Planning and saved tours
- **WHEN** a hiker opens **Plan**, **Map**, **My tours** or **On the trail**
- **THEN** navigation, labels, notices, errors and generated plan text are English and times read like `14:30`

#### Scenario: Missing evidence
- **WHEN** a source did not cover the route
- **THEN** the label reads „not checked“

### Requirement: German questions still understood
The field companion SHALL answer in English while it still understands questions and emergencies written in German.

#### Scenario: German emergency
- **WHEN** a hiker types „Mein Freund ist gestürzt“
- **THEN** the emergency view opens with English text and the 112 action

### Requirement: Dark by default
The system SHALL open in the dark theme on every device regardless of the system setting, without a light flash, and SHALL keep a remembered Light or System choice.

#### Scenario: Light system setting
- **WHEN** a hiker with a light system setting opens Wander for the first time
- **THEN** the page is dark from the first paint and **Appearance** shows Dark selected

#### Scenario: Remembered choice
- **WHEN** the hiker picks Light and reloads
- **THEN** the page opens light
