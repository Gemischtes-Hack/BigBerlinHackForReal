# Design

## Basemaps

Only keyless sources whose terms allow use in a web app (checked November 2026):

| Option | Source | Coverage | Terms and credit |
|---|---|---|---|
| Topo (default) | OpenTopoMap raster, `{a,b,c}.tile.opentopomap.org`, z ≤ 17 | Worldwide | CC BY-SA; embedding is welcome as long as the server is not loaded with bulk downloads; no uptime guarantee. Credit: „Kartendaten: © OpenStreetMap-Mitwirkende, SRTM \| Kartendarstellung: © OpenTopoMap (CC-BY-SA)“ |
| Swisstopo | swisstopo `ch.swisstopo.pixelkarte-farbe` WMTS (EPSG:3857), z ≤ 18 | Switzerland and the border strips of the national map | FSDI terms: free without registration, fair use covers web apps with about 20 000 users a day. Credit „© swisstopo“ |
| Luftbild | swisstopo `ch.swisstopo.swissimage` WMTS, z ≤ 19, with OpenFreeMap paths and names on top | Sharp in Switzerland, coarser elsewhere | As above; vector overlay © OpenMapTiles, © OpenStreetMap |
| Einfach | OpenFreeMap vector tiles restyled with the semantic roles, contours and hillshade from the terrarium DEM | Worldwide | Free without key. Credit OpenFreeMap © OpenMapTiles, Daten von OpenStreetMap |

Considered and left out: Kompass and Alpenvereinskarten (not free), Esri World Imagery (needs an ArcGIS account for production), EOX Sentinel-2 cloudless (non-commercial licence), basemap.at (Austria only, a road map rather than a hiking map), BKG TopPlusOpen (good in Germany, less detail in the Alps than OpenTopoMap; a candidate for a later German option).

Swisstopo outside Switzerland: its tiles carry no content there and come back as small blank white JPEGs. The layer is limited to the coverage box and loaded through the `wander-ch://` protocol, which turns blank tiles into transparent ones, so OpenTopoMap drawn underneath shows through. When the whole stage lies outside the box the map says so („Swisstopo deckt nur die Schweiz ab …“).

The route, its casing in the inspector colour, hazard intervals and markers are drawn above every basemap. Printed maps bring their own paths and names, so the vector overlay is drawn only on Luftbild and Einfach.

## Dark mode

Printed topographic maps are designed for a light background; inverting them would change the meaning of their colours (forest, glacier, water, path classes). In dark mode Topo and Swisstopo keep their colours and are dimmed slightly (`raster-brightness-max` 0.8, a little less saturation) so they do not glare beside the dark panels. The light route on its dark casing stays readable. Imagery is left as it is.

## 3D camera

- 2D: flat and north-up as before; turning and tilting are off and the compass is hidden.
- 3D: maximum pitch 85°, terrain exaggeration 1.3 (unchanged). Right-drag and Ctrl+drag turn and tilt (MapLibre). ⌘+drag does the same through a small capture-phase handler that keeps MapLibre's pan from seeing that drag. Two fingers turn and tilt on touch screens. Shift+arrow keys turn and tilt from the keyboard, as the map's label says.
- The compass (MapLibre NavigationControl with pitch visualised) appears in 3D; a click returns to north and flat, dragging it turns the map.
- A short hint („Ansicht drehen und neigen: ⌘ + Ziehen oder rechte Maustaste“, Strg on other systems, two fingers on touch screens) appears in 3D until the view has been turned once; this is remembered per device.

## Integration

map-workspace (layer control, credits), terrain-world (3D camera), route-planning (planner map).
