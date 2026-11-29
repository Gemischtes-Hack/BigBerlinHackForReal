## ADDED Requirements

### Requirement: Requested duration and distinct alternatives
The planner SHALL use the user's explicit day count for every returned itinerary. It SHALL attempt to provide three distinct measured alternatives within a bounded request budget and explain any shortfall.

#### Scenario: Two days requested and the agent proposes four
- **WHEN** the user requests a two-day tour and the agent produces a four-day itinerary
- **THEN** the planner rejects it, attempts a repair or a measured fallback, and displays only two-day itineraries

#### Scenario: Compare routes where routing permits three
- **WHEN** three distinct two-day routes are available through the routing strategy
- **THEN** the planner displays three options with measured distances, ascent and per-day stages

#### Scenario: Fewer than three viable routes
- **WHEN** the search exhausts its budget without three distinct measured routes
- **THEN** the planner returns the available options with a clear explanation or shows a failure if none can be measured
