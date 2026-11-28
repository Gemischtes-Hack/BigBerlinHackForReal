# Übergabe: Wander App an Yoshi / Codex-Agent

Stand: 28.11.2026, abends. Abgabe Big Berlin Hack: **Sonntag, 29.11., 14:00**.
Dieses Dokument ist die Einstiegsseite für die Weiterarbeit. Es trennt, was **geprüft funktioniert**, was **teilweise** funktioniert und was **offen** ist.

---

## 1. Wo der Code liegt

| | |
|---|---|
| Repo | `Gemischtes-Hack/BigBerlinHackForReal` (privat, muss privat bleiben) |
| Branch | `feat/user-accounts` (alle Arbeit von heute, 26 Commits über `main`) |
| Pull Request | #45 – noch nicht gemergt |
| Regeln für Agenten | `AGENTS.md`, `CONTRIBUTING.md`, `docs/roadmap.md` (Tabelle oben ist für die älteren Changes teils veraltet) |
| Spezifikationen | `openspec/changes/<change>/` mit `proposal.md`, `design.md`, `tasks.md`, `specs/` |

Empfehlung: PR #45 nach einem kurzen Blick mergen und von `main` weiterarbeiten, damit neue Branches nicht vom alten Stand abzweigen.

---

## 2. Starten in 2 Minuten

Voraussetzung: Node 24 mit npm.

```sh
git checkout feat/user-accounts      # oder main nach dem Merge
npm ci --ignore-scripts
npm run dev                          # API (Testmodus) + Web
```

Dann **http://localhost:5173** öffnen.

| | |
|---|---|
| Testkonto | `test@wander.local` / `wander-test` |
| SMS-Code | im Testmodus immer `000000`, es wird keine SMS gesendet |
| Eigenes Konto | „Konto erstellen“, beliebige Nummer, Code `000000` |
| Profil & Gear | Konto-Symbol oben rechts → „Profil & Gear“ (Gewicht + Größe nötig für Essenspläne) |
| Demo-Ablauf | Planen → „2 Tage Hüttenwanderung ab Zermatt zu zweit“ → „Ausrüstung & Essen“ → „Auf der Karte prüfen“ → „Offline speichern“ → Meine Touren |

Der Testmodus (`WANDER_DEV=1`, wird von `npm run dev` gesetzt) läuft nur auf localhost. Testkonten liegen in `apps/api/data/users.dev.json`, Profile in `apps/api/data/profiles.json` (beides nicht im Git; Datei löschen = zurücksetzen).

### Schlüssel (bekommst du separat, nie ins Repo, nie in den Chat)

Datei `apps/api/.env.local` anlegen (Vorlage: `.env.example` im Projektordner). Ohne Schlüssel laufen Planer und Ausrüstung im Regel-Ersatzmodus bzw. melden „nicht verfügbar“.

| Variable | Wofür | Pflicht |
|---|---|---|
| `GEMINI_API_KEY` | Planungs-Agent, Gear-Auswahl, Essenspläne | für KI-Funktionen |
| `TAVILY_API_KEY` | Quellen, Produkt- und Preissuche | für Gear-Empfehlungen |
| `GRADIUM_API_KEY` | Spracheingabe | optional |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | echte SMS-Codes (nur gehostet) | nur ohne Testmodus |
| `SESSION_SECRET` | Sitzungs-Signatur (nur gehostet) | nur ohne Testmodus |

Optionale Einstellungen: `GEMINI_MODEL` (Standard `gemini-3.8-flash`), `PLANNING_AGENT_MAX_STEPS`, `PLANNING_AGENT_BUDGET_MS`, `PLANNING_AGENT_TIMEOUT_MS`, `PLANNING_TIMEOUT_MS`, `BROUTER_URL`, `PHOTON_URL`, `NOMINATIM_URL`, `OVERPASS_URL`, `USER_STORE_PATH`, `PROFILE_STORE_PATH`, `COMMUNITY_STORE_PATH`, `WEB_DIST`, `HOST`, `PORT`.

---

## 3. Landkarte des Codes

| Bereich | Wo | Notiz |
|---|---|---|
| Konten, Sitzung, SMS | `apps/api/src/auth/` | `routes.ts` (Login/Registrierung/Code, `request.account`), `users.ts`, `dev.ts` (Testmodus) |
| App-Rahmen, Navigation | `apps/web/src/shell/`, `apps/web/src/main.tsx` | Hash-Routen: `#plan`, `#karte[/<id>]`, `#/` (Meine Touren), `#/tour/<id>`, `#/unterwegs`, `#regional`, `#profil` |
| Planungs-Agent | `apps/api/src/planning/agent.ts`, `plan.ts`, `providers.ts` | Gemini Function Calling: `search_place`, `find_huts`, `find_long_trails`, `route_stage`, `search_web`, `submit_plan` |
| Planungs-Logik (rein) | `packages/planning/src/` | `intent.ts` (Tage, Gruppe, Kinder), `itinerary.ts`, `tour.ts` (`tourFromItinerary`) |
| Planer-UI | `apps/web/src/planning/` | `PlanningPanel.tsx`, `PlanMap.tsx`, `annotations.ts` |
| Tour-Vertrag | `packages/contracts/` | `wander.tour` **1.1.0**, neu: optionales `pois` |
| Gefahren & POIs | `packages/regional/src/{terrain,places,corridor,enrich}.ts`, `apps/api/src/planning/enrich.ts` | Overpass + Höhenmodell; Routen `POST /planning/enrich`, `/planning/annotate` |
| Wetter-Startprüfung | `packages/forecast/`, `apps/api/src/forecast/routes.ts` | `POST /forecast/start` für beliebige Touren, Tageslicht pro Wandertag |
| Karte | `apps/web/src/map/` | `basemaps.ts` (Topo/Swisstopo/Luftbild/Einfach), `cameraGestures.ts` (⌘+Ziehen) |
| Offline | `apps/web/src/offline/`, `packages/offline/` | `saveBuiltTour` baut das Paket im Browser; Service Worker in `apps/web/sw/` |
| Profil, Gear, Essen | `packages/supplies/`, `apps/api/src/supplies/`, `apps/web/src/supplies/` | `TripSupplies.tsx`, `SuppliesDialog.tsx`, `trip.ts` (Tour → `TripSummary`) |
| Geplante Touren im Browser | `apps/web/src/tour/planned.ts` | `localStorage`: Tour + Gruppe/Kinder/Übernachtungen/Region |

Grundsatz aus `AGENTS.md`: Fachlogik in `packages/*`, Anbieter-Aufrufe und Schlüssel nur in `apps/api`. Zahlen (km, Höhenmeter, Zeiten, Preise) kommen nie aus der KI, sondern aus Messung bzw. belegter Quelle.

---

## 4. Funktionsstand

### Funktioniert (getestet und im echten Browser mit echten Diensten geprüft)
- Konten mit Registrierung, Login, SMS-Code (Testmodus), Abmelden; Web leitet ohne Sitzung zum Login, offline nicht.
- Navigation zwischen allen Bereichen, Kontomenü.
- Planung per Satz oder Sprache, **mehrtägig** mit Übernachtungen, Gruppe, Kinder, Startdatum; bis zu 2–3 Varianten mit Tagesliste, Warnungen, Annahmen.
- Variante → Karte (eine Etappe pro Tag) mit Höhenprofil, Etappenwechsel, Startprüfung.
- Gefahrenstellen (Hangneigung, SAC, Klettersteig, Gletscher, Geröll) in Planer, Karte, Profil und offline.
- POIs (Hütten, Wasser, Unterstände, Gipfel, Haltestellen, Einkehr …) in Planer, Karte und offline.
- Topo-Karten und freie 3D-Kamera.
- Ausrüstung: fehlend/vorhanden/optional, je drei Preisklassen mit Quelle; Preise nur, wenn belegt (letzter Lauf: 15 von 22 Produkten mit Preis).
- Verpflegung: Energiebedarf pro Tag aus dem Profil, Mahlzeiten pro Tag, Einkaufsliste für die Gruppe (letzter Lauf: +3 % zum Bedarf).
- Offline speichern und ohne Netz öffnen (im Desktop-Browser geprüft).

### Teilweise / mit Einschränkungen
| Thema | Stand |
|---|---|
| Wetter-Startprüfung | Logik fertig. Am 28.11. war das **Open-Meteo-Tageslimit aufgebraucht (HTTP 429)** → „Kein Vorschlag, kein Ensemble deckt die Tour“. Mehrtägige Live-Vorhersage ist nur per Tests belegt. |
| POIs/Gefahren-Quellen | Öffentliche Overpass-Server waren zeitweise alle überlastet. Rückgriff: Antwort der Planer-Karte für dasselbe Gebiet (≤ 30 min) wird wiederverwendet. Ohne beides: „nicht geprüft“. |
| Planungsdauer | Tagestour ~1 min, mehrtägig 1,5–3 min (meist Werkzeug-Wartezeit, nicht Gemini). |
| Offline-Pakete geplanter Touren | Enthalten Tour, Route, Gefahren, POIs – **keine Hintergrundkarte** (OpenTopoMap verbietet Massendownloads). |
| Gruppe/Kinder | Werden gespeichert und für Essen/Einkauf genutzt, aber **nicht** für das Gehtempo der Startprüfung. |
| Gear-Quellen | Teilweise schwache Quellen (z. B. YouTube); einzelne Produkte ohne Preis. |
| Swisstopo außerhalb CH | Bei niedrigem Zoom sichtbare Kante am Rand der Abdeckung. |

### Offen (aus den `tasks.md` der Changes)
| Change | Aufgabe |
|---|---|
| planned-tour-flow 2.2, multi-day 4.4, route-hazards-pois 4.2 | **iPhone im Flugmodus**: geplante Tour speichern und offline öffnen, Gerät/Netz protokollieren (Abnahme-Pflicht laut Projektregeln) |
| map-basemaps 2.2 | Gesten auf echtem iPhone und Mac-Trackpad prüfen |
| planned-tour-flow 2.3, map-basemaps 2.3 | Hintergrundkarte für Offline-Pakete (Quelle mit erlaubtem Offline-Download klären) |
| multi-day-planning 4.3 | Gruppe/Kinder an Startprüfung (Tempo) und Offline-Paket |
| multi-day-planning 4.5 | Planungsdauer senken |
| trip-supplies 2.3 | Ausrüstungs- und Essensergebnis mit der Tour offline speichern |
| route-hazards-pois 4.3 | POIs auf „Unterwegs“ und in der Native-App anzeigen |
| route-hazards-pois 4.4 | Vertrags-Kategorie für schlecht sichtbare Wege (Enum-Änderung, mit allen Lanes abstimmen) |
| user-accounts 2.2 | Gehostete Demo mit echtem Vonage-SMS durchspielen |
| user-accounts 2.3 | Community-Routen: Platzhalter-Header in `apps/api/src/community/identity.ts` durch das echte Konto ersetzen |

Weitere Ideen aus dem alten Prototyp: `docs/feature-backlog.md` (GPX-Import, Tagesvergleich, Sperrungen, weitere Lawinenregionen, letzte Verbindung …).

---

## 5. Vorschlag: Reihenfolge bis zur Abgabe

1. **Demo absichern (Sonntag früh):** Open-Meteo testen (`/api/forecast/start` über die Karte). Falls weiter 429: kostenpflichtigen Open-Meteo-Schlüssel klären oder die Demo mit dem Beispiel `#karte` und `?forecast=1` (Aufzeichnung) zeigen.
2. **Demo-Tour vorher planen und offline speichern**, damit live nicht 2–3 Minuten gewartet werden muss.
3. **iPhone-Flugmodus-Test** durchführen und protokollieren.
4. Gruppe/Kinder ins Tempo (multi-day 4.3) – klein und sichtbar.
5. Ausrüstung/Essen offline mitspeichern (trip-supplies 2.3).
6. Danach: Offline-Hintergrundkarte, Latenz.

---

## 6. Wichtige Eigenheiten und Stolperfallen

- **Tests vor jeder Übergabe:** `npm run check` (alle Workspaces inkl. Build), `npm run spec:check`, in `apps/web`: `npx playwright test` und `npx playwright test --config playwright.offline.config.ts`. Stand heute: alles grün (62 + 23 Browser-Tests, 20 Spezifikationen).
- Playwright startet eine eigene Vorschau auf **Port 4173**; die Dev-Umgebung nutzt **5173** (Web) und **8787** (API). Parallele Agenten brauchen eigene Ports (`PORT=…` für die API, `WANDER_API_URL=http://127.0.0.1:<port> npx vite --port …` fürs Web).
- E2E-Tests bilden die Sitzung mit `signIn()` aus `apps/web/e2e/support.ts` nach.
- Die API lädt `apps/api/.env.local` über `--env-file-if-exists`; Agenten sollen die Datei nie lesen oder ausgeben, nur laden lassen.
- **Git-Worktrees für parallele Agenten** zweigen leicht vom alten `main` ab – vorher mergen oder den Agenten anweisen, auf den aktuellen Branch umzusetzen.
- Pushes, die `.github/workflows` ändern, wurden mit dem bisherigen GitHub-Token abgelehnt (fehlender `workflow`-Scope).
- Der Tour-Vertrag ist versioniert und wird von mehreren Lanes gelesen. Neue Felder nur optional (Minor), Enum-Änderungen nur abgestimmt. Die Beispieltour bleibt bei 1.0.0 (Hash-Prüfung in `apps/web/scripts/build-packs.ts`).
- Öffentliche Dienste (BRouter, Photon, Overpass, Open-Meteo, OpenTopoMap) sind Fair-Use: nicht in Schleifen hämmern, Zwischenspeicher nutzen.
- Keine echten persönlichen Tracks, Gesundheitsdaten oder Zugangsdaten committen.

---

## 7. Startprompt für den Codex-Agenten

> Du arbeitest im privaten Repo `Gemischtes-Hack/BigBerlinHackForReal` (Wander-Wanderplaner, Big Berlin Hack, Abgabe 29.11. 14:00). Lies zuerst `AGENTS.md`, `README.md`, `docs/2026-11-28_handoff_codex-weiterfuehrung.md` und die `tasks.md` der Changes `planned-tour-flow`, `multi-day-planning`, `route-hazards-pois`, `trip-supplies`, `map-basemaps`, `user-accounts`. Arbeite auf einem eigenen Branch ab dem aktuellen Stand von `main` (bzw. `feat/user-accounts`, falls PR #45 noch nicht gemergt ist). Halte dich an die Projektregeln: Fachlogik in `packages/*`, Anbieter und Schlüssel nur in `apps/api`, keine erfundenen Zahlen oder Preise, fehlende Daten als „nicht geprüft“ zeigen, UI auf Deutsch. Starte lokal mit `npm run dev` (Testkonto `test@wander.local` / `wander-test`, Code `000000`). Lies oder zeige niemals `apps/api/.env.local`. Nimm dir die nächste offene Aufgabe aus Abschnitt 5 dieses Dokuments, setze sie mit Tests um, prüfe sie im Browser, hake die Aufgabe in der passenden `tasks.md` erst nach geprüftem Ergebnis ab und führe vor jeder Übergabe `npm run check`, `npm run spec:check` und beide Playwright-Suiten aus. Committe in kleinen, nachvollziehbaren Schritten und berichte ehrlich, was geprüft ist und was nicht.

---

## 8. Was du Yoshi außerdem geben musst (nicht im Repo)

- Zugriff auf das private GitHub-Repo (Schreibrechte für Branches/PRs).
- Die Schlüssel aus Abschnitt 2 über einen sicheren Kanal (Passwort-Manager-Freigabe), nicht per Chat oder E-Mail im Klartext.
- Falls gehostet wird: Zugang zum Hosting und die dortigen Umgebungsvariablen.
- Hinweis, wer das iPhone für den Flugmodus-Test hat.
