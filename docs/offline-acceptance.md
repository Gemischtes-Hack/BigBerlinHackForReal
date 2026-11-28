# Offline tours: acceptance record

## Planned-route browser verification

On 2026-11-28, the `feat/tour-planning-reliability` production preview ran in Chrome 158 on macOS 15.8.3 at 320 px. The run used a synthetic route, synthetic map tiles, a simulated position and stubbed API responses. It downloaded the account route, then forced a tile HTTP 502 during refresh. The app showed the download error and kept the prior pack. With the browser network disabled and request stubs removed, a new tab opened **Unterwegs**, drew the stored map and simulated position, and answered a question from local data. Evidence in the fixture remained tied to its October 2026 dates.

The follow-up production build ran in Chrome on the same Mac at 320 and 1280 px. The synthetic account and route used stubbed API responses and real OpenFreeMap vector tile bytes. The header, single saved item, and explicit start controls worked at the tested layout sizes. After a forced tile HTTP 502, the prior download stayed openable. With browser networking disabled and stubs removed, a new tab rendered the vector map with zero tile errors, showed a simulated location and answered a route question. The same field view stayed open while the saved-tour picker refreshed after networking returned. Fixture route data retained its October 2026 dates. A separate live API run returned the complete OpenFreeMap example corridor, 55 tiles through zoom 14 and 2.55 MB before packaging.

On 2026-11-28, desktop Chrome at 1280 px running the local Vite build loaded MapTiler Satellite imagery with the configured key. The example route used the same MapLibre canvas in **Einfach** and **Satellit**, with the MapTiler credits visible and **3D** and **Steigung** working on satellite. A direct provider check for Boží Dar returned a 512 px JPEG tile at zoom 17. Hosted imagery and iPhone airplane-mode acceptance remain open. [Planned-route scenarios](../openspec/changes/tour-planning-reliability/tasks.md#4-handoff)


## Save flow and offline map follow-up

A Chrome desktop run downloaded all 55 real OpenFreeMap tiles from the example corridor. The map and stored POI worked in Vite without a service worker. In the production build, a new tab with networking disabled opened the account route directly under **Karte** without tile errors. Its saved POI opened from the map, and **Unterwegs** answered with the stored dated weather sample. The account and enrichment responses were synthetic fixtures. Physical phone acceptance is still open.

On 2026-11-29, desktop Chrome at 1280 px opened the production build with a synthetic account, stubbed route and weather responses, and 55 real OpenFreeMap tiles. The offline map controls followed the light and dark settings. Refresh fetched a new forecast, and removing the device copy kept the account bookmark. Starting that tour in **Unterwegs** fetched live evidence. After reinstalling the local copy and disabling browser networking, a new tab drew the map, opened the saved POI, and answered a weather question from the package.

A follow-up Chrome run used a Pixel 7 viewport on desktop macOS, a synthetic prepared tour and the production build. After closing the browser, stopping the host and disabling the network, the same profile reopened the map from **Meine Touren**. The simulated device location appeared on the map. An unmodified wheel scroll over the map reached the stored profile and conditions. The coverage details opened from their collapsed state and retained source times and the stored expired October forecast. A separate desktop Chrome check with synthetic tiles and location matched live and offline POI symbols and opened their details. It verified the location button in Planen, Karte, the WebGL fallback and Unterwegs.

## Existing prepared-pack verification

Change `offline-tours`, issue #3. This file records which checks ran where. The delta spec asks for a cold launch in airplane mode on an actual phone; a desktop browser with its network switched off is a simulation of that and is listed separately.

**State on 2026-11-28: no check has been run on an actual iPhone.** The right-hand column is empty until someone runs the checklist below and fills it in.

## Results

Simulated runs: macOS 26.5.1 (arm64), Node 24.15.0, Playwright 1.65.1 with Chromium 159.0.8154.6 (Pixel 7 viewport) and WebKit 27.2 (iPhone 15 viewport), production build served from a local host. "Offline" there means: browser profile closed, host process stopped, then the same profile relaunched with the browser's network disabled. Pack: shared example `example-zermatt-schwarzsee` from `@wander/contracts`, pack version 1 (2.5 MB, 113 files), update to pack version 2.

Reproduce: `npm ci --ignore-scripts && npm run check && npm run build -w @wander/web && npm run test:e2e:offline -w @wander/web` (browsers: `npx playwright install chromium webkit`).

| ID | Check | Desktop browser, simulated offline | Real iPhone, airplane mode |
|---|---|---|---|
| C1 | After „Für unterwegs speichern“, closing the app and stopping the host, the app starts and lists the tour with saved-at time and data date | pass, Chromium and WebKit | not run |
| C2 | Map draws from the pack, pans and zooms, no missing-tile warning | pass, Chromium and WebKit | not run |
| C3 | Terrain: hillshade visible, „Gelände 3D“ tilts the map | pass, Chromium and WebKit | not run |
| C4 | Route, stage pins and hazard stretch on the map; profile scrubber shows km, height and time in MESZ | pass, Chromium and WebKit | not run |
| C5 | Cached weather shows model, issued, valid and retrieved times; stage 3 and „Beispielmodell B“ read „nicht geprüft“ | pass, Chromium and WebKit | not run |
| C6 | Bulletin shows danger level with issued, valid and retrieved times | pass, Chromium and WebKit | not run |
| C7 | Stale data: stored values stay visible and read „veraltet“ after their valid interval | pass, Chromium and WebKit (clock set to 10 and 12 October 2026) | not run |
| C8 | Six prepared tours and one user-saved tour cold-open | pass, Chromium and WebKit, with six copies of the example under different ids | not run |
| I1 | Provider outage: host answers 503 or is unreachable during „Aktualisieren“; old version opens, notice names the failed update | pass, Chromium and WebKit | not run |
| I2 | Connection cut in the middle of the download; old version opens, notice names it, „Erneut versuchen“ completes later | pass, Chromium and WebKit | not run |
| I3 | App closed while the update downloads; on relaunch old version opens, notice says the download was interrupted by closing | pass, Chromium and WebKit | not run |
| I4 | A file arrives with wrong bytes; rejected by SHA-256, old version opens | pass, Chromium and WebKit | not practical by hand |
| I5 | Storage exhausted: too little reported space stops the download before it starts | pass, Chromium and WebKit, with an injected storage figure | not practical by hand |
| I6 | Storage exhausted while writing; old version opens, partial download is freed | pass, Chromium only (forced quota) | not practical by hand |
| L1 | Missing files are reported and repaired with „Download aktualisieren“ | pass, Chromium and WebKit | not run |
| L2 | „Löschen“ and „Alle Offline-Daten löschen“ leave no tour and no stored bytes | pass, Chromium and WebKit | not run |

## iPhone checklist

Service workers need a secure origin, so the phone must reach the build over HTTPS. A tunnel is the quickest way. The tunnel URL is public for as long as it runs; the build contains only the synthetic example and no credentials. Stop it when done.

1. On the Mac, from the repository root: `npm ci --ignore-scripts`, then `npm run build -w @wander/web`, then `npm run preview -w @wander/web`. Leave it running (it serves `http://localhost:4173`).
2. In a second terminal: `cloudflared tunnel --url http://localhost:4173`. It prints a URL of the form `https://<words>.trycloudflare.com`. That is the URL for the phone.
3. On the iPhone, open that URL in Safari. Share → „Zum Home-Bildschirm“. Close Safari and open **Wander from the Home Screen**. Do the following steps in that installed app; its storage is expected to be separate from the Safari tab.
4. Tap „Diagnose“. Wait until „Offline-Hülle“ reads „bereit, Neustart ohne Server möglich“. Go back.
5. Open „Beispieltouren“ and tap „Für unterwegs speichern“. Wait for the tag „Heruntergeladen“.
6. **Restart (C1 to C6).** Swipe the app away in the app switcher. On the Mac stop the preview (Ctrl-C in the first terminal) but leave the tunnel running, so its URL and with it the app's storage stay the same. On the phone switch on airplane mode and make sure Wi-Fi is off. Open Wander from the Home Screen. Expected: header shows „Offline“; the tour is listed with „Heruntergeladen“, a saved-at time and „Paketversion 1“; the catalogue status is available under „Beispieltouren“. Tap „Öffnen“. Expected: the map appears with the green route, pins 1 to 3 and „Ziel“, and can be panned and zoomed; „Gelände 3D“ tilts it; moving the slider under the profile moves the marker and changes km, height and time (MESZ).
7. **Stale data (C5 to C7).** Scroll down. Expected: under Etappe 1 weather values with „Modell Beispielmodell A“, „Ausgegeben 09.10.2026, 17:00 MESZ“, „Abgerufen 09.10.2026, 20:05 MESZ“ and the tag „veraltet“; under Etappe 3 „nicht geprüft“; under „Lawinenbulletin“ „Gefahrenstufe 2“ with the same kind of times and „veraltet“.
8. Tap „Diagnose“, then „Protokoll kopieren“, and take a screenshot. This is the record of device, network and data state.
9. **Provider outage (I1).** On the Mac run `npm run offline:publish-update -w @wander/web` (publishes pack version 2), then start the preview again with `npm run preview -w @wander/web`. On the phone switch airplane mode off, swipe the app away and reopen it; „Aktualisieren“ appears on the tour. Stop the preview on the Mac, then tap „Aktualisieren“. Expected: „Aktualisierung unvollständig. Verbindung unterbrochen oder Server nicht erreichbar.“ and „Geöffnet wird weiterhin die vollständige Version vom …“; „Öffnen“ still shows Paketversion 1 with Etappe 3 „nicht geprüft“.
10. **Interrupted update (I2, I3).** Start the preview again. In the app tap „Erneut versuchen“ and, while „Aktualisierung wird geladen“ is shown, switch on airplane mode (I2). Expected: the „Aktualisierung unvollständig“ notice, Paketversion 1 opens complete. For I3 switch airplane mode off, tap „Erneut versuchen“ and swipe the app away while it loads, then reopen in airplane mode. Expected: the notice reads „durch Schließen der App unterbrochen“, Paketversion 1 opens complete. The update is about 2 MB; if it finishes before you can interrupt it, note that instead of a result.
11. **Retry (I2).** Airplane mode off, preview running: tap „Erneut versuchen“. Expected: the notice disappears, „Paketversion 2“, Etappe 3 now shows weather values, the bulletin reads „Gefahrenstufe 1“.
12. Fill in the right-hand column above with pass or fail, and add below: iPhone model, iOS version, date, and the copied Diagnose record. Stop preview and tunnel.

### Device runs

None yet.

## To confirm on the phone

These come from general knowledge of iOS Safari, not from a run in this project:

- A Home Screen web app keeps its own storage, separate from the Safari tab. Saving in the tab and opening from the Home Screen would then show an empty library.
- Safari can remove stored data of sites that are not installed to the Home Screen after about a week without use. „Diagnose“ shows whether the browser granted protection.
- Before iOS 17 the browser reports no storage figures; the space check before a download is then skipped and only a failed write reveals a full device (I6).
- iOS suspends a page in the background, which stops a running download. It should then appear as interrupted on the next launch (I3).
- Whether MapLibre draws terrain within the memory of older phones is untested.
