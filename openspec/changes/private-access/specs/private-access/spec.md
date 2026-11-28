## ADDED Requirements

### Requirement: Protected routes
The system SHALL require authentication for hosted pages and private API data.

#### Scenario: Protected routes acceptance
- **WHEN** a visitor requests a protected URL or calls its API directly
- **THEN** both entry points require a valid session.

### Requirement: Failure handling
The system SHALL preserve protection during verification outages.

#### Scenario: Failure handling acceptance
- **WHEN** an expired or replayed code is supplied
- **THEN** access is denied and a retry route is offered.
