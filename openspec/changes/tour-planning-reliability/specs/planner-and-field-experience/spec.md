## ADDED Requirements

### Requirement: Planner-led navigation and compact route conditions
The app SHALL start at Planen for fresh visits, keep explicit route and offline links valid, and fetch regional evidence behind the selected route. It SHALL present route conditions and optional departure editing in a compact, accessible surface.

#### Scenario: Start at Planen on a narrow screen
- **WHEN** a user opens the root URL on a narrow screen at any supported value of the day, group or child controls
- **THEN** Planen appears and labels including Auto and the increment buttons fit within their controls
- **AND** standalone Regionen navigation is absent

#### Scenario: Open a route or an old regional link
- **WHEN** a user opens a shared map or downloaded-tour link
- **THEN** the app honors the target and the route inspector shows a concise coverage summary with details available on demand
- **WHEN** the user opens an old Regionen link
- **THEN** the app opens Planen

### Requirement: Offline map with questions and location
Unterwegs SHALL make the downloaded map its primary surface, show available device location with update age and accuracy, and keep questions and emergency actions accessible without a network.

#### Scenario: Follow a route and ask a question in airplane mode
- **WHEN** a user selects a downloaded route in Unterwegs with the network unavailable
- **THEN** the map shows the route and the device position when a fix is available
- **AND** the question control can answer from local evidence, with sources and age or a missing-information explanation

#### Scenario: Location denied or emergency question
- **WHEN** the device denies location or has no fix
- **THEN** the map and questions stay usable and the missing position is explicit
- **WHEN** a question triggers an emergency rule
- **THEN** the emergency action takes priority independently of the model

### Requirement: Unified saved tours and explicit departure
The app SHALL identify additional planning inputs as optional, keep the route title and controls separate, and display saved account tours and their device download state in one list. Users SHALL be able to start a specific tour from the list, map inspector, or the field screen's selector.

#### Scenario: Start an indicated tour
- **WHEN** a user starts a saved tour from the library or map
- **THEN** Unterwegs opens that tour and retains the selection through a reload
- **AND** a downloaded snapshot remains available through loss of connection

#### Scenario: Reconnect
- **WHEN** the saved-tour library loses and regains its API connection
- **THEN** it retains its cached index and local download indicators while disconnected
- **AND** it refreshes the signed-in account index after reconnection without duplicating entries

#### Scenario: Save, download and start
- **WHEN** a user inspects a planned route
- **THEN** Speichern adds it to Meine Touren
- **AND** the separate Offline-Download toggle installs or removes a device copy while preserving the account bookmark
- **AND** an installed map is identifiable by its badge and can be refreshed
- **AND** Tour starten opens Unterwegs, which loads live route evidence for account tours without a downloaded map
- **AND** appearance settings sit beside the profile and section navigation sits in the navigation bar

#### Scenario: Operate the map on a narrow viewport
- **WHEN** a hiker opens a planned route on a narrow screen
- **THEN** the header shows the title and route-local departure with a control that reveals or hides tour actions
- **AND** map layers, terrain, location and a route recenter control occupy an accessible row below the header
- **AND** the bottom panel can change height by tapping or dragging its grip or using the keyboard

#### Scenario: Inspect a route on desktop
- **WHEN** a hiker opens a route in the desktop layout
- **THEN** the route header and stage inspector align on the left and the header can use more width than the inspector
- **AND** truncated route and stage titles expose their full text on hover
- **AND** map tools share a row along the right edge, with space for the route and elevation profile beside the inspector
