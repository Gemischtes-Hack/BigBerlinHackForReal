# Wander · Team-Handout zum neuen Stand

**Stand 29. November 2026** · Änderungen aus `feat/tour-planning-reliability`

Wander hat jetzt einen durchgehenden Ablauf von **Planen** über **Karte** und **Meine Touren** bis **Unterwegs**. Kontodaten und gespeicherte Touren folgen dem Konto. Die Offline-Karte und ihre Daten liegen auf dem Gerät, auf dem sie heruntergeladen wurden. Der Stand ist lokal getestet und die private Render-Beta ist geplant.

## Was neu ist

| Bereich | Was im Produkt angekommen ist |
|---|---|
| **Planen** | Die App startet in der Planung. Nur der Tourwunsch ist Pflicht. Text- und Spracheingaben können bis zu drei unterschiedliche, vermessene Varianten in der gewünschten Dauer liefern. Wenn weniger passen, erklärt die App den Grund. |
| **Konto und Touren** | Profil, eigenes Gear, generierte Varianten, gespeicherte Touren und die zugehörigen Pläne liegen in PostgreSQL. Der lokale Testmodus verwendet dasselbe Schema in einer eingebetteten Datenbank. **Speichern**, **Offline-Download** und **Tour starten** sind eigene Aktionen. **Meine Touren** fasst Konto- und Geräteeinträge zusammen. **Heruntergeladen** kennzeichnet die vorhandene Offline-Karte. |
| **Ausrüstung & Essen** | Beide Pläne lassen sich in der Karte und in **Meine Touren** öffnen und mit eigenen Kommentaren überarbeiten. Die letzte erfolgreiche Version bleibt bei einem Fehler erhalten. Der Download kann vorhandene Ergebnisse mitnehmen. |
| **Karte** | Online gibt es **Einfach** mit OpenTopoMap und **Satellit** mit MapTiler in MapLibre. Beide nutzen dieselben Routen- und Gefahren-Overlays sowie **3D** und **Steigung**. Standort und **Route zentrieren** haben eigene Icons. Auf Mobilgeräten lassen sich Touraktionen einklappen und das untere Panel antippen oder ziehen. Am Desktop stehen links Titel und Etappen-Panel und rechts die Kartenwerkzeuge mit dem Höhenprofil. |
| **Wetter und Gefahren** | Die Startprüfung verwendet datierte Open-Meteo-Ensembles. MET Norway liefert ergänzende Wetterstichproben. Für weiter entfernte Termine gibt es saisonale ERA5-Werte als historische Orientierung. Die Wintersichtung markiert steile Passagen anhand des Höhenmodells und bezieht Schnee und Wind ein, soweit Daten vorliegen. Fehlende Abdeckung, Abruflimits und das Alter gespeicherter Daten bleiben sichtbar. |
| **Offline und Unterwegs** | Der Download enthält OpenFreeMap-Kacheln entlang der Route, Profil, klickbare POIs und verfügbare Wetter-, Bedingungs- und Versorgungsdaten. Das Aktualisieren-Symbol lädt einen neuen Stand. Bei einem Installationsfehler bleibt die bisherige vollständige Kopie nutzbar. **Unterwegs** öffnet die gewählte Tour mit Karte, Standort und Fragen. Eine installierte Tour nutzt ihr Paket. Eine Tour ohne Download lädt bei Verbindung live. |

## So könnt ihr den Stand ausprobieren

Mit Node 24 im Repo-Root starten.

```sh
npm ci --ignore-scripts
npm run dev
```

Im lokalen Testmodus mit `test@wander.local`, Passwort `wander-test` und Code `000000` anmelden. Weitere Einstellungen stehen im [README](../README.md#web-app).

- **Durchlauf 1 · Planung und Konto.** Einen Wunsch wie `2 Tage Hüttenwanderung ab Zermatt zu zweit` eingeben, die Varianten prüfen und eine Tour speichern. **Ausrüstung & Essen** öffnen, einen Änderungswunsch ausprobieren und den gespeicherten Stand nach einem Reload wieder aufrufen.
- **Durchlauf 2 · Karte und Offline.** Mit dem [Produktionsbuild](../README.md#save-and-reopen-a-tour-offline) eine Karte herunterladen, einen POI antippen, die Tour starten und eine Frage stellen. Browser schließen, Netz deaktivieren und die Tour im selben Browserprofil erneut öffnen. Für die Telefonabnahme gibt es eine eigene [Flugmodus-Checkliste](offline-acceptance.md).

## Was geprüft ist und was vor der Beta ansteht

- **Lokal geprüft** sind die PostgreSQL-Persistenz nach Neustart, die Trennung der Konten, der Wiederaufruf von Versorgungsplänen und die Offline-Wiederöffnung in Chrome mit echten Kacheln, gespeichertem POI und Wetterstichprobe. Die Kartenanordnung wurde in Chrome bei 320 und 390 px sowie bei 940 und 1440 px geprüft. [Abnahmeprotokoll](offline-acceptance.md)
- **Wetter bleibt ein offener Punkt.** Open-Meteo kann das Abruflimit erreichen. Xweather lieferte im Versuch Stundenwerte an Testpunkten in Alpen, Anden und Himalaya. Einzelne Ensemble-Mitglieder und die Rechte für Offline-Snapshots sind für einen Anbieterwechsel noch zu klären. [Wetterentscheidung](../openspec/changes/tour-planning-reliability/design.md#weather-decision)
- **Die 15-Tage-Beta auf Render** ist als Plan dokumentiert. Vor dem Teilen der URL stehen das gemeinsame Testerpasswort vor Registrierung und SMS-Anfrage, das Deployment mit Render Postgres, die Kontosynchronisation in zwei Browsern, der gehostete MapTiler-Key und der Flugmodus-Test auf einem echten iPhone an. [Render-Guide](../openspec/changes/render-private-beta/design.md) · [Offene Aufgaben](../openspec/changes/render-private-beta/tasks.md)

[Produktstatus](product-status.md) · [Delivery-Plan](roadmap.md) · [OpenSpec zur Tourenplanung](../openspec/changes/tour-planning-reliability/proposal.md)
