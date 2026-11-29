# Share Tour Plan

## Why

The oldest safety rule in the mountains is to leave your route and the time you expect to be back with someone who stays at home. Today the hiker has to retype that from Wander into a message. If the hiker does not arrive, the contact has no stages, coordinates or emergency numbers at hand, and nobody is told when the hiker is back.

## What Changes

- **Tourplan teilen** for a saved account tour creates an expiring read-only link and QR code. The page shows the route name, stages, planned start, latest expected arrival, the check-in deadline, start and end coordinates, and the emergency numbers. It shows no account data.
- An optional SMS goes through Vonage to an emergency contact stored in the hiker's profile, with recorded consent. It carries the plan summary, the link and „Ohne Meldung bis HH:MM: Notruf 112 / Rega 1414 anrufen“.
- **Bin angekommen** marks the plan as arrived. The shared page shows it, and a short follow-up SMS tells the contact.
- **Teilen beenden** revokes the link.
- The profile gets a **Notfallkontakt** section with name, number, sender name and a consent text.
- SMS run in test mode unless `SHARE_SMS_MODE=live`. Test mode records the exact text as „nicht gesendet“ and never calls Vonage.

## Impact

Lane B (API, shared package) and lane C (web, profile).

- No tour contract change. `@wander/share` builds a separate plan snapshot, `wander.shared-plan/1`.
- New table `wander_tour_shares`, removed with the tour.
- The profile document gets `emergencyContact`.
- `/api/share/:token` is public, so auth and beta access each get one allowlisted pattern.
- Reuses `VONAGE_API_KEY` and `VONAGE_API_SECRET` from private-access. New optional variables are `SHARE_SMS_MODE` and `VONAGE_SMS_FROM`.
