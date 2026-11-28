# Design

Start with an installable mobile web shell, service worker, Cache Storage and IndexedDB. Stage downloads before atomically switching the active manifest. Bundle redistributable maps and terrain, record provider offline rights and attribution. Protect access on initial online provisioning; define local access and deletion for downloaded private data.

## Integration

tour-contract. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR.

## Decisions

- **Storage.** Asset bytes live in Cache Storage, keyed by SHA-256, so identical files of several tours are stored once. One IndexedDB record per tour holds the active manifest and the state of a transfer. A download only adds files; one IndexedDB write then replaces the active manifest. Until that write, the previous pack is the only one that opens.
- **Incomplete transfers.** A failed or interrupted transfer stays on the tour's record with its reason (network, quota, integrity, invalid manifest, rights, aborted, interrupted, storage) and is shown in the library and on the tour. Staged files are kept for a retry unless space was the problem.
- **Manifest and rights.** Packs use the manifest of tour-contract. A pack is neither built nor installed unless every source states `offlineUse: permitted`. Optional assets may be missing; required ones may not.
- **Serving.** The service worker precaches the app shell and answers `/offline/packs/<tourId>/<path>` from the active manifest. It never downloads pack data and leaves `/api/` and `/packs/` to the network.
- **Staleness.** Stored evidence keeps its recorded status and timestamps. Whether it is still valid is judged against the device clock when shown.
- **Maps.** The example pack carries map and terrain tiles generated from a formula and labelled synthetic. No provider's offline redistribution rights are confirmed yet. The descriptor (`map.json`) and the bulletin (`bulletin.json`) are provisional documents of this lane until tour-contract defines them.
- **Access.** Packs are fetched with the session's credentials, so the access gate applies when a tour is first provisioned. A saved tour is readable on the device without a session. „Löschen“ and „Alle Offline-Daten löschen“ remove it completely; sign-out in private-access should offer the latter.
- **Acceptance.** docs/offline-acceptance.md records simulated runs and device runs separately.

