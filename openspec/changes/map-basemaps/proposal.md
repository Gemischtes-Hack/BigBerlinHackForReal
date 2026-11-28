# Map Basemaps

## Why

The workspace opened on a calm vector map restyled in the app colours. It has no hiking paths with their difficulty, no huts, no rock or scree hatching and no spot heights, so it is not good enough to plan a hike. The 3D view could only be tilted to a fixed angle and turned with the right mouse button; a Mac user expects ⌘+drag as in other map apps.

## What Changes

- A basemap switcher with four keyless maps: Topo (OpenTopoMap, worldwide, default), Swisstopo (national map of Switzerland, falls back to Topo outside), Luftbild (swisstopo imagery) and Einfach (the previous vector map)
- The planner map uses the same default Topo basemap
- Every basemap carries its credit in the map attribution and in the stage sources
- In dark mode the printed maps are dimmed slightly; panels stay dark
- A free 3D camera: turn and tilt with right-drag, Ctrl+drag, ⌘+drag and two fingers, up to 85°, Shift+arrow keys, a compass that returns to north and flat, and a one-time hint
- 2D stays flat and north-up

## Impact

Lane A (web). map-workspace and terrain-world. No contract change. Offline packs keep their own raster basemap.
