# Delivery plan

[Product status](product-status.md) is the starting point for what works on `main`. The [README](../README.md) runs the apps. OpenSpec holds the proposals, design decisions, scenarios, and unchecked tasks. Use `npm run spec:list` to find other active changes.

## Proposed delivery sequence

[tour-planning-reliability](../openspec/changes/tour-planning-reliability/proposal.md) is integrated into `main`. The [team handout](tour-planning-handoff.md) summarizes the release and local verification. See the change’s [tasks](../openspec/changes/tour-planning-reliability/tasks.md) for open acceptance gates and handoff.

| Order | Outcome | Owning lanes and dependencies |
|---|---|---|
| 1 | Profile, gear, route library and per-route results follow the user's account | C and B. SQL account isolation and embedded restart persistence verified. Configure hosted PostgreSQL and verify account sync on two browsers against the deployed build. |
| 2 | Planning returns measured choices of the right duration, with clearer route and weather evidence | A and B. Duration and narrow layout verified. Xweather point forecasts were checked. Verify independent ensemble-member coverage and snapshot rights before a provider switch. |
| 3 | Einfach is downloadable and Unterwegs opens the map with location and questions | A and C. The default vector tile corridor and live MapTiler imagery are verified locally. Desktop cold reopen with saved POIs and weather passed. Check the hosted key and record a phone cold launch in airplane mode. |

A owns map and interaction, B planning and evidence, C offline and access. Claim an approved change or increment in a private GitHub issue before starting implementation. Put provider calls and secrets in the API. Keep coordinators of dependent contracts informed and use the synthetic Zermatt → Schwarzsee fixture for cross-lane handoff.

## Private hosted test

The [15-day Render beta](../openspec/changes/render-private-beta/design.md) is live behind the tester password. The guide records the deployment, completed admission checks, remaining acceptance and shutdown.

## Integration

Use merge commits for stacked work. Retarget any open dependent PRs before deleting their base branch. Regenerate a conflicting lockfile with `npm install --package-lock-only --ignore-scripts`. Update the affected row in [product status](product-status.md) with the feature's observed state and link the acceptance evidence. Current device results belong in the [offline acceptance record](offline-acceptance.md).
