# Design

Store explicitly shared route snapshots separately from personal trips. Compare distance, ascent, duration and difficulty on the same definitions used for planning.

## Persistence

- A shared route is a snapshot (`SharedRoute` in `packages/community`): owner, title, visibility, team, share time, the route's IANA time zone, source tour id, `synthetic` flag, figures and reports. It copies figures from the tour; it never references or changes the author's personal trip.
- Figures use the tour contract units: `distanceM`, `ascentM`, `descentM` summed over stages, `durationS` from first departure to last arrival. `difficulty` is `null` (shown as "nicht verfügbar") until route-planning grades routes.
- `apps/api/src/community/store.ts` keeps all snapshots in one JSON file (`COMMUNITY_STORE_PATH`, default `apps/api/data/community-routes.json`, git-ignored), rewritten atomically per change. Single-process only; replace with SQLite behind the same `CommunityStore` interface when more than one process writes.

## Visibility

- `private` (default): author only. `team`: members of `teamId`; the author must be a member when sharing. `public`: everyone, including anonymous readers.
- The same rule (`canView`) gates discovery, direct reads, deletion and reports. A route the reader may not see answers 404, so its existence does not leak.

## Identity seam

- Until private-access lands, `apps/api/src/community/identity.ts` reads the caller from the unverified stub headers `x-wander-user` and `x-wander-teams`. private-access replaces `viewerFromRequest` with its session lookup; nothing else changes.

## Deletion

- Only the author withdraws (`DELETE /community/routes/:id`): 401 anonymous, 403 another visible reader, 204 owner. Withdrawal removes the snapshot and its reports from the file immediately; discovery no longer lists it.

## Moderation

- Any signed-in reader who can see a route may report it once with a reason (`POST /community/routes/:id/reports`). Own routes cannot be reported (409); a repeat report is a no-op.
- After 3 distinct reports the route is `hidden`: it leaves discovery and direct reads for everyone but the author, who sees `moderation: hidden` and a report count. Reporter identities are never returned. Moderation hides; it does not delete. A review/restore action is out of scope.

## API

`GET /community/routes`, `GET /community/routes/:id`, `POST /community/routes` (`{ visibility, teamId?, title?, tour? }`, tour defaults to the versioned example), `DELETE /community/routes/:id`, `POST /community/routes/:id/reports` (`{ reason }`), and `GET /community` as a minimal read-only HTML list. Likes, comments and comparison UI are deferred.

## Integration

private-access, route-planning. Use the versioned example tour for integration. Document any contract change with a fixture in the same PR. No tour contract change in this change.
