# Agent instructions

Read README.md, docs/product-status.md, docs/roadmap.md and CONTRIBUTING.md. Use docs/product-status.md as the source for current user-visible functionality and verification. Update it in the same PR when either changes. Use docs/roadmap.md for delivery order and OpenSpec for requirements and tasks. Take one claimed OpenSpec change and follow its proposal, design, scenarios and unchecked tasks. During planning-only assignments edit specs, configuration and project documentation only. Start application work when assigned implementation.

Keep business rules in shared packages; put provider calls and secrets in apps/api. Use the route’s local time and the contract’s units. Preserve model identity, stale observations, unsupported regions and unavailable evidence through online and offline paths. Use the shared visual roles and accessible map interactions in docs/design.md.

Coordinate schema changes with affected lanes. Keep the GitHub repo private. Never commit credentials, real personal tracks or health exports. Prefer a scoped commit per verifiable increment. Run npm run spec:check and relevant checks before handoff. Record device and network state for offline acceptance. Never mark a task complete solely because its spec validates.

Work as efficiently as possible to minimize wait time. Batch independent checks and avoid repeating checks when their inputs have not changed. Run only the tests needed to verify the affected behavior. For documentation-only changes, check the diff and run any required repository checks.
