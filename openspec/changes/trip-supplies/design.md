# Design

## Decisions

- **Input:** `TripSummary` (`@wander/supplies`) is `{ title, region, startDate, groupSize, days[{ day, date, fromName, toName, km, ascentM, descentM, hours, maxElevationM, overnight: hut|tent|hotel|none }], conditions?{ minTempC, maxTempC, wet, snow, glacier, viaFerrata } }`. `parseTrip` rejects implausible values instead of clamping them. Optional fields may be added; existing ones keep their meaning and units (km, m, h, °C, local dates).
- **Accounts:** `registerAuth` decorates each request with `request.account: { id, email } | null`. Supply routes answer 401 without it. Profile and gear live in `apps/api/data/profiles.json` (`PROFILE_STORE_PATH`), one document per account id, rewritten atomically with mode 0600.
- **Routes:** `GET/PUT /profile` (`{ profile }`), `GET/PUT /gear` (`{ gear: MyGearItem[] }`, whole list), `POST /supplies/gear` and `POST /supplies/meals` (`{ trip }`). The supply routes stream NDJSON like planning: `progress` lines, then one `result` or `error`. Closing the connection aborts provider calls.
- **Gear:** `baseGearNeeds` derives a fixed list from nights (hut, tent), height, long or steep days and conditions. One Gemini call adds at most five trip-specific items and matches owned items; `matchOwned` matches by category and keywords first, and Gemini may only add matches to real owned ids. At most eight missing items (required first) are researched in parallel: one Tavily search (advanced, Germany) and one Gemini call per item turning results into tiers.
- **No invented products or prices:** `validatePicks` keeps a pick only if its `sourceUrl` is one of the retrieved results and the brand and most model words appear in that result. A price survives only if `priceAppears` finds it in the same result; otherwise the UI shows „Preis nicht gefunden“. Meal shopping items keep an example product only with a retrieved source; a price counts as `quelle` only when it appears there, else it is shown as „ca.“ estimate.
- **Energy:** Mifflin-St Jeor × 1.3 at rest plus (body + pack kg) × (0.75·km + 9.4·ascent/1000 + 3.1·descent/1000); pack 12 kg with any tent night, else 7 kg; age 35 and the sex mean when missing (stated as assumptions). Weight and height are required (400 with a German explanation).
- **Meals:** one Gemini call with a response schema; hut and hotel meals are items with origin `unterkunft` so the day sums stay comparable; the server recomputes kcal per day (`balance`) and never trusts model totals. 30–60 g carbohydrate per walking hour for days over two hours.
- **Cost:** Gemini runs with `thinkingLevel: low` (retried without it if the model rejects the field). Search results and researched tiers are cached in memory for an hour. Each result carries `cost` (calls, tokens, searches, duration).
- **Web:** `#profil` renders the profile page in the shell (account menu link „Profil & Gear“, avatar ringed while open). `TripSupplies` runs only on request, refreshes the profile after `wander:profile-saved` and asks for body data before planning meals.

## Measured (2026-11-28, gemini-3.8-flash, Watzmannhaus sample, 2 days, 2 people)

- Gear: 9 Gemini calls, ~20k input / ~2.8k output tokens, 8 Tavily advanced searches, 16 s; 8 items researched, 22 picks, 9 with a price found in the source. Second run within an hour: no searches.
- Meals: 1 Gemini call, ~4k input / ~2.8k output tokens, 3 Tavily searches, 25 s; both days within ±10 % of the need.

## Limits

Test and review pages often name products without prices, so many tiers show „Preis nicht gefunden“. Shop availability and opening hours on the way are not checked. Energy needs differ by about 15 % between people.
