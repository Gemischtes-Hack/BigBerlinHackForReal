# Architecture and ownership

| Workspace | Planned stack | Responsibility |
|---|---|---|
| apps/web | React, TypeScript, Vite, MapLibre GL JS, Radix UI | Responsive map, planning controls and installable offline shell |
| apps/api | Node, TypeScript, Fastify | Authenticated endpoints, provider credentials, routing jobs, evidence and downloadable packs |
| apps/ios | Expo, React Native, React Native Paper | Conditional native client after offline pack feasibility test |
| packages/contracts | TypeScript, Zod | Versioned tour and provider evidence schemas plus shared fixtures |
| packages/theme | Semantic design tokens | Color, spacing, typography and state roles mapped to web and native primitives |
| packages/offline | Portable TypeScript | Pack validation, deterministic answer handlers and storage interfaces |

Only the planning CLI is installed today. Add each runtime dependency in its owning change. Use npm workspaces from the root and commit the root lockfile. Keep browser and device storage adapters in their clients.

## One tour from request to trail

The API converts a request into editable fields. After confirmation, routing and elevation providers supply geometry and measurements. The planner attaches evidence to stage distances and predicted arrival times. The web client renders the same stage IDs in the map, inspector and elevation profile. The offline exporter snapshots those records with licensed assets and source times. The field companion reads the snapshot locally. Emergency controls use fixed rules independent of the model.

Keep third-party responses behind provider adapters. At adapter boundaries validate payloads, region, validity period and units. A fallback carries its own source identity. Preserve unknowns through rendering and export. Handle location consent on-device and keep raw coordinates, GPX, voice, health data and credentials out of routine logs.

## Configuration

For future live API work, copy the root .env.example to apps/api/.env.local and fill only the provider keys needed for your change. The API bootstrap change must load this file explicitly and validate configuration. Production injects equivalent values from the host secret store. Keep credentials out of client builds and fixtures. Document attribution, terms and offline redistribution rights before shipping any map or forecast pack.
