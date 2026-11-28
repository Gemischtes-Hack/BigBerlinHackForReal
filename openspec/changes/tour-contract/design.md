# Design

Publish Zod schemas and inferred TypeScript types in packages/contracts. Use GeoJSON lon/lat, metres, UTC instants and an IANA tour zone. Anchor profile samples and hazard intervals by distance along each stage. A versioned manifest lists required assets, sizes, hashes and source permissions.

## Integration

Publish the versioned example first so the web and offline lanes can integrate independently. Document any contract change with a fixture in the same PR.
