## ADDED Requirements

### Requirement: Partner status
The system SHALL report the live state of every partner technology through a public endpoint without exposing credentials.

#### Scenario: Status in Diagnose
- **WHEN** a visitor opens Diagnose with a connection
- **THEN** every partner is listed with its role, a state of live, test mode, not configured or error, a plain detail and the check time, and repeated requests within 60 s reuse the last check.

#### Scenario: No secrets
- **WHEN** the status is requested with all keys configured
- **THEN** the answer contains no key, secret, phone number or database URL.

### Requirement: Partner page
The system SHALL offer a public page at `/partners` that states where and how each partner technology is used, without sign-in and without growing the app's start bundle.

#### Scenario: Jury opens the partner page
- **WHEN** a signed-out visitor opens `/partners`
- **THEN** each partner has a card with what it does for the hiker, the screens where it appears, the live state from the partner status and links to its code, and the footer links `/app`, `/try` and `/benchmark`.

#### Scenario: Status not reachable
- **WHEN** the partner status does not answer
- **THEN** every card says the status is unavailable and still shows where the partner is used.

### Requirement: Late-return alert
The system SHALL text a contact once when a hiker has not checked in by a chosen time, and SHALL send nothing in test mode.

#### Scenario: Alert fires
- **WHEN** a scheduled alert is due and the hiker has not tapped "I'm back"
- **THEN** one message is sent through Vonage in live mode, or logged as a dry run in test mode, and the UI shows the outcome.

#### Scenario: I'm back
- **WHEN** the hiker taps "I'm back"
- **THEN** a waiting alert is cancelled without a message, or after a fired alert one all-clear is sent, and the number is deleted.

### Requirement: Online assist
The system SHALL offer a Gemini answer only online and only for questions the companion could not place, and SHALL never route emergencies online.

#### Scenario: Out-of-scope question online
- **WHEN** the companion answers "outside" or "not understood" while online
- **THEN** an "Ask online (Gemini)" action is offered and its answer is labelled "Online answer · Gemini" and never calls anything safe.

#### Scenario: Emergency or offline
- **WHEN** the question is an emergency, or the device is offline
- **THEN** no online request is made: the emergency view with 112 opens, or the action is hidden.
