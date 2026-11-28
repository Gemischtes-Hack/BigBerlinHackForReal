# Design

Publish Zod schemas and inferred TypeScript types in packages/contracts. Use GeoJSON lon/lat, metres, UTC instants and an IANA tour zone. Anchor profile samples and hazard intervals by distance along each stage. A versioned manifest lists required assets, sizes, hashes and source permissions.

## Integration

Publish the versioned example first so the web and offline lanes can integrate independently. Document any contract change with a fixture in the same PR.

## Decisions

- Schema name and semver live in each document as schema and schemaVersion. Readers require the same major version, read a newer minor version with a notice and explain any other version in German.
- A reader returns one of complete, partial, incompatible or invalid. Partial keeps the tour and lists each source that is missing, stale or does not reach the whole tour.
- Every profile sample names its weather source. Values are null exactly where that source has no coverage, and validation rejects a tour where the two disagree.
- A timed hazard carries its own time window. Shifting departure moves the walker through the stretch, so the hazard can clear or appear without new data.
- The package ships TypeScript source without a build step. Fixture JSON is generated from a builder and compared byte for byte in the checks.
