# Product status

Use this page to see what is available in this checkout and how to try it. [README](../README.md) has startup commands. [Delivery plan](roadmap.md) tracks remaining work. [OpenSpec](../openspec/) contains requirements, scenarios and tasks.

| Capability | Current behavior | How to try or verify |
|---|---|---|
| Accounts, profile and gear | Hosted mode uses PostgreSQL. Local test mode can use a separate database or ignored JSON files. A migration command imports existing user/profile files and preserves identity. | [Start and sign in](../README.md#web-app) → **Profil & Gear** |
| Planning | **Planen** opens by default. Typed and spoken requests produce up to three distinct measured options of the requested duration. The planner explains when fewer are available. | `/#plan` → **Auf der Karte prüfen** |
| **Meine Touren** | Lists generated and saved routes from the account. Downloads are available per device and have their own remove action. Existing browser routes can be imported explicitly. | `/#/` |
| Gear and meals for tours | Regeneration replaces the last result on success. Existing plans reopen from the account and can be included in the download. | **Ausrüstung & Essen** |
| Route evidence and weather | Route conditions include dated forecasts, terrain, POIs and regional avalanche context where available. Model requests have a shared cache and cooldown. Far-out dates can show historical ERA5 estimates. | Open a planned map or `/?forecast=1` for the example |
| Online basemap | **Einfach** and **Satellit**. The default imagery uses SWISSIMAGE. Another licensed online source can be configured. | **Darstellung** |
| Downloads | Prepared packs include a synthetic map. New planned-route downloads include regional tiles when a licensed PNG source is configured. Legacy route-only packs remain readable. | [Download setup](../README.md#save-and-reopen-a-tour-offline) |
| Field companion | Opens a downloaded route in **Unterwegs** with a map, available position, questions, evidence and emergency actions. | `/#/unterwegs` and [offline acceptance](offline-acceptance.md) |
| Community and native | Community listing is on the API. The native Swift pack check runs on macOS. The SwiftUI target and phone use remain unverified in the spike notes. | `/community`, [native spike](../apps/ios/README.md) |

## Delivery gates

[tour-planning-reliability](../openspec/changes/tour-planning-reliability/proposal.md) is approved and in implementation. PostgreSQL account isolation and persistence were exercised with synthetic data and independent connections. Hosted migration, a production tile source, and an actual iPhone run remain delivery gates. Update the table in the same PR that lands a user-visible change or changes its verification status.
