# Render-Guide für 15 Tage

Die [private Beta](https://wander-beta.onrender.com) läuft seit dem 29. November 2026 auf Build `8d3e9dc`. Webdienst und PostgreSQL verwenden in Frankfurt den Free-Tarif. Für den 15-Tage-Zeitraum ist der 14. Dezember 2026 als Enddatum vorgesehen. Die Datenbank läuft am 29. Dezember 2026 ab.

Auf dem gehosteten Build wurden `/health`, die Sperre ohne Testerpasswort, der direkte Testkonto-Login und eine separate Registrierung mit Testcode geprüft. Die Abnahme auf einem echten iPhone und die Prüfung der Kontodaten nach Webdienst-Neustart stehen noch aus.

## 1. Testerzugang vorbereiten

Der Webdienst benötigt einen Build mit geprüftem Testerzugang. Der Fastify-Guard schützt Registrierung, Anmeldung, Verifizierung, Web-App und API.

Der Fastify-Guard sitzt vor der bestehenden Anmeldung, Registrierung, Verifizierung, Web-App und API. Ein korrektes Testerpasswort setzt ein separates, zeitlich begrenztes und signiertes Cookie mit `Secure`, `HttpOnly` und `SameSite=Strict`. Das Passwort wird als scrypt-Hash in Render hinterlegt. Eine Rotation macht bestehende Tester-Cookies ungültig. Fehlversuche werden serverseitig begrenzt. Ohne Tester-Cookie führt eine Seitennavigation zum Passwortformular und ein direkter API-Abruf erhält eine Zugriffssperre. Öffentlich bleiben nur `GET /health` und das Formular samt Passwortprüfung. Das Passwortformular antwortet mit `Cache-Control: no-store` und wird vom Service Worker beim Offline-Start übersprungen. Auf dem Gerät installierte Touren bleiben nach erfolgreichem Download offline nutzbar.

Der Schalter `BETA_ACCESS_REQUIRED=1` aktiviert den Guard. Die API bricht den Start ab, falls der Schalter aktiv ist und der Hash fehlt oder ungültig ist. Das individuelle Wander-Konto folgt nach dem Testerpasswort. Im gehosteten Testmodus wird das Testkonto `test@wander.local` mit Passwort `wander-test` angelegt und meldet sich direkt an. Neue Konten und spätere Anmeldungen regulärer Konten verwenden den Testcode `000000`. Ein Prozessneustart kann eine laufende Verifizierung unterbrechen. Die Person kann anschließend einen neuen Code anfordern.

## 2. Free Postgres anlegen

1. Öffne im Render-Dashboard **New → Postgres**. Lege `wander-beta-db` im Tarif **Free** an.
2. Wähle **Frankfurt** für Datenbank und Webdienst. Beide gehören in denselben Render-Workspace. Verwende eine leere Testdatenbank. Beim Start legt die API das Schema an.
3. Kopiere in der Datenbankansicht die **Internal Database URL**. Hinterlege sie im Webdienst als `DATABASE_URL`.

Free Postgres läuft **30 Tage ab Erstellung** und bietet **1 GB** ohne Backups. Lege die Datenbank kurz vor Testbeginn an. [Render Free](https://render.com/docs/free) · [Render Postgres verbinden](https://render.com/docs/postgresql-creating-connecting)

## 3. Free Web Service anlegen

1. Verbinde GitHub in Render und erteile Zugriff auf das private Repository `Gemischtes-Hack/BigBerlinHackForReal`. Wähle unter **New → Web Service** dieses Repository und den Branch `prod` mit dem geprüften Testerzugang.
2. Verwende diese Einstellungen und hinterlege die Umgebungsvariablen vor dem ersten Deploy.

| Render-Einstellung | Wert |
|---|---|
| Name | `wander-beta` oder ein verfügbarer Name |
| Region | Frankfurt |
| Instance Type | **Free** |
| Runtime | Node.js 24 über die mitgelieferte `.nvmrc` |
| Root Directory | Leer lassen, damit Render vom Repo-Root aus baut |
| Build Command | `npm ci --include=dev --ignore-scripts && npm run build -w @wander/web` |
| Start Command | `npm run start -w @wander/api` |
| Health Check Path | `/health` |
| Auto-Deploy | Aus. GitHub Actions stößt den Deploy an. |

| Umgebungsvariable | Wert |
|---|---|
| `HOST` | `0.0.0.0`. `PORT` kommt von Render. |
| `DATABASE_URL` | Interne Verbindungs-URL des Render-Postgres-Dienstes |
| `SESSION_SECRET` | Neuer Zufallswert, zum Beispiel aus `openssl rand -hex 32` |
| `BETA_ACCESS_REQUIRED` | `1` |
| `WANDER_HOSTED_DEV` | `1`. Aktiviert den Testmodus hinter dem Passwortschutz. |
| `BETA_PASSWORD_HASH` | scrypt-Hash des Testerpassworts aus `node apps/api/scripts/hash-beta-password.ts` mit dem Passwort auf stdin |
| `VITE_MAPTILER_KEY` | Optional für Satellit. Die tatsächliche HTTPS-Origin des Render-Dienstes in MapTiler freigeben und danach neu bauen. |

Der gehostete Testmodus benötigt PostgreSQL und den aktivierten Passwortschutz. `WANDER_DEV=1` ist nur für localhost. Der Testmodus verwendet simulierte Codes ohne Vonage. Im normalen Kontomodus mit echter SMS werden `VONAGE_API_KEY` und `VONAGE_API_SECRET` benötigt. Bewahre Secrets in Render auf. Die Vite-Variable für MapTiler ist dagegen öffentlich im Browser-Build. Fastify liefert die Web-App und API gemeinsam über die `onrender.com`-Adresse aus. Nach 15 Minuten ohne Anfragen pausiert Render den Free Web Service. Beim nächsten Aufruf kann das Hochfahren etwa eine Minute dauern. Render und externe Anbieter haben getrennte Kontingente. [Render Web Services](https://render.com/docs/web-services) · [Render Free](https://render.com/docs/free)

## Updates aus `prod` veröffentlichen

Merge einen freigegebenen Stand nach `prod`. GitHub Actions ruft bei einem Update dieses Branches den Deploy-Hook des Render-Webdienstes mit dem Commit-SHA auf. Der Workflow bestätigt, dass Render den Auftrag angenommen hat. Den laufenden Build und den live geschalteten Commit zeigt das Render-Dashboard. Updates auf `main` können unabhängig davon weiterlaufen.

Lege den Render Deploy Hook unter GitHub **Settings → Secrets and variables → Actions** als Repository-Secret `RENDER_DEPLOY_HOOK_URL` ab. Render zeigt ihn beim Webdienst unter **Settings → Deploy → Deploy Hook**. [Render Deploy Hooks](https://render.com/docs/deploy-hooks)

## 4. Prüfen und freigeben

1. Öffne `/health` und prüfe HTTP 200. Öffne die App danach in einem frischen privaten Fenster. Prüfe den Passwortschutz auch direkt auf der Login- und Registrierungsseite sowie am Session-Endpunkt. Ein falsches Passwort lässt diese Wege gesperrt.
2. Öffne die freigeschaltete App, melde dich mit dem vorinstallierten Testkonto direkt an und registriere weitere Konten mit Testdaten und dem simulierten Code. Speichere eine Tour samt Ausrüstung und Essen. Melde dich mit demselben Konto in einem separaten Browser an und prüfe den gespeicherten Stand. Das andere Konto sieht nur seine eigenen Touren. Prüfe auf dem ersten Konto nach einem Webdienst-Neustart erneut, dass die Daten vorhanden sind.
3. Lade die Tour auf einem Telefon über die Render-HTTPS-Adresse herunter. Schließe die App, schalte Flugmodus ein und prüfe den Offline-Start mit Karte, POI und gespeicherten Daten. Halte Gerät, Build, Netzwerkstatus und Ergebnis im Offline-Abnahmeprotokoll fest.
4. Gib HTTPS-Adresse und Testerpasswort erst nach dem Zugriffstest an die vorgesehenen Personen weiter. Lege den Endtermin auf Tag 15 ab Teststart.

## 5. Nach 15 Tagen abschalten

Stoppe den Render-Webdienst und prüfe, dass die Test-App nicht mehr erreichbar ist. Entferne die Testdatenbank, sobald feststeht, dass ihre Daten verworfen werden können. Entferne testbezogene Zugangsdaten aus Render und rotiere das geteilte Testerpasswort, wenn es wiederverwendet werden soll. Dokumentiere Enddatum und späteren Umgang mit den Testdaten.
