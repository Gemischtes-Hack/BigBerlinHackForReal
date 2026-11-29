# Wander App

**Big Berlin Hack 2026 · Team Gemischtes Hack · Going Offline by Distil Labs**

A hiker describes a trip, compares routes measured on a trail network, inspects the conditions expected along each stage and saves a tour for use without reception. The interface is in English and opens in **Plan**. The demonstration centres on a phone answering questions about a saved tour offline, in the browser.

This monorepo contains the web app, Fastify API, native iOS spike, and shared packages. The [November proof of concept](https://github.com/Gemischtes-Hack/wander-tourenplaner) is a separate project.

## Try it live

| Web app (sign in / create account, Vonage 2FA) | Try it now (no login, Kesch-Trek demo) | Benchmark: base vs trained model |
|:---:|:---:|:---:|
| <img src="docs/submission/qr/webapp.png" width="160" alt="QR code for the web app"> | <img src="docs/submission/qr/try.png" width="160" alt="QR code for the demo without login"> | <img src="docs/submission/qr/benchmark.png" width="160" alt="QR code for the benchmark page"> |
| [wander-yvaanbewva-ey.a.run.app/app](https://wander-yvaanbewva-ey.a.run.app/app) | [wander-yvaanbewva-ey.a.run.app/try](https://wander-yvaanbewva-ey.a.run.app/try) | [wander-yvaanbewva-ey.a.run.app/benchmark](https://wander-yvaanbewva-ey.a.run.app/benchmark) |

Where each partner technology is used: [/partners](https://wander-yvaanbewva-ey.a.run.app/partners) · Demo video: [Google Drive](https://drive.google.com/file/d/1LaWnvxnoTPj3gAv5AVqJZ0YXr68f91wk/view?usp=sharing)

## Start here

Use Node 24 (`nvm use` if you use nvm) and its bundled npm. Run the commands below from the repository root unless they say otherwise.

```sh
npm ci --ignore-scripts
```

## Web app

Start the web app and API together in local test mode. This mode runs on loopback and simulates Vonage verification.

```sh
npm run dev
```

Open [http://localhost:5173/](http://localhost:5173/), or use the URL Vite prints if that port is busy. Sign in with `test@wander.local` and password `wander-test`, then enter code `000000`. You can also select **Konto erstellen** and use the same code for a test account. Test accounts are stored in an embedded PostgreSQL database under the ignored directory `apps/api/data/wander-dev-pg` by default.

Wander starts in **Planen**. Enter a hiking request. All other planning fields are optional. Open a proposed route with **Auf der Karte prüfen**. In **Karte**, choose an **Etappe** and select a hazard on the map or in the panel to see it highlighted along the elevation profile. Use `/?example=shared` to open the bundled example directly.

| Path | What to try |
|---|---|
| `/#/` | Browse explicitly saved tours in **Meine Touren**. **Heruntergeladen** means the map and route snapshot are on this device. |
| `/#/unterwegs` | Select a saved tour or use **Tour starten** from **Karte** or **Meine Touren**. The field map shows your current position and answers questions from the tour data. Location stays on the device. |
| `/#profil` | Open **Profil & Gear** from the account menu. Enter the details used by the food planner and manage your gear. |

To try a multi-day tour, enter `2 Tage Hüttenwanderung ab Zermatt zu zweit`. Try **Ausrüstung & Essen** and open an itinerary with **Auf der Karte prüfen**. Use **Speichern** to add it to **Meine Touren**. Use the **Offline-Download** icon to store the map and conditions on this device. Use the arrow beside **Tour starten** to open **Unterwegs**. Switch theme using **Darstellung** beside your account in the header. To develop with just the example and bundled tours, stop the API and run `npm run dev -w @wander/web`.

### Save and reopen a tour offline

```sh
npm run build -w @wander/web
npm run preview -w @wander/web
```

1. Open [http://localhost:4173/#/](http://localhost:4173/#/) while online. In **Diagnose**, wait for **Offline-Hülle** to report **bereit, Neustart ohne Server möglich**. The service worker registers in the production build.
2. Under **Beispieltouren**, choose **Für unterwegs speichern**. Wait for **Heruntergeladen**, then open the tour to inspect its map, profile, and cached conditions.
3. Close the app, stop the preview, disable networking, and reopen the same URL in the same browser profile. Open the saved tour from the library.

For an iPhone, use an HTTPS origin and install Wander from Safari with **Zum Home-Bildschirm**. The phone setup and airplane-mode checklist are in the [offline acceptance record](docs/offline-acceptance.md).

For an account tour, build the web app and run it from the API on the same origin. On loopback, use `WANDER_DEV=1 HOST=127.0.0.1 npm run start -w @wander/api`. In **Karte** or **Meine Touren**, select **Offline-Download**. Selecting the icon again removes the device copy and keeps the account bookmark. **Download aktualisieren** replaces the device copy with a freshly loaded snapshot. Open the **Heruntergeladen** badge in **Karte** or select **Offline-Karte ansehen** in **Meine Touren** to inspect the saved map and tap points of interest. Use **Aktuellen Standort anzeigen** to find your current position on the map and **Tour starten** for the field view. Open **Ausrüstung & Essen** in **Meine Touren** to view both saved plans and add comments when revising a plan online. The download uses the app’s MapLibre styling and contains a route corridor of OpenFreeMap vector tiles, geometry and profile, and available condition, POI and supply snapshots. Stored weather samples retain their source and time. Most short routes download through zoom 14. Long routes use a smaller maximum zoom. The production app shell and packages open without a connection, and the account list refreshes when the connection returns.

**Einfach** uses OpenTopoMap online and OpenFreeMap in downloads. **Satellit** uses MapTiler Satellite online. To enable it, set a MapTiler browser key in `VITE_MAPTILER_KEY` in `apps/web/.env.local` and allow the origins that serve Wander. Restart Vite for development or rebuild for preview and Fastify. The MapTiler Free plan supports local evaluation. Both basemaps use MapLibre and share the **3D** and **Steigung** controls. If imagery is unavailable, the view falls back to **Einfach**. [MapTiler imagery](https://docs.maptiler.com/schema-raster/satellite/) · [MapTiler plans](https://www.maptiler.com/cloud/pricing/)

To use a different source for downloads, set `OFFLINE_MAP_TILE_URL` to a licensed 256 px PNG tile template with `{z}`, `{x}` and `{y}`, together with `OFFLINE_MAP_ATTRIBUTION`, `OFFLINE_MAP_LICENSE` and `OFFLINE_MAP_TERMS_URL`. [OpenFreeMap terms](https://openfreemap.org/tos/)

## API and signed-in web demo

The [private Render test guide](openspec/changes/render-private-beta/design.md) covers the tester password, the hosted test account and simulated verification.

For hosted sign-in, copy the API settings you need from the [environment example](.env.example) into the ignored file `apps/api/.env.local`. Put the example’s public browser settings in `apps/web/.env.local`. Set the following API values outside local test mode.

| Variable | Value |
|---|---|
| `SESSION_SECRET` | Generate a random value with `node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"`. |
| `VONAGE_API_KEY` | API key for the account used by Vonage Verify. |
| `VONAGE_API_SECRET` | API secret for that account. |
| `DATABASE_URL` | PostgreSQL connection URL for accounts, profile, gear and tours. Store it in the host secret store when deploying. |
| `SHARE_SMS_MODE` | Leave empty for test mode: **Tourplan teilen** only shows and logs the SMS text. `live` sends through the Vonage Messages API with the key above. Local test mode always stays in test mode. |
| `VONAGE_SMS_FROM` | Optional sender name for those SMS, default `Wander`. |
| `WANDER_PUBLIC_URL` | Optional origin for share links. By default the link uses the address the browser used. |

Local `npm run dev` uses embedded PostgreSQL and the same SQL schema as the hosted API. Set `WANDER_DEV_DATABASE_URL` to use a separate PostgreSQL server. Accounts, profile, gear, measured tours and per-tour supply results are stored in the database. The embedded database starts with a fresh test account if only legacy JSON files exist.

Optional server-side values are `GEMINI_API_KEY` for interpreting free-text requests and rephrasing tour briefings, `TAVILY_API_KEY` for finding source pages, and `GRADIUM_API_KEY` for speech transcription and reading briefings aloud. Without Gemini, briefings use the fixed template. Planning uses a rules-based parser without Gemini and still needs network access to geocoding and routing services. Keep credentials in the API environment.

Set `OPEN_METEO_API_KEY` for dedicated Open-Meteo ensemble and historical data on an applicable plan. The public API can pause forecasts when its daily allowance is exhausted. For a second independent ensemble source, request a Meteomatics trial with individual `ecmwf-ens` members. [Meteomatics ensemble access](https://www.meteomatics.com/en/api/request/optional-parameters/ensemble-member-selection/)

Planned routes can also show independent point forecasts from MET Norway. Set `MET_WEATHER_USER_AGENT` to an application ID with an operator contact for a hosted deployment. For trips outside the forecast window, Wander shows historical ERA5 seasonal values where available. Winter route screening combines steep terrain around the trail with available snow and wind forecasts. The map marks passages to investigate and shows gaps in evidence. Set `WANDER_OVERPASS_URL` to prioritize your Overpass instance.

Build the browser app, then start Fastify. The web app calls the API on the same origin so requests carry the sign-in cookie. Run `npm run start -w @wander/api` on its own if you only need the API.

```sh
npm run build -w @wander/web
npm run start -w @wander/api
```

Fastify listens on `127.0.0.1:8787` by default and serves `apps/web/dist` when present. You can override `HOST`, `PORT`, and `WEB_DIST` in the API environment. `curl -fsS http://127.0.0.1:8787/health` returns `{"ok":true}` before sign-in.

Open [http://127.0.0.1:8787/](http://127.0.0.1:8787/). Create an account with an email address, password, and phone number in international format, or sign in to an existing account. Enter the Vonage verification code to continue. After signing in, use these paths on the same origin. The browser features also work through the local test setup with the corresponding providers configured.

| Path | What to try |
|---|---|
| `/?forecast=1` | Open the example's start assessment. Use **Start … Uhr · ändern** to adjust departure and **Modelle, Lücken und Quelle** to see details. |
| `/#plan` | Enter `Rundweg am Spitzingsee, 12 km, zum Soinsee und zur Rotwandhütte` and select **Planen**. Review the editable assumptions, compare measured alternatives, or try **Kürzer** and **Rückgängig**. |
| `/#karte/<id>` | Inspect a planned route's weather, terrain, places and applicable bulletins. Dates beyond the forecast horizon show historical seasonal context where available. |
| `/#plan` or `/#voice` | Choose **Sprechen**, allow microphone access, stop the recording, and edit the transcript before submitting the plan. You can type the request directly if transcription is unavailable. |
| `/community` | Browse shared routes. The JSON listing is at `/community/routes`. |

For API development without provider credentials, run `npm test -w @wander/api`. The suite uses fixtures and injected provider responses.

## Native iOS spike

On macOS with the Swift command-line tools, run the fixture self-test without starting either server.

```sh
npm run pack:check -w @wander/ios
```

To try the SwiftUI target, install Xcode and XcodeGen, then generate and open the project.

```sh
cd apps/ios
xcodegen generate
open WanderField.xcodeproj
```

In Xcode, select the **WanderField** scheme and an iOS 17 or newer simulator, then run. Tap **Antworten** to ask **Wie weit ist es noch?** using the bundled tour pack. See the [native spike notes](apps/ios/README.md) for the CLI options and verification status of the SwiftUI target.

## Training tools and checks

The companion training toolkit has its own install, export, and evaluation commands. See the [training guide](tools/companion-training/README.md).

```sh
npm run check
npm run spec:list
npm run spec:status -- --change offline-tours
npm run spec:check
```

## Submission docs

Technical documentation for the Big Berlin Hack jury is in [docs/submission](docs/submission/overview.md): [overview](docs/submission/overview.md), [architecture](docs/submission/architecture.md), [model card](docs/submission/model-card.md), [partner technologies](docs/submission/partners.md) and [security](docs/submission/security.md). Model training (test sets, final training data, round-by-round log): [tools/companion-training/TRAINING.md](tools/companion-training/TRAINING.md).

## Project references

| To understand | Read |
|---|---|
| What works on main and how to try it | [Product status](docs/product-status.md) |
| What landed in the tour-planning update | [Team handout](docs/tour-planning-handoff.md) |
| What is proposed and what blocks integration | [Delivery plan](docs/roadmap.md) |
| Where code belongs and how the clients exchange data | [Architecture](docs/architecture.md) |
| Map layout, themes and interaction | [Design direction](docs/design.md) |
| Prototype evidence and sponsor deliverables | [Project brief](docs/brief.md) |
| Branches, validation and handoff | [Contributing](CONTRIBUTING.md) |
| Instructions for coding agents | [AGENTS.md](AGENTS.md) |
