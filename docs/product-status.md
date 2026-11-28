# Product status

Use this page to see what is available in this checkout and how to try it. [README](../README.md) has startup commands. [Delivery plan](roadmap.md) tracks remaining work. [OpenSpec](../openspec/) contains requirements, scenarios and tasks.

| Capability | Current behavior | How to try or verify |
|---|---|---|
| Accounts, profile and gear | Hosted and loopback modes use the same PostgreSQL schema. Loopback starts with an embedded database by default. | [Start and sign in](../README.md#web-app) → **Profil & Gear** |
| Planning | **Planen** opens by default. The prompt is the only required input. Typed and spoken requests produce up to three distinct measured options of the requested duration. The planner explains when fewer are available. | `/#plan` → **Auf der Karte prüfen** |
| **Meine Touren** | Use **Speichern** to add a tour. **Offline-Download** separately toggles the device copy. Each tour appears once. Installed maps show **Heruntergeladen**, the **Offline-Karte ansehen** link and a refresh icon. The live map shows its download badge with the tour title. | `/#/` |
| Gear and meals for tours | PostgreSQL stores gear and meals independently per account tour. Open either plan from the map or **Meine Touren**. Add comments to revise a plan. The previous result stays available until the replacement succeeds. Downloads can include a snapshot. | **Ausrüstung & Essen** |
| Route evidence and weather | Route-day queries prioritize the global Open-Meteo ensemble. Daily provider limits and missing coverage are shown explicitly. Independent MET Norway and eligible ensemble samples retain their source and time in the tour. Winter screening marks steep passages and combines snow and wind where available. Historical ERA5 adds far-out seasonal context. | Open a planned map or `/?forecast=1` for the example |
| Online basemap | MapLibre displays **Einfach** with OpenTopoMap and **Satellit** with MapTiler imagery. Both use the same **3D** terrain, **Steigung**, route and hazard overlays. Live MapTiler imagery and the shared controls passed a local Chrome check. | **Kartenebene** on compact maps. **Darstellung** beside the profile controls the theme. |
| Downloads | Downloaded map tiles open from **Karte** and **Unterwegs** with the app’s MapLibre palette, local labels and appearance settings. Offline POIs use the live map’s symbols and adapt to zoom. The offline map opens before the collapsed coverage details. **Aktuellen Standort anzeigen** uses the device location on each map, and stored weather samples are available to the offline companion. The download includes available route, condition and supply snapshots. | [Download setup](../README.md#save-and-reopen-a-tour-offline) |
| Field companion | **Unterwegs** offers a saved-tour picker or opens the route that was started. It uses the device snapshot for downloaded tours and loads live route evidence for account tours without a downloaded map. It shows the map, available position, questions, evidence and emergency actions. | `/#/unterwegs` and [offline acceptance](offline-acceptance.md) |
| Community and native | Community listing is on the API. The native Swift pack check runs on macOS. The SwiftUI target and phone use remain unverified in the spike notes. | `/community`, [native spike](../apps/ios/README.md) |

## Delivery gates

[tour-planning-reliability](../openspec/changes/tour-planning-reliability/proposal.md) is approved and in implementation. PostgreSQL account isolation and persistence were exercised with synthetic data and independent connections. The hosted MapTiler key and two-browser verification, along with an actual iPhone run, remain delivery gates. Update the table in the same PR that lands a user-visible change or changes its verification status.
