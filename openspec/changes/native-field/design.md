# Design

Use Expo/React Native, native map rendering, SQLite and filesystem packs. Share contracts, intent handlers and color roles with web. Prototype tour-time notices only against available evidence.

## Integration

field-companion. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Deviation: SwiftUI instead of Expo (spike, 2026-11-28)

`docs/architecture.md` plans Expo/React Native in `apps/ios`. The spike uses SwiftUI and a Swift package (`apps/ios/WanderField`) instead, because the November prototype (`wander-tourenplaner`, `bbh/feat-ios`) already ran the emergency rules and llama.cpp natively on an iPhone 14, and a native package can embed llama.cpp with Metal without a bridge. Contracts are shared as files, not as TypeScript: the Swift code reads `packages/contracts/fixtures/zermatt-schwarzsee` with the same manifest rules as `packages/offline`. Color roles from `packages/theme` are not used yet. Revisit Expo if map rendering or shared UI code matters more than the on-device model.

## Spike scope

- Pack compatibility: manifest 1.x, byte size, SHA-256, offline permission, tour 1.x, incompatible major refused.
- One offline answer, remaining distance, with emergency rules first. Fix age and missing location permission appear as gaps.
- No map, model, notifications or background location yet. Results and gaps are in `apps/ios/README.md`.
