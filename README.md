# Wander App

**Big Berlin Hack 2026 · Team Gemischtes Hack · Going Offline by Distil Labs**

A hiker describes a trip, compares routes measured on a trail network, inspects the conditions expected along each stage and saves a tour for use without reception. The German-first interface opens on a map. The demonstration centres on a phone reopening a complete tour in airplane mode.

This private monorepo contains the workspace foundation and delivery specifications. Application implementation starts with the changes on the [delivery board](docs/roadmap.md). The [November proof of concept](https://github.com/Gemischtes-Hack/wander-tourenplaner) is a separate project.

## Start here

Use Node 24 and its bundled npm. From the repository root run:

```sh
npm ci --ignore-scripts
npm run spec:list
npm run spec:status -- --change tour-contract
npm run spec:check
```

These commands install the pinned planning CLI, show active changes and validate the specifications. No credentials are necessary for planning.

## Lokale Testumgebung

```sh
npm ci --ignore-scripts
npm run dev
```

Startet die API im Testmodus und die Web-App. Öffne http://localhost:5173.

| | |
|---|---|
| Testkonto | `test@wander.local` / `wander-test` |
| SMS-Code | immer `000000`, es wird keine SMS gesendet (der Code steht auch im API-Log) |
| Eigenes Konto | „Konto erstellen“, beliebige Handynummer, Code `000000` |
| Abmelden | Konto-Symbol oben rechts |
| Profil & Gear | Konto-Symbol → „Profil & Gear“ (Gewicht und Größe braucht der Essensplan) |
| Ablauf zeigen | Planen → Wunsch eingeben, z. B. „2 Tage Hüttenwanderung ab Zermatt zu zweit“ → „Ausrüstung & Essen“ → „Auf der Karte prüfen“ → „Offline speichern“ → Meine Touren |

Testkonten liegen in `apps/api/data/users.dev.json` (nicht im Git). Datei löschen setzt sie zurück. Der Testmodus läuft nur auf localhost; der gehostete Server braucht `SESSION_SECRET`, `VONAGE_API_KEY` und `VONAGE_API_SECRET` (siehe `.env.example`, change [user-accounts](openspec/changes/user-accounts/design.md)).

| To understand | Read |
|---|---|
| Which change to claim and what blocks integration | [Delivery board](docs/roadmap.md) |
| Where code belongs and how the clients exchange data | [Architecture](docs/architecture.md) |
| Map layout, themes and interaction | [Design direction](docs/design.md) |
| Prototype evidence and sponsor deliverables | [Project brief](docs/brief.md) |
| Branches, validation and handoff | [Contributing](CONTRIBUTING.md) |
| Instructions for coding agents | [AGENTS.md](AGENTS.md) |
