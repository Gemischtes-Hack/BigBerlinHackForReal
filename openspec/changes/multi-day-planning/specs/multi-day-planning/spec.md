## ADDED Requirements

### Requirement: Trip fields
The system SHALL read the number of days, the group size and children from the planning sentence and let the hiker set days (1–14), group size (1–20), children and the start date explicitly; explicit values win and unset values are shown as recognised or assumed.

#### Scenario: Days and group from the sentence
- **WHEN** a hiker asks for „3 Tage Hüttentour im Stubaital zu viert“
- **THEN** the plan has three days for four people, both marked as stated in the request.

#### Scenario: Form overrides the sentence
- **WHEN** the sentence says a day tour and the hiker sets two days in the form
- **THEN** the plan has two days and the field is marked as set by the hiker.

### Requirement: Agentic multi-day plan
The system SHALL plan with an AI agent that searches places, huts and marked trails and checks every stage on the trail network, and SHALL fall back to rule-based planning when the agent is unavailable.

#### Scenario: Hut tour with overnights
- **WHEN** a hiker asks for a multi-day hut tour and the AI is available
- **THEN** each variant lists every day with start, destination, measured distance, ascent, descent, walking time and the overnight with its type, and the plan names warnings and assumptions.

#### Scenario: No AI available
- **WHEN** the AI is not configured or fails
- **THEN** the hiker still gets a measured plan with the requested number of days and a note that it was planned without AI.

### Requirement: Measured, not claimed
The system SHALL compute every number shown for a day from the routed geometry and SHALL flag a day that cannot be routed instead of estimating it.

#### Scenario: A day fails to route
- **WHEN** the trail network has no route for one day of a variant
- **THEN** that day is marked as not measurable and the variant cannot be opened as a tour.

### Requirement: Multi-day tour
The system SHALL turn a selected itinerary into a contract tour with one stage per day, each starting at 08:00 route-local time on consecutive dates, and SHALL keep the group size and number of days with the planned tour outside the contract document.

#### Scenario: Open a three-day plan on the map
- **WHEN** a hiker chooses „Auf der Karte prüfen“ on a three-day variant
- **THEN** the map shows a tour with three stages named „Tag 1“ to „Tag 3“, the stage switcher moves between the days, and the tour can be saved for offline use.

#### Scenario: Start check over several days
- **WHEN** the start check assesses a multi-day tour
- **THEN** daylight is judged for each hiking day and the next day keeps its own planned start after a night.
