# Companion Model

## Why

The field companion answers questions without reception. A small on-device model turns one German or English sentence into one of 13 commands; fixed handlers compute the answer from the saved tour. The Going Offline track scores measured improvement over the base model on held-out sentences, so task, data, training runs and evaluation have to be reproducible and rule-compliant.

## What Changes

- Command task definition
- Seed data from an open-weight model
- Distil training runs
- Held-out evaluation and metrics
- Phone runtime limits

## Impact

Lane C. Delivery target Demo. Dependencies: None for the tooling; field-companion integrates the command schema, grammar and trained model. Adds tools/companion-training outside the npm workspaces.
