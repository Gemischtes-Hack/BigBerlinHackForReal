import type { Tour } from './model.ts';
import { buildStandInTour } from './standin.ts';

/**
 * The example tour the workspace opens without keys or a server.
 *
 * Integration point with tour-contract: when `@wander/contracts` publishes
 * its versioned example, validate it here and map it to `Tour`. No other
 * module in the web client should import the contract shape directly.
 */
export function loadExampleTour(): Tour {
  return buildStandInTour();
}
