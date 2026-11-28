import { describe, expect, it } from 'vitest';
import { buildStandInTour } from '../tour/standin.ts';
import { initialSelection, reduceSelection, selectedMoment, stageOf, type Selection, type SelectionAction } from './selection.ts';

const tour = buildStandInTour();
const run = (actions: SelectionAction[], from: Selection = initialSelection(tour)) =>
  actions.reduce((state, action) => reduceSelection(tour, state, action), from);

describe('selection', () => {
  it('opens on the first stage with nothing selected', () => {
    expect(initialSelection(tour)).toEqual({ stageId: 'stage-1', distanceM: null, hazardId: null, playing: false });
  });

  it('selecting a hazard moves to the start of its interval', () => {
    const state = run([{ type: 'hazard', hazardId: 'stage-1-snow-slope' }]);
    expect(state).toMatchObject({ hazardId: 'stage-1-snow-slope', distanceM: 2600 });
  });

  it('selecting a hazard keeps a place already inside its interval', () => {
    const state = run([
      { type: 'scrub', distanceM: 3200 },
      { type: 'hazard', hazardId: 'stage-1-icing' },
    ]);
    expect(state).toMatchObject({ hazardId: 'stage-1-icing', distanceM: 3200 });
  });

  it('selecting the same hazard again releases it and keeps the place', () => {
    const state = run([
      { type: 'hazard', hazardId: 'stage-1-icing' },
      { type: 'hazard', hazardId: 'stage-1-icing' },
    ]);
    expect(state).toMatchObject({ hazardId: null, distanceM: 0 });
  });

  it('scrubbing inside the selected interval keeps it, leaving drops it', () => {
    const inside = run([
      { type: 'hazard', hazardId: 'stage-1-icing' },
      { type: 'scrub', distanceM: 1200 },
    ]);
    expect(inside.hazardId).toBe('stage-1-icing');
    expect(reduceSelection(tour, inside, { type: 'scrub', distanceM: 5000 }).hazardId).toBeNull();
  });

  it('a tap on the route selects the place and the most severe interval there', () => {
    expect(run([{ type: 'tap', distanceM: 5000 }])).toMatchObject({ distanceM: 5000, hazardId: 'stage-1-wind-chill' });
    expect(run([{ type: 'tap', distanceM: 3000 }]).hazardId).toBe('stage-1-icing');
  });

  it('a tap keeps the selected interval when it still contains the place', () => {
    const state = run([
      { type: 'hazard', hazardId: 'stage-1-steep' },
      { type: 'tap', distanceM: 3000 },
    ]);
    expect(state).toMatchObject({ hazardId: 'stage-1-steep', distanceM: 3000 });
  });

  it('clamps distances to the stage', () => {
    const stage = stageOf(tour, initialSelection(tour));
    expect(run([{ type: 'scrub', distanceM: 1e9 }]).distanceM).toBe(stage.distanceM);
    expect(run([{ type: 'scrub', distanceM: -5 }]).distanceM).toBe(0);
  });

  it('changing stage resets the place, ignoring unknown stages', () => {
    const scrubbed = run([{ type: 'scrub', distanceM: 3200 }]);
    expect(reduceSelection(tour, scrubbed, { type: 'stage', stageId: 'stage-2' })).toEqual({
      stageId: 'stage-2',
      distanceM: null,
      hazardId: null,
      playing: false,
    });
    expect(reduceSelection(tour, scrubbed, { type: 'stage', stageId: 'nope' })).toBe(scrubbed);
  });

  it('playback starts at the beginning, advances by ticks and stops on scrub', () => {
    const playing = run([{ type: 'play' }]);
    expect(playing).toMatchObject({ playing: true, distanceM: 0 });
    const moved = reduceSelection(tour, playing, { type: 'tick', distanceM: 800 });
    expect(moved).toMatchObject({ playing: true, distanceM: 800 });
    expect(reduceSelection(tour, moved, { type: 'scrub', distanceM: 900 }).playing).toBe(false);
  });

  it('ignores ticks while paused and restarts from the end', () => {
    const paused = run([{ type: 'scrub', distanceM: 100 }]);
    expect(reduceSelection(tour, paused, { type: 'tick', distanceM: 800 })).toBe(paused);
    const stage = stageOf(tour, paused);
    expect(run([{ type: 'scrub', distanceM: stage.distanceM }, { type: 'play' }])).toMatchObject({ playing: true, distanceM: 0 });
  });
});

describe('selectedMoment', () => {
  it('is null until a place is selected', () => {
    const state = initialSelection(tour);
    expect(selectedMoment(stageOf(tour, state), state)).toBeNull();
  });

  it('derives time, weather and hazards from the one distance', () => {
    const state = run([{ type: 'scrub', distanceM: 3200 }]);
    const moment = selectedMoment(stageOf(tour, state), state)!;
    expect(moment.distanceM).toBe(3200);
    expect(moment.time).toBe(stageOf(tour, state).profile.find((s) => s.distanceM === 3200)!.time);
    expect(moment.weather).not.toBeNull();
    expect(moment.hazards.map((h) => h.id)).toEqual(['stage-1-icing', 'stage-1-snow-slope', 'stage-1-steep']);
  });

  it('keeps weather unknown on a stage without weather evidence', () => {
    const state = run([{ type: 'stage', stageId: 'stage-2' }, { type: 'scrub', distanceM: 1000 }]);
    expect(selectedMoment(stageOf(tour, state), state)!.weather).toBeNull();
  });
});
