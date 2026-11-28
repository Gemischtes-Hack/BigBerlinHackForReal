## ADDED Requirements

### Requirement: Two online map choices with a downloadable standard map
The system SHALL offer Einfach and Satellit online. It SHALL download licensed Einfach map assets for a bounded route corridor while excluding satellite imagery from route packs.

#### Scenario: Satellite tile coverage and fallback
- **WHEN** a user chooses Satellit online
- **THEN** the online source displays imagery in its supported coverage, or reverts to Einfach with a reason if imagery is unavailable

#### Scenario: Reopen a downloaded route
- **WHEN** a user downloads a planned route, closes the app and reopens it in airplane mode on an actual phone
- **THEN** the local copy opens with its base map, route, profile and included evidence without requesting satellite imagery or the server

#### Scenario: Failed map refresh and legacy pack
- **WHEN** a map download is incomplete, fails validation or exceeds usable storage
- **THEN** the system does not claim the requested map is available and keeps any last complete version
- **AND** existing route-only packs remain readable and show that their base map is missing
