## 1. Delivery

- [ ] 1.1 Spike native offline map licensing and pack compatibility, measure real device parity before committing to release.
  - [x] 1.1a Pack compatibility: Swift reads the shared example pack, verifies bytes and SHA-256, refuses tampering and a future major version (`npm run pack:check -w @wander/ios`).
  - [x] 1.1b Offline „remaining distance“ answer with emergency rules first, fix age and location permission visible (same self-test).
  - [ ] 1.1c Build the SwiftUI app with xcodebuild for the simulator (no Xcode on the spike machine).
  - [ ] 1.1d Native offline map and its licensing.
  - [ ] 1.1e Real device parity: airplane-mode cold launch on an iPhone.
- [ ] 1.2 Test notifications, location gaps, battery use and local-only behavior on a recorded walk.

## 2. Handoff

- [ ] 2.1 Run each acceptance scenario in the delta spec and record the fixture, result and reproduction steps in the PR.
