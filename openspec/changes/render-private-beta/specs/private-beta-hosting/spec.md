## ADDED Requirements

### Requirement: Private admission to the hosted beta
The beta deployment SHALL require a shared beta password before online access to the web app, account routes, or application APIs. The beta gate SHALL preserve independent Wander accounts and their existing verification flow. The host health endpoint and beta admission form SHALL be available before beta admission.

#### Scenario: Uninvited online visitor
- **WHEN** a fresh browser opens the app, an account registration URL, or a direct application API URL
- **THEN** the beta gate prevents access to the requested resource
- **AND** an incorrect password cannot establish admission or initiate an SMS verification

#### Scenario: Invited tester and password rotation
- **WHEN** a visitor submits the correct beta password over HTTPS
- **THEN** the visitor can proceed to the existing Wander login or registration with a secure, expiring admission cookie
- **AND** rotating the password invalidates existing admission cookies

#### Scenario: Beta protection is required but misconfigured
- **WHEN** the hosted app is started with beta protection enabled and a missing or invalid beta password hash
- **THEN** it refuses to start before accepting requests

### Requirement: Hosted test accounts behind admission
The system SHALL require beta protection and hosted PostgreSQL before starting in hosted test mode.

#### Scenario: Use test accounts without SMS
- **WHEN** an admitted tester signs in with the seeded account credentials
- **THEN** the individual session starts without a code challenge
- **AND** admitted testers can create separate accounts using the simulated verification code

### Requirement: Persistent data and offline beta use
The 15-day beta SHALL use Render Postgres for account data and shall keep route downloads on the device for offline use.

#### Scenario: Restore the same account after a restart
- **WHEN** a tester saves a tour and its supply plans, the web process restarts, and the tester signs in in another browser
- **THEN** the same account can read the stored data from Render Postgres
- **AND** another account cannot read those private results

#### Scenario: Open a downloaded tour on an offline phone
- **WHEN** an admitted and signed-in tester downloads a tour, closes the app, and reopens it in airplane mode
- **THEN** the installed route, map and stored evidence can open on the phone

### Requirement: Release the beta from prod

The Render service SHALL track `prod` with Render Auto-Deploy disabled. The GitHub Actions workflow SHALL submit the commit SHA of every update to `prod` using a service-specific deploy hook stored as a secret.

#### Scenario: Merge a release
- **WHEN** a change is merged into `prod`
- **THEN** GitHub Actions requests a Render deployment for the resulting commit
- **AND** changes to `main` alone do not schedule a Render deployment
