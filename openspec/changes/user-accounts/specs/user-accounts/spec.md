## ADDED Requirements

### Requirement: Sign-up
The system SHALL let anyone create an account with e-mail, password and a phone number confirmed by code.

#### Scenario: Account created after confirmation
- **WHEN** a visitor submits a free e-mail, a password of at least 10 characters and a phone number, and confirms the code sent to that phone
- **THEN** the account exists and the visitor is signed in.

#### Scenario: Taken e-mail
- **WHEN** a visitor signs up with an e-mail that already has an account
- **THEN** no code is sent and the visitor is pointed to sign-in.

### Requirement: Account sign-in
The system SHALL sign in an account with e-mail, password and a code sent to the account's phone.

#### Scenario: Wrong credentials
- **WHEN** an unknown e-mail or a wrong password is submitted
- **THEN** both get the same refusal and no code is sent.

#### Scenario: Session belongs to the account
- **WHEN** the code is confirmed
- **THEN** the session identifies the account and expires after 30 minutes.

### Requirement: Local test environment
The system SHALL offer a local test mode that needs no provider credentials.

#### Scenario: Test mode sign-in
- **WHEN** a developer runs `npm run dev` and signs in as `test@wander.local` / `wander-test`
- **THEN** the code `000000` opens the app and no SMS is sent.

#### Scenario: Test mode stays local
- **WHEN** test mode is started on a non-loopback host
- **THEN** the server refuses to start.

### Requirement: Offline after sign-in
The system SHALL keep saved tours available when the server cannot be reached.

#### Scenario: No network
- **WHEN** the app starts without network or server
- **THEN** it does not redirect to sign-in and saved tours open.
