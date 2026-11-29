## ADDED Requirements

### Requirement: Shared plan link
The system SHALL create, for a saved account tour, an expiring read-only link and QR code that show the route, stages, planned start, latest expected arrival, check-in deadline, coordinates and emergency numbers, and no account data.

#### Scenario: Read-only plan without an account
- **WHEN** a contact opens the shared link without signing in
- **THEN** the page shows the tour title, the stages, „Ohne Meldung bis“ with the deadline and the emergency numbers, and no e-mail, phone or profile data

#### Scenario: Expired or revoked
- **WHEN** the link has expired or the hiker ended sharing
- **THEN** the page says the plan is no longer available

### Requirement: Emergency contact message
The system SHALL send the plan summary by SMS through Vonage only to an emergency contact saved with consent in the hiker's profile, and SHALL run in test mode unless live sending is configured.

#### Scenario: Test mode
- **WHEN** a hiker shares with SMS while `SHARE_SMS_MODE` is unset
- **THEN** the exact text is shown and logged as not sent and Vonage is not called

### Requirement: Arrival check-in
The system SHALL let the hiker mark arrival, show it on the shared page and send a short follow-up message when a start message was sent.

#### Scenario: Bin angekommen
- **WHEN** the hiker taps „Bin angekommen“
- **THEN** the shared page shows the arrival time and the contact gets „… ist angekommen …“
