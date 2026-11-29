import { describe, expect, it } from 'vitest';
import { paceFromProfile } from './pace.ts';

describe('pace from the profile', () => {
  it('takes only what the profile states, as the app pace classes', () => {
    expect(paceFromProfile({ withKids: 'yes', fitness: 'strong' })).toEqual({ factor: 1.5, kind: 'child' });
    expect(paceFromProfile({ fitness: 'easy' })).toEqual({ factor: 1.25, kind: 'leisurely' });
  });

  it('never assumes one: no profile, medium or strong keep the planned times', () => {
    expect(paceFromProfile(null)).toBeNull();
    expect(paceFromProfile({})).toBeNull();
    expect(paceFromProfile({ fitness: 'medium' })).toBeNull();
    expect(paceFromProfile({ fitness: 'strong', withKids: 'no' })).toBeNull();
  });
});
