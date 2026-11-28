// The Kesch-Trek example as the companion reads it. Pure, so tests use it too.

interface KeschPlace {
  kind?: string;
  label?: string;
  winterRoom?: { exists?: unknown; places?: number | null; status?: string; confirmed?: boolean } | null;
  [key: string]: unknown;
}

export interface KeschDocument {
  title?: string;
  generatedAt: string;
  places?: KeschPlace[];
  prep?: {
    otherPlaces?: KeschPlace[];
    mobileCoverage?: { gaps4g?: { stageId: string; fromM: number; toM: number }[] };
  };
}

/**
 * The Kesch file keeps more than the 1.1 proposal reads: springs, inns and
 * passes under prep.otherPlaces, winter rooms as their own entries, coverage
 * gaps under prep.mobileCoverage. Handed over in the proposed shape.
 */
export function keschForCompanion(document: KeschDocument): KeschDocument & { coverageGaps: unknown[] } {
  const huts = (document.places ?? []).map((place): KeschPlace => {
    const room = place.winterRoom;
    if (place.kind !== 'hut' || !room) return place;
    const status = room.status === 'available' || room.status === 'unavailable' ? room.status : 'unknown';
    return { ...place, winterRoom: { status, places: room.places ?? null, confirmed: room.exists === true } };
  });
  // the hut carries its winter room; the separate entry would be a second hut
  const places = huts.filter((place) => !(place.kind === 'hut' && /^Winterraum /.test(place.label ?? '')));
  const extra = (document.prep?.otherPlaces ?? []).filter(
    (place) => place.kind === 'water' || place.kind === 'restaurant' || place.kind === 'pass',
  );
  const coverageGaps = (document.prep?.mobileCoverage?.gaps4g ?? []).map((gap) => ({
    stageId: gap.stageId,
    fromM: gap.fromM,
    toM: gap.toM,
    evidenceId: 'ev-coverage',
  }));
  return { ...document, places: [...places, ...extra], coverageGaps };
}
