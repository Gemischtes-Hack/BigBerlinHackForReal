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
  assert.match(hut.lines[0] ?? '', /^Hütte Schwarzsee \(Beispiel\): [\d,]+ km, in 3 h 4\d min, gegen 12:4\d/);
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

test("a stop's stored timetable is named in finds and in ways down that end there", () => {
  const day = {
    count: 32,
    first: '06:39',
    last: '22:16',
    directions: [
      { to: 'Chur', count: 16, first: '06:39', last: '20:47', typicalIntervalMin: 60 },
      { to: 'St. Moritz', count: 16, first: '07:16', last: '22:16', typicalIntervalMin: 60 },
    ],
  };
  const withTrains = {
    ...document,
    places: [
      ...document.places,
      {
        id: 'place-station-zmutt',
        kind: 'transit_stop',
        label: 'Zmutt',
        stageId: 'stage-2',
        distanceM: 1320,
        offRouteM: 900,
        position: [7.717, 46.008],
        availability: 'available',
        detail: null,
        evidenceId: 'ev-places',
        timetable: { days: { '2026-10-09': day } },
      },
    ],
  };
  const read = readStored({ document: withTrains, savedAt: '2026-10-09T20:00:00Z' });
  const more = read.state === 'ready' ? read.extras : extras;
  const en = { ...situation, lang: 'en' as const };
  const down = answer({ befehl: 'abstieg', grund: null, art: 'sanft' }, exampleTour, en, more);
  assert.ok(
    down.lines.some((line) => /From Zmutt: about hourly, last at 22:16 towards St\. Moritz \(timetable of 09\.10\.\)/.test(line)),
    down.lines.join('\n'),
  );
  const stop = answer({ befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, exampleTour, situation, more);
  assert.ok(stop.lines.some((line) => /^Ab Zmutt: etwa stündlich, letzte um 22:16 Richtung St\. Moritz/.test(line)), stop.lines.join('\n'));
});

test('springs and inns stored as places answer like food stops, a duplicate once', () => {
  const spring = {
    id: 'place-water-zmutt',
    kind: 'water',
    label: 'Quelle Zmutt (Beispiel)',
    stageId: 'stage-2',
    distanceM: 1000,
    offRouteM: 40,
    position: [7.719, 46.0],
    availability: 'unknown',
    detail: null,
    evidenceId: 'ev-places',
  };
  const read = readStored({ document: { ...document, places: [...document.places, spring, { ...spring, id: 'place-water-zmutt-2' }] }, savedAt: '2026-10-09T20:00:00Z' });
  const more = read.state === 'ready' ? read.extras : extras;
  const water = answer({ befehl: 'finde', was: 'wasser', richtung: 'egal' }, exampleTour, situation, more);
  assert.equal(water.lines.filter((line) => line.startsWith('Quelle Zmutt')).length, 1, water.lines.join('\n'));
  assert.ok(water.focus?.pins.some((pin) => pin.label === 'Quelle Zmutt (Beispiel)'));
});

test('the top on the way is the next saved pass, by name, with arrival and daylight', () => {
  const pass = {
    id: 'place-pass-furi',
    kind: 'pass',
    label: 'Furgg (Beispiel)',
    stageId: 'stage-2',
    distanceM: 800,
    offRouteM: 20,
    position: [7.72, 46.0],
    availability: 'unknown',
    detail: null,
    evidenceId: 'ev-places',
    elevationM: 2010,
  };
  const read = readStored({ document: { ...document, places: [...document.places, pass] }, savedAt: '2026-10-09T20:00:00Z' });
  const more = read.state === 'ready' ? read.extras : extras;
  const top = answer({ befehl: 'ankunft', ziel: 'hoechster_punkt' }, exampleTour, situation, more);
  assert.match(top.lines[0] ?? '', /^Furgg \(Beispiel\) \(2010 m, km \d/);
  assert.ok(top.focus?.pins.some((pin) => pin.kind === 'target'));
  const water = answer({ befehl: 'finde', was: 'wasser', richtung: 'egal' }, exampleTour, situation, more);
  assert.ok(!water.lines.join(' ').includes('Furgg'));
});

test("a hut's winter room is named with its source state, unconfirmed when only secondary sources know it", () => {
  const hut = document.places.find((place) => place.id === 'place-hut-schwarzsee')!;
  const withRoom = { ...hut, availability: 'unavailable', winterRoom: { status: 'unknown', places: 20, confirmed: false } };
  const read = readStored({
    document: { ...document, places: [...document.places.filter((place) => place !== hut), withRoom] },
    savedAt: '2026-10-09T20:00:00Z',
  });
  const more = read.state === 'ready' ? read.extras : extras;
  const en = { ...situation, lang: 'en' as const };
  const next = answer({ befehl: 'ankunft', ziel: 'huette' }, exampleTour, en, more);
  assert.match(next.lines[1] ?? '', /^Hütte Schwarzsee \(Beispiel\): closed\./);
  assert.equal(next.lines[2], 'Winter room (20 places): only mentioned in secondary sources, not confirmed.');
  const find = answer({ befehl: 'finde', was: 'huette', richtung: 'egal' }, exampleTour, en, more);
  assert.ok(find.lines.includes('Winter room (20 places): only mentioned in secondary sources, not confirmed.'));
});

test('a way down that reaches its stop after the last departure says so', () => {
  const late = {
    id: 'place-station-zmutt-late',
    kind: 'transit_stop',
    label: 'Zmutt',
    stageId: 'stage-2',
    distanceM: 1320,
    offRouteM: 900,
    position: [7.717, 46.008],
    availability: 'available',
    detail: null,
    evidenceId: 'ev-places',
    timetable: {
      days: {
        '2026-10-10': {
          count: 3,
          first: '06:00',
          last: '08:00',
          directions: [{ to: 'Zermatt', count: 3, first: '06:00', last: '08:00', typicalIntervalMin: 60 }],
        },
      },
    },
  };
  const read = readStored({ document: { ...document, places: [...document.places, late] }, savedAt: '2026-10-09T20:00:00Z' });
  const more = read.state === 'ready' ? read.extras : extras;
  const down = answer({ befehl: 'abstieg', grund: null, art: 'sanft' }, exampleTour, { ...situation, lang: 'en' }, more);
  assert.ok(down.lines.some((line) => /Note: arriving \d\d:\d\d, after the last departure \(08:00\)\./.test(line)), down.lines.join('\n'));
});
