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

### Requirement: Operational map sources
The default configuration SHALL provide an offline-permitted standard map for a route download. Online satellite imagery SHALL use a configured licensed provider with global coverage. The standard-map download SHALL include every tile needed for its advertised coverage and zoom range, with attribution.

#### Scenario: New installation downloads an ordinary route
- **WHEN** a signed-in user downloads a planned route with the default configuration
- **THEN** the app obtains a real standard basemap without requiring provider setup
- **AND** a failed refresh preserves the previous complete pack

#### Scenario: High-resolution satellite view is configured
- **WHEN** the user selects Satellit and a Google Maps browser key is configured
- **THEN** the online view renders the official satellite map at the available local imagery resolution and overlays the selected route and hazards
- **AND** the provider attribution is visible and the imagery never enters the offline package

#### Scenario: Inspect terrain on the Google satellite map
- **WHEN** the user selects **3D** on the Google satellite map
- **THEN** the selected route and hazard spans are drawn on the provider’s 3D terrain
- **AND** **Steigung** remains available in both satellite modes and identifies its elevation source and 3D resolution limits
- **AND** if 3D loading fails, the satellite map returns to 2D and explains the change
