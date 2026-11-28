import { describe, expect, it } from 'vitest';
import { example, exampleWithPois, overlapping } from '../tour/testing.ts';
import { initialSelection, reduceSelection, selectedMoment, stageOf, type Selection, type SelectionAction } from './selection.ts';

const tour = overlapping();
const run = (actions: SelectionAction[], from: Selection = initialSelection(tour)) =>
  actions.reduce((state, action) => reduceSelection(tour, state, action), from);

describe('selection', () => {
  it('opens on the first stage with nothing selected', () => {
    expect(initialSelection(tour)).toEqual({ stageId: 'stage-1', distanceM: null, hazardId: null, playing: false });
  });

  it('selecting a hazard moves to the start of its interval', () => {
    expect(run([{ type: 'hazard', hazardId: 'snow' }])).toMatchObject({ hazardId: 'snow', distanceM: 1300 });
  });

  it('selecting a hazard keeps a place already inside its interval', () => {
    const state = run([
      { type: 'scrub', distanceM: 1500 },
      { type: 'hazard', hazardId: 'ice' },
    ]);
    expect(state).toMatchObject({ hazardId: 'ice', distanceM: 1500 });
  });

  it('selecting the same hazard again releases it and keeps the place', () => {
    const state = run([
      { type: 'hazard', hazardId: 'ice' },
      { type: 'hazard', hazardId: 'ice' },
    ]);
    expect(state).toMatchObject({ hazardId: null, distanceM: 0 });
  });

  it('scrubbing inside the selected interval keeps it, leaving drops it', () => {
    const inside = run([
      { type: 'hazard', hazardId: 'ice' },
      { type: 'scrub', distanceM: 600 },
    ]);
    expect(inside.hazardId).toBe('ice');
    expect(reduceSelection(tour, inside, { type: 'scrub', distanceM: 2500 }).hazardId).toBeNull();
  });

  it('a tap on the route selects the place and the most severe interval there', () => {
    expect(run([{ type: 'tap', distanceM: 2500 }])).toMatchObject({ distanceM: 2500, hazardId: 'cold' });
    expect(run([{ type: 'tap', distanceM: 1500 }]).hazardId).toBe('ice');
  });

  it('a tap keeps the selected interval when it still contains the place', () => {
    const state = run([
      { type: 'hazard', hazardId: 'steep' },
      { type: 'tap', distanceM: 1500 },
    ]);
    expect(state).toMatchObject({ hazardId: 'steep', distanceM: 1500 });
  });

  it('clamps distances to the stage', () => {
    const stage = stageOf(tour, initialSelection(tour));
    expect(run([{ type: 'scrub', distanceM: 1e9 }]).distanceM).toBe(stage.distanceM);
    expect(run([{ type: 'scrub', distanceM: -5 }]).distanceM).toBe(0);
  });

  it('changing stage resets the place, ignoring unknown stages', () => {
    const scrubbed = run([{ type: 'scrub', distanceM: 1500 }]);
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
    const state = run([{ type: 'scrub', distanceM: 1500 }]);
    const stage = stageOf(tour, state);
    const moment = selectedMoment(stage, state)!;
    const sample = stage.profile.find((s) => s.distanceM === 1500)!;
    expect(moment).toMatchObject({ distanceM: 1500, at: sample.at, weather: sample.weather });
    expect(moment.hazards.map((h) => h.id)).toEqual(['ice', 'snow', 'steep']);
  });

  it('keeps weather unknown on the stage the source does not cover', () => {
    const shared = example();
    const state = reduceSelection(shared, reduceSelection(shared, initialSelection(shared), { type: 'stage', stageId: 'stage-3' }), {
      type: 'scrub',
      distanceM: 1000,
    });
    expect(selectedMoment(stageOf(shared, state), state)!.weather.values).toBeNull();
  });

  it('selecting a place moves to its route point, a second press or a scrub closes it', () => {
    const tour = exampleWithPois();
    const start = initialSelection(tour);
    const chosen = reduceSelection(tour, start, { type: 'poi', poiId: 'poi-a' });
    expect(chosen).toMatchObject({ poiId: 'poi-a', distanceM: 2400, hazardId: null });
    expect(reduceSelection(tour, chosen, { type: 'poi', poiId: 'poi-a' }).poiId).toBeUndefined();
    expect(reduceSelection(tour, chosen, { type: 'scrub', distanceM: 100 }).poiId).toBeUndefined();
    expect(reduceSelection(tour, start, { type: 'poi', poiId: 'unknown' })).toBe(start);
  });
});
