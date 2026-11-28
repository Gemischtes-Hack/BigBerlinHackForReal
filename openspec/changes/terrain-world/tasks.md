## 1. Delivery

- [ ] 1.1 Implement camera modes, slope legend and mobile performance fallback.
  - [x] 1.1a 2D/3D camera mode in the MapLibre map with terrain from the keyless terrarium DEM.
  - [x] 1.1b Slope-class layer and legend (≥ 30° steep, ≥ 35° very steep).
  - [x] 1.1c Frame-rate fallback from 3D to 2D that restores the 2D view and keeps the selection.
  - [ ] 1.1d Overview and walk modes (WASD, arrows, time-of-day lighting); aerial as 3D drape is untested.
- [ ] 1.2 Prototype scoped regional simulations, verify switching layers and restoring 2D selection.

## 2. Handoff

- [ ] 2.1 Run each acceptance scenario in the delta spec and record the fixture, result and reproduction steps in the PR.
  - [x] 2.1a 3D terrain camera, slope classes and mobile performance fallback scenarios recorded in the PR.
  - [ ] 2.1b Terrain controls (walk mode) and seasonal simulation scenarios.
