## ADDED Requirements

### Requirement: Durable account data and route library
The system SHALL persist profiles, gear, successful generated alternatives and saved routes by authenticated account in durable server storage. The route library SHALL show generated and saved account routes, with a distinct indication of downloads on this device.

#### Scenario: Sign in on another device
- **WHEN** a user changes their profile and gear, generates alternatives, saves one and downloads it on device A, then signs in on device B
- **THEN** device B can read the updated profile, gear and all measured alternatives with their saved status
- **AND** device B only shows offline availability for packs installed on device B

#### Scenario: Retry and account isolation
- **WHEN** a completed-plan write is retried or another account requests the saved route by ID
- **THEN** the retry does not duplicate routes and the other account gains no access to routes or results

#### Scenario: Upgrade existing storage
- **WHEN** existing account and profile JSON data is migrated
- **THEN** each login resolves to the original account ID and profile and gear remain readable
- **AND** browser routes with absent owner identity require an explicit import by the user

### Requirement: Route gear and meal results
The system SHALL persist the last successful gear and meal results independently for each account route. These results SHALL remain until replaced by a successful regeneration or deleted with their route.

#### Scenario: Return after leaving a view or switching devices
- **WHEN** a user generates gear and meal results and opens the same route after changing tabs, reloading or signing in elsewhere
- **THEN** the stored results and generation timestamps appear without another provider call

#### Scenario: Refresh fails or a route is deleted
- **WHEN** a user requests a replacement and generation fails
- **THEN** the previous result remains visible
- **WHEN** the user deletes the account route
- **THEN** its saved gear and meal results are removed from the account and removal of a device download is offered as a distinct action
