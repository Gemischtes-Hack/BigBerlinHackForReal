# Wander App

**Big Berlin Hack 2026 · Team Gemischtes Hack · Going Offline by Distil Labs**

A hiker describes a trip, compares routes measured on a trail network, inspects the conditions expected along each stage and saves a tour for use without reception. The German-first interface opens on a map. The demonstration centres on a phone reopening a complete tour in airplane mode.

This private monorepo contains the workspace foundation and delivery specifications. Application implementation starts with the changes on the [delivery board](docs/roadmap.md). The [November proof of concept](https://github.com/Gemischtes-Hack/wander-tourenplaner) is a separate project.

## Start here

Use Node 24 and its bundled npm. From the repository root run:

```sh
npm ci --ignore-scripts
npm run spec:list
npm run spec:status -- --change tour-contract
npm run spec:check
```

These commands install the pinned planning CLI, show active changes and validate the specifications. No credentials are necessary for planning. The setup phase has no application start command.

| To understand | Read |
|---|---|
| Which change to claim and what blocks integration | [Delivery board](docs/roadmap.md) |
| Where code belongs and how the clients exchange data | [Architecture](docs/architecture.md) |
| Map layout, themes and interaction | [Design direction](docs/design.md) |
| Prototype evidence and sponsor deliverables | [Project brief](docs/brief.md) |
| Branches, validation and handoff | [Contributing](CONTRIBUTING.md) |
| Instructions for coding agents | [AGENTS.md](AGENTS.md) |
