# Working together

1. Install the root workspace using the README. Read [Product status](docs/product-status.md) for current behavior and the [delivery plan](docs/roadmap.md) for approved priorities and dependencies. Claim the change in a GitHub issue titled with the exact change ID, assign yourself and link dependent issues.
2. Create a branch such as feat/map-workspace. Read proposal.md, design.md, the capability delta in specs/, and tasks.md under that change. Identify the producer and consumer of each shared field.
3. Agree on fixture changes with the consuming lane. Work in the owning workspace and use the shared example until upstream providers are ready. Amend the spec in the same branch if acceptance behavior changes.
4. Commit one reviewable outcome at a time, e.g. “feat(map): link hazard selection to elevation profile”. Include its tests or fixture. Update completed task boxes with the implementation.
5. Run `npm run spec:check` and focused checks for the affected behavior. Update [Product status](docs/product-status.md) when user-visible functionality or verification changes. Open a PR with the change ID, observed results, remaining gaps and handoff. Request review from a consumer of the changed interface.
6. After integration and acceptance, run `npx openspec archive CHANGE_ID` from the root, review the generated specs and commit the archive. Update affected links in the delivery plan. Use `openspec/specs` for accepted capabilities and `openspec/changes` for proposed or in-progress changes.

Keep new secrets in ignored environment files. Commit only empty examples. A PR touching provider configuration must identify which process reads each variable.
