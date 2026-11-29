## ADDED Requirements

### Requirement: Google Weather comparison
The system SHALL evaluate the Google Maps Platform Weather API hourly forecast as a separate deterministic model when a server key is configured. It SHALL be excluded from every ensemble share.

#### Scenario: Google Weather row
- **WHEN** a start check runs with `GOOGLE_WEATHER_API_KEY` set and Google covers the tour
- **THEN** the models list shows Google Weather as one run that is not counted, with its source and retrieval time, and any finding it raises cites `ev-google-weather`.

#### Scenario: Google Weather missing
- **WHEN** no key is set, or Google answers with an error, a rate limit or an exhausted daily budget
- **THEN** no request is made without a key, and otherwise Google is listed as unavailable with a reason while the ensemble results are unchanged.

### Requirement: Google Weather storage limit
The system SHALL stop showing stored Google Weather values one hour after retrieval.

#### Scenario: Saved tour after one hour
- **WHEN** a saved tour with a Google Weather sample is opened more than one hour after retrieval
- **THEN** the sample shows its source and retrieval time without values and asks for an online refresh.
