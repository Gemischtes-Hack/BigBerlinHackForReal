## ADDED Requirements

### Requirement: Durable account data and route library
The system SHALL persist profiles, gear, successful generated alternatives and saved routes by authenticated account in durable server storage. The route library SHALL show explicitly saved account tours in one list with a device-local download indicator. Generated alternatives SHALL remain linked to the planning request.

#### Scenario: Sign in on another device
- **WHEN** a user changes their profile and gear, generates alternatives, saves one and downloads it on device A, then signs in on device B
- **THEN** device B can read the updated profile, gear and saved tour
- **AND** device B only shows offline availability for packs installed on device B

#### Scenario: Change the start time or stage on one device
- **WHEN** a user moves the start time of a saved tour on the map or picks a stage in Unterwegs on device A
- **THEN** the account stores the start shift and stage with the tour and device B shows the moved start and the chosen stage after a reload or when the page becomes visible again
- **AND** device A shows an error and returns to the stored start time when the account cannot be reached
- **AND** a downloaded copy older than the change says which saved version it is and is downloaded again once the device is online

#### Scenario: Retry and account isolation
- **WHEN** a completed-plan write is retried or another account requests the saved route by ID
- **THEN** the retry does not duplicate routes and the other account gains no access to routes or results

#### Scenario: Use the same database model in loopback development
- **WHEN** a local test account saves tours or updates profile or gear
- **THEN** a PostgreSQL database using the shared schema stores those records, and the app reads them after restart

### Requirement: Route gear and meal results
The system SHALL persist the last successful gear and meal results independently for each account route. These results SHALL remain until replaced by a successful regeneration or deleted with their route.

#### Scenario: Return after leaving a view or switching devices
- **WHEN** a user generates gear and meal results and opens the same route after changing tabs, reloading or signing in elsewhere
- **THEN** the stored results and generation timestamps appear without another provider call

#### Scenario: Review and revise gear and meals in the library
- **WHEN** a user opens Ausrüstung & Essen for a saved tour in Meine Touren
- **THEN** the last stored plans can be reviewed without starting or opening the route on the map
- **AND** the user can include comments when requesting a revised plan online

#### Scenario: Refresh fails or a route is deleted
- **WHEN** a user requests a replacement and generation fails
- **THEN** the previous result remains visible
- **WHEN** the user deletes the account route
- **THEN** its saved gear and meal results are removed from the account and its pack is removed from the device that initiated deletion
- **AND** the user can separately remove the download while keeping the saved account route
