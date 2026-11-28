# Wander App

**Big Berlin Hack 2026 · Team Gemischtes Hack · Going Offline by Distil Labs**

A hiker describes a trip, compares routes measured on a trail network, inspects the conditions expected along each stage and saves a tour for use without reception. The German-first interface opens on a map. The demonstration centres on a phone reopening a complete tour in airplane mode.

This private monorepo contains the web app, Fastify API, native iOS spike, and shared packages. The [November proof of concept](https://github.com/Gemischtes-Hack/wander-tourenplaner) is a separate project.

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

Open [http://localhost:5173/](http://localhost:5173/), or use the URL Vite prints if that port is busy. Sign in with `test@wander.local` and password `wander-test`, then enter code `000000`. You can also select **Konto erstellen** and use the same code for a test account. Test accounts are stored in the ignored file `apps/api/data/users.dev.json` by default.

In **Karte**, choose an **Etappe** and select a hazard on the map or in the panel to see it highlighted along the elevation profile.

| Path | What to try |
|---|---|
| `/#/` | Open the offline library and browse the prepared tours. Use the production preview below to test reopening them offline. |
| `/#/unterwegs` | Ask **Wie weit ist es noch?** about a saved tour or the bundled example. The answer shows its sources and any gaps. |
| `/#profil` | Open **Profil & Gear** from the account menu. Enter the details used by the food planner and manage your gear. |

To try a multi-day tour, open **Planen** and enter `2 Tage Hüttenwanderung ab Zermatt zu zweit`. Try **Ausrüstung & Essen**, open an itinerary with **Auf der Karte prüfen**, then select **Offline speichern** and find it under **Meine Touren**. To develop the UI with just the example and bundled tours, stop the API and run `npm run dev -w @wander/web`.

### Save and reopen a tour offline

```sh
npm run build -w @wander/web
npm run preview -w @wander/web
```

1. Open [http://localhost:4173/#/](http://localhost:4173/#/) while online. In **Diagnose**, wait for **Offline-Hülle** to report **bereit, Neustart ohne Server möglich**. The service worker registers in the production build.
2. Under **Vorbereitete Touren**, choose **Für unterwegs speichern**. Wait for **Offline verfügbar**, then open the tour to inspect its map, profile, and cached conditions.
3. Close the app, stop the preview, disable networking, and reopen the same URL in the same browser profile. Open the saved tour from the library.

For an iPhone, use an HTTPS origin and install Wander from Safari with **Zum Home-Bildschirm**. The phone setup and airplane-mode checklist are in the [offline acceptance record](docs/offline-acceptance.md).

## API and signed-in web demo

For hosted sign-in, use the root [environment example](.env.example) to fill in the ignored file `apps/api/.env.local`. The API requires these three values outside local test mode.

| Variable | Value |
|---|---|
| `SESSION_SECRET` | Generate a random value with `node --input-type=module -e "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('hex'))"`. |
| `VONAGE_API_KEY` | API key for the account used by Vonage Verify. |
| `VONAGE_API_SECRET` | API secret for that account. |

Optional server-side values are `GEMINI_API_KEY` for interpreting free-text requests, `TAVILY_API_KEY` for finding source pages, and `GRADIUM_API_KEY` for speech transcription. Planning uses a rules-based parser without Gemini and still needs network access to geocoding and routing services. Keep credentials in the API environment.

Build the browser app, then start Fastify. The web app calls the API on the same origin so requests carry the sign-in cookie. Run `npm run start -w @wander/api` on its own if you only need the API.

```sh
npm run build -w @wander/web
npm run start -w @wander/api
```

Fastify listens on `127.0.0.1:8787` by default and serves `apps/web/dist` when present. You can override `HOST`, `PORT`, and `WEB_DIST` in the API environment. `curl -fsS http://127.0.0.1:8787/health` returns `{"ok":true}` before sign-in.

Open [http://127.0.0.1:8787/](http://127.0.0.1:8787/). Create an account with an email address, password, and phone number in international format, or sign in to an existing account. Enter the Vonage verification code to continue. After signing in, use these paths on the same origin. The browser features also work through the local test setup with the corresponding providers configured.

| Path | What to try |
|---|---|
| `/?forecast=1` | Move the start-time slider and inspect the start assessment, model results, and evidence. |
| `/#plan` | Enter `Rundweg am Spitzingsee, 12 km, zum Soinsee und zur Rotwandhütte` and select **Planen**. Review the editable assumptions, compare measured alternatives, or try **Kürzer** and **Rückgängig**. |
| `/#regional` | Select a preset route to inspect avalanche, glacier, and hut evidence. Choose **Aufzeichnung** to load the recorded responses. |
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

## Project references

| To understand | Read |
|---|---|
| Which change to claim and what blocks integration | [Delivery board](docs/roadmap.md) |
| Where code belongs and how the clients exchange data | [Architecture](docs/architecture.md) |
| Map layout, themes and interaction | [Design direction](docs/design.md) |
| Prototype evidence and sponsor deliverables | [Project brief](docs/brief.md) |
| Branches, validation and handoff | [Contributing](CONTRIBUTING.md) |
| Instructions for coding agents | [AGENTS.md](AGENTS.md) |
