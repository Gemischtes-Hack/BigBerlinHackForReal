## ADDED Requirements

### Requirement: Shared routes
The system SHALL let a signed-in author share a route snapshot as private, team or public, list only the shared routes a reader may see, and let only the author withdraw it. Likes and comments are deferred.

#### Scenario: Shared routes acceptance
- **WHEN** an author shares and later withdraws a route
- **THEN** others can read it while published and discovery removes the withdrawn snapshot.

#### Scenario: Visibility
- **WHEN** an author shares one private, one team and one public route
- **THEN** the author sees all three, a team member sees the team and public routes, and an outsider or anonymous reader sees only the public route.

### Requirement: Route reports
The system SHALL let readers report a visible route and SHALL hide it from everyone but the author after three distinct reports.

#### Scenario: Reported route
- **WHEN** three different readers report a public route
- **THEN** it leaves discovery for others while the author still sees it marked hidden.
