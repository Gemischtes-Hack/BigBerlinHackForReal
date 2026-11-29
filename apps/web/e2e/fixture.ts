/** The shared example as the tests expect it, read through the same code path as the app. */
import * as format from '../src/tour/format.ts';
import { momentAt } from '../src/tour/geometry.ts';
import type { Stage, Tour } from '../src/tour/model.ts';
import { loadExampleTour } from '../src/tour/source.ts';
import { WHILE_VALID } from './support.ts';

const loaded = loadExampleTour('shared', WHILE_VALID);
if (!loaded.ok) throw new Error(loaded.problem.explanation);
export const tour: Tour = loaded.tour;

const stageWhere = (test: (stage: Stage) => boolean, what: string) => {
  const index = tour.stages.findIndex(test);
  if (index < 0) throw new Error(`The shared example has no stage with ${what}`);
  return { index, stage: tour.stages[index]! };
};

/** The stage carrying the timed icing hazard. */
export const icy = stageWhere((stage) => stage.hazards.some((h) => h.category === 'icing'), 'an icing hazard');
export const icing = icy.stage.hazards.find((h) => h.category === 'icing')!;
/** The stage whose weather source has no coverage. */
export const unchecked = stageWhere((stage) => stage.profile.every((s) => s.weather.values === null), 'missing weather');
export const first = tour.stages[0]!;

/** What the fixture says about a place, formatted the way the client shows it. */
export function expectedAt(stage: Stage, distanceM: number) {
  const moment = momentAt(stage, distanceM);
  const weather = moment.weather.values;
  if (!weather) throw new Error('Expected weather values at this place');
  return {
    distance: format.kmPoint(distanceM),
    time: `${format.clock(moment.at, tour.timeZone)} local time on the route, ${format.zoneName(moment.at, tour.timeZone)}`,
    elevation: format.metres(moment.elevationM),
    temperature: format.temperature(weather.temperatureC),
    wind: `${format.speed(weather.windSpeedKmh)}${weather.windGustKmh !== null ? `, gusts ${format.speed(weather.windGustKmh)}` : ''}`,
    precipitation: format.precipitation(weather.precipitationMmPerH),
    'freezing-level': weather.freezingLevelM !== null ? format.metres(weather.freezingLevelM) : format.NOT_CHECKED,
  };
}
