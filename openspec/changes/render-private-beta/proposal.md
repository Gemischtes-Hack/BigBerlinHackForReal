# Run a 15-day private test on Render

## Why

A small group needs a hosted build to test account sync and offline maps. The current account login protects private data, but registration is publicly reachable. A shared beta password gates entry to the test before a visitor can register or request a verification code.

## What changes

- Use one Render Free Web Service and one Render Free Postgres database in the same region for a 15-day test.
- Add a server-side beta password gate in front of the same-origin web app and API. Keep the individual Wander account flow behind the gate and use a dedicated hosted test mode with the seeded test account and simulated code verification.
- Document setup, access checks, test handoff and shutdown in the [Render guide](design.md).

## Impact

The test uses fresh PostgreSQL data and the existing storage schema. The beta password gate depends on the account and offline flows in `tour-planning-reliability`, `user-accounts` and `private-access`. The GitHub repository stays private. Render compute and Postgres use their Free plans. Third-party services such as Vonage retain their own allowances and costs.
