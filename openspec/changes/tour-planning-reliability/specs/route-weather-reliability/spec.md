## ADDED Requirements

### Requirement: Dated forecasts with explicit coverage
The system SHALL assess planned routes using applicable dated evidence with each model's identity, coverage and validity. It SHALL bound redundant provider requests and summarize evidence gaps without implying safety.

#### Scenario: Forecast quota or incomplete coverage
- **WHEN** a provider returns HTTP 429 or no available ensemble covers the planned stages
- **THEN** equivalent requests share cached or in-flight work, the provider cooldown is respected, and the UI explains which weather evidence is missing or stale
- **AND** it withholds a departure recommendation that requires complete coverage

#### Scenario: Terrain provider outage or unsupported bulletin
- **WHEN** route enrichment times out or a bulletin source does not cover the route
- **THEN** the geometry and stage profiles stay usable, the affected checks are marked unavailable or unsupported, and the route inspector retains source details

### Requirement: Historical seasonal estimates
The system SHALL offer historical seasonal conditions for future dates outside the applicable forecast horizon. It SHALL label them as historical estimates and expose the dataset, sampling period, units, sample count, and coverage limits.

#### Scenario: Plan six months ahead
- **WHEN** a user opens a tour planned six months ahead and historical coverage exists
- **THEN** the route shows seasonal temperature and precipitation context with relevant uncertainty
- **AND** it does not predict a dated storm or issue a start recommendation from historical evidence

#### Scenario: The planned date enters the forecast window
- **WHEN** the same route enters a usable dated forecast's coverage
- **THEN** it can show the dated forecast and its provenance without replacing the saved route or treating seasonal statistics as ensemble votes

### Requirement: Independent weather fallback and winter screening
A primary provider outage SHALL trigger an independent weather source within its coverage. Deterministic readings SHALL remain distinct from ensemble evidence. Winter screening SHALL flag steep passages and combine them with available snowfall and wind evidence, while identifying gaps in slope, snow cover, local conditions and avalanche runout assessment.

#### Scenario: Winter route with unavailable primary weather
- **WHEN** the primary ensemble API rate-limits an explicit winter tour with steep terrain
- **THEN** available fallback weather and terrain findings remain visible with distinct sources
- **AND** steep stretches retain a caution when dated weather is missing
- **AND** no local avalanche danger level or route clearance is inferred from the screening

#### Scenario: Public ensemble allowance is exhausted
- **WHEN** the public provider returns a daily rate limit
- **THEN** the route shows the quota problem without issuing an ensemble recommendation
- **AND** dated samples from available sources keep their original time and source and remain usable from the saved tour
