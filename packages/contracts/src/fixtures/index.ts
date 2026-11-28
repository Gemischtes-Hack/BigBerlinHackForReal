import type { Tour } from '../tour.ts';
import { buildExampleTour, buildIncompatibleTour } from './zermatt-schwarzsee.ts';

export { buildExampleTour, buildIncompatibleTour } from './zermatt-schwarzsee.ts';
export type { ExampleOptions } from './zermatt-schwarzsee.ts';

/**
 * The shared example: Zermatt → Schwarzsee with weather missing on stage 3 and
 * one source unreachable. `parseTour` reports it as "partial".
 */
export const exampleTour: Tour = buildExampleTour();

/** The same tour with every source answering. `parseTour` reports it as "complete". */
export const completeExampleTour: Tour = buildExampleTour({ complete: true });

/** A future major version. `parseTour` reports it as "incompatible". */
export const incompatibleExampleTour: Record<string, unknown> = buildIncompatibleTour();
