import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { answer, readStored, type Answer, type Situation } from '../../src/companion/index.ts';

// The example tour with the fields proposed for contract 1.1, as a stored document.
const document = {
  ...exampleTour,
  places: [
    {
      id: 'place-lift-furi',
      kind: 'transit_stop',
      label: 'Seilbahn Furi (Beispiel)',
      stageId: 'stage-1',
      distanceM: 3003,
      offRouteM: 120,
      position: [7.7312, 46.0021],
      availability: 'unknown',
      detail: 'Fahrplan nicht geprüft.',
      evidenceId: 'ev-places',
    },
    {
      id: 'place-wc-furi',
      kind: 'toilet',
      label: 'WC Furi (Beispiel)',
      stageId: 'stage-1',
      distanceM: 2990,
      offRouteM: 0,
      position: [7.7301, 46.0016],
      availability: 'available',
      detail: null,
      evidenceId: 'ev-places',
    },
    {
      id: 'place-hut-schwarzsee',
      kind: 'hut',
      label: 'Hütte Schwarzsee (Beispiel)',
      stageId: 'stage-3',
      distanceM: 2468,
      offRouteM: 40,
      position: [7.7098, 45.9918],
      availability: 'unknown',
      detail: null,
      evidenceId: 'ev-places',
    },
    { id: 'place-broken', kind: 'hut', label: 'Falsch', stageId: 'stage-9', distanceM: 1 },
  ],
  exits: [
    {
      id: 'exit-zmutt',
      label: 'Abstieg nach Zmutt (Beispiel)',
      stageId: 'stage-2',
      distanceM: 1320,
      to: { name: 'Zmutt', position: [7.717, 46.008], elevationM: 1936 },
      geometry: {
        type: 'LineString',
        coordinates: [
          [7.7214, 45.9982],
          [7.717, 46.008],
        ],
      },
      lengthM: 2800,
      ascentM: 20,
      descentM: 310,
      durationMin: 55,
      evidenceId: 'ev-route',
    },
  ],
};

const stored = readStored({ document, savedAt: '2026-10-09T20:00:00Z' });
assert.equal(stored.state, 'ready');
const extras = stored.state === 'ready' ? stored.extras : { places: [], exits: [] };
const situation: Situation = { now: '2026-10-10T07:00:00Z', location: null };
const text = (result: Answer): string => [result.title, ...result.lines, ...result.gaps].join('\n');

test('proposed places and exits are read entry by entry, invalid ones skipped', () => {
  assert.deepEqual(
    extras.places.map((place) => place.id),
    ['place-lift-furi', 'place-wc-furi', 'place-hut-schwarzsee'],
  );
  assert.deepEqual(
    extras.exits.map((exit) => exit.id),
    ['exit-zmutt'],
  );
  const plain = readStored({ document: exampleTour, savedAt: situation.now });
  assert.deepEqual(plain.state === 'ready' ? plain.extras : null, { places: [], exits: [] });
});

test('stored stops, toilets and huts are found with their distance off the route', () => {
  const stop = answer({ befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, exampleTour, situation, extras);
  assert.match(
    stop.lines[0] ?? '',
    /^Seilbahn Furi \(Beispiel\): auf der Route 500 m voraus \(etwa 25 min\), dann 120 m abseits/,
  );
  assert.match(text(stop), /Stand der Karte beim Speichern/);
  assert.match(
    answer({ befehl: 'finde', was: 'wc', richtung: 'egal' }, exampleTour, situation, extras).lines[0] ?? '',
    /^WC Furi/,
  );
  const hut = answer({ befehl: 'ankunft', ziel: 'huette' }, exampleTour, situation, extras);
  assert.match(hut.lines[0] ?? '', /^Hütte Schwarzsee \(Beispiel\): in 3 h 4\d min, gegen 12:4\d/);
  const shelter = answer({ befehl: 'finde', was: 'unterstand', richtung: 'egal' }, exampleTour, situation, extras);
  assert.match(shelter.lines[0] ?? '', /Unterstände sind in dieser Tour nicht gespeichert/);
});

test('a measured way down joins the ways off the route', () => {
  const down = answer({ befehl: 'abstieg', grund: null, art: 'sanft' }, exampleTour, situation, extras);
  assert.ok(
    down.lines.some((line) => /Abstieg nach Zmutt \(Beispiel\): 4,6 km/.test(line)),
    down.lines.join('\n'),
  );
  assert.match(text(down), /Abstiege wurden beim Planen gemessen/);
  assert.doesNotMatch(text(down), /Abstiege abseits der Route sind nicht gespeichert/);
});
