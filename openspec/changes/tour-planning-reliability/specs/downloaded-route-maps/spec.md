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

#### Scenario: Inspect terrain on the configured satellite basemap
- **WHEN** the user selects **Satellit** with the MapTiler browser key configured
- **THEN** MapLibre displays the imagery with the selected route, hazard overlays and provider attribution
- **AND** **3D** and **Steigung** use the same elevation and slope sources as **Einfach**
- **AND** no satellite tiles enter the offline package

#### Scenario: Open a downloaded map and inspect a POI
- **WHEN** the account tour has a complete download and its map link opens without a network
- **THEN** Karte shows the installed tiles and keeps the stored route, forecast samples and POIs available
- **AND** an accessible button at each saved POI opens its stored details from the map
- **AND** the installed tile assets can draw while the app is open before service worker activation

#### Scenario: Inspect and locate on a map
- **WHEN** a user opens Offline-Karte ansehen from Meine Touren
- **THEN** the map is shown above the expandable evidence gaps, with POIs styled like the live map and adapted to the zoom level
- **AND** normal page scrolling can continue over the embedded map
- **WHEN** a user selects the location control on a live or downloaded map and grants permission
- **THEN** the map displays the device position and can center it without sending it to the route service

#### Scenario: Follow a map download or refresh
- **WHEN** a hiker starts a map download or refresh
- **THEN** the app shows the running action in a notification outside the tour card
- **AND** the notification reports success or failure even if the hiker switches app sections before the action finishes
