# Architecture and ownership

| Workspace | Stack | Responsibility |
|---|---|---|
| apps/web | React, TypeScript, Vite, MapLibre GL JS, Radix UI | Planning, map, account UI, offline storage and field companion |
| apps/api | Node, TypeScript, Fastify | Accounts, persistence, routing, provider calls and evidence |
| apps/ios | SwiftUI and Swift Package Manager | Native fixture-pack spike and macOS check |
| packages/contracts | TypeScript, Zod | Versioned tour and evidence schemas and shared fixtures |
| packages/planning, forecast, regional, supplies | TypeScript | Route measurement, evidence assessment and gear and meal rules |
| packages/theme | Semantic design tokens | Colors, typography, spacing and state roles |
| packages/offline | Portable TypeScript | Pack validation, storage interfaces and local answer logic |

Use npm workspaces from the root and commit the root lockfile. Keep browser and device storage adapters in the client. See [Product status](product-status.md) for the behaviors available on main.

## Route and storage

The API extracts trip constraints and measures routes on the trail network. A chosen itinerary becomes a versioned tour with stages, profile, geometry and evidence references. The map and offline pack reuse those stage identities. Hosted mode stores account data in PostgreSQL. Credential-free loopback development can use ignored JSON files. The web app stores installed packs in IndexedDB and Cache Storage.

## Account and download design

The [tour planning change](../openspec/changes/tour-planning-reliability/proposal.md) groups measured alternatives under persistent plan IDs. A route and its last gear and meal results reopen from the account. The download is a device-local snapshot with licensed map, profile and eligible evidence. Provision the tile source before enabling planned-route downloads in the hosted environment.

## Providers and configuration

Use the root `.env.example` and the [README's API instructions](../README.md#api-and-signed-in-web-demo). Hosted deployments inject secrets through the host secret store. Validate provider model identity, region, validity and units at the adapter boundary. Preserve stale and missing data through the map, exported snapshots and field answers. Handle field location consent on-device, and exclude personal coordinates, GPX, voice, health data and credentials from routine logs. Document offline distribution rights for each asset before enabling downloads.
