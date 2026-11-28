# Design

Prioritize Swiss official sources. Cache provider coverage and expiry per layer. Recheck the prototype’s 37-region sample as a regression set including Berlin, Mont Blanc and a non-Alpine region.

## Integration

forecast-assessment. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Implemented slice (essentials)

- Rules live in `@wander/regional` (coverage per warning region, local time, glacier stretches, hut cards). Provider calls live in `apps/api/src/regional/`.
- Avalanche sources behind one shape (`ProviderCheck` with `WarningRegion`s): SLF GeoJSON (Switzerland, `Europe/Zurich`) and the Euregio bulletin from avalanche.report (CAAML v6) joined with EAWS micro-region outlines for AT-07 (`Europe/Vienna`), IT-32-BZ and IT-32-TN (`Europe/Rome`). Each region keeps its own zone; validity is shown in that zone.
- Every stretch outside all bulletin regions is `nicht geprüft` and names the providers asked, their source URLs and the check time. An unreachable provider stays `unavailable`; it is never read as "no danger".
- Glaciers and huts come from OpenStreetMap via Overpass (bbox of the route padded by 2 km; mirror maps.mail.ru first, overpass-api.de second). Glacier relations are stitched from outer member ways.
- Hut cards: detour is measured as straight line out and back from the nearest route vertex (lower bound). Opening is `unbekannt` unless OSM carries `opening_hours`, which is labelled with its source and "nicht bestätigt".
- `GET /regional/:preset?source=live|recorded|auto`; recordings in `apps/api/recorded/regional/<preset>/` (`npm run record:regional -w @wander/api`). `auto` falls back to the recording only when every source failed. Live results are cached ten minutes per preset.
- Web: `#regional` lists the three layers per preset.

## Verified regions (2026-11-28, live and recorded)

| Preset | Bulletin | Zone | Glacier on line | Huts ≤ 2 km |
|---|---|---|---|---|
| example (Zermatt → Schwarzsee, synthetic tour) | SLF, Zermatt | Europe/Zurich | none | 0 |
| stubai (Tirol) | Euregio, Stubaier Alpen Mitte | Europe/Vienna | Schaufelferner ≈ 531 m, Daunkogelferner ≈ 21 m | 2, opening unbekannt |
| seiseralm (Südtirol) | Euregio, Grödner Dolomiten | Europe/Rome | none | 5, one with OSM opening_hours |
| montblanc (France) | nicht geprüft | Europe/Paris (route zone) | Mer de Glace ≈ 1384 m | 2 |
| berlin (non-Alpine) | nicht geprüft | Europe/Berlin | none | 0 |

Preset lines other than the example tour are drawn for the demo and are not tracks. The 37-region regression matrix, closures, wildlife, shooting times, transit, stations and webcams are not implemented.
