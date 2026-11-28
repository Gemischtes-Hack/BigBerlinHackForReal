## ADDED Requirements

### Requirement: Profile and own gear
The system SHALL keep a hiker's profile answers and owned gear per account and offer them only to that account.

#### Scenario: Saved per account
- **WHEN** a signed-in hiker saves the profile or adds an item under „Mein Gear“
- **THEN** the answers and items reappear after reload, and requests without a session are refused.

### Requirement: Gear for a trip
The system SHALL list the equipment a trip needs, mark what the hiker already owns, and suggest current products for missing items in three price tiers.

#### Scenario: Cited tiers
- **WHEN** a hiker chooses „Ausrüstung prüfen“ for a trip
- **THEN** each suggested product links to the search result that names it, and a price is shown only if it appears in that result, otherwise „Preis nicht gefunden“.

#### Scenario: Search unavailable
- **WHEN** Gemini or Tavily does not answer
- **THEN** the fixed equipment rules still apply, owned items are still marked, and the hiker is told that products could not be researched.

### Requirement: Meals for a trip
The system SHALL estimate the energy need per day and person from the profile and the stages and plan meals and a group shopping list against it.

#### Scenario: Need vs plan
- **WHEN** a hiker with weight and height in the profile chooses „Verpflegung planen“
- **THEN** each day shows the need, the planned kcal summed by the system from the listed items, and the deviation, and hut or hotel meals are not on the shopping list.

#### Scenario: Missing body data
- **WHEN** weight or height is missing
- **THEN** no meal plan is requested and the hiker is pointed to the profile with a German explanation.
