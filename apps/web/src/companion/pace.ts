// The hiker's pace for the companion's times, from what their profile states:
// "mit Kindern" or "Gemütlich" map to the app's own pace classes (the forecast's
// PACE_FACTORS). Anything else, or no profile, keeps the planned times; a faster
// pace is never assumed.
import { PACE_FACTORS } from '@wander/forecast';
import type { Profile } from '@wander/supplies';

export type CompanionPace = { factor: number; kind: 'leisurely' | 'child' };

export function paceFromProfile(profile: Profile | null | undefined): CompanionPace | null {
  if (profile?.withKids === 'yes') return { factor: PACE_FACTORS.child, kind: 'child' };
  if (profile?.fitness === 'easy') return { factor: PACE_FACTORS.leisurely, kind: 'leisurely' };
  return null;
}

const KEY = 'wander.companionPace';

/** The last pace read from the profile, so it holds without network too. */
export function storedPace(): CompanionPace | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const pace = JSON.parse(raw) as CompanionPace;
    return (pace.kind === 'leisurely' || pace.kind === 'child') && pace.factor > 0 ? pace : null;
  } catch {
    return null;
  }
}

export function rememberPace(pace: CompanionPace | null): void {
  try {
    if (pace) window.localStorage.setItem(KEY, JSON.stringify(pace));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage can be blocked; the pace then holds for this visit */
  }
}
