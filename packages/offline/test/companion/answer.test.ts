import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Tour } from '@wander/contracts';
import {
  answer,
  commandLines,
  parseCommand,
  ruleParser,
  type Answer,
  type Command,
  type Situation,
} from '../../src/companion/index.ts';

// 09:00 in Zermatt on the tour day; the plan has the walker on stage 1
const onTourDay = '2026-10-10T07:00:00Z';
const noGps: Situation = { now: onTourDay, location: null };
// 09:45, at a sample on stage 2 just past Furi
const furi = exampleTour.stages[1]?.profile[3]?.position;
assert.ok(furi);
const atFuri: Situation = {
  now: '2026-10-10T07:45:00Z',
  location: { position: furi, accuracyM: 8, measuredAt: '2026-10-10T07:44:30Z' },
};

const text = (result: Answer): string => [result.title, ...result.lines, ...result.gaps].join('\n');
const ask = (sentence: string, situation: Situation = noGps, tour: Tour | null = exampleTour): Answer =>
  answer(ruleParser(sentence), tour, situation);
const ids = (result: Answer): string[] => result.sources.map((source) => source.evidenceId);
const every = (): Command[] => commandLines().map((line) => parseCommand(line.replace('#', '40')) as Command);

test('Wie weit noch cites the route and says the position is the planned one', () => {
  const result = ask('Wie weit noch?');
  assert.equal(result.command, 'rest');
  assert.match(text(result), /Noch 4,3 km bis Schwarzsee/);
  assert.match(text(result), /Kein GPS-Standort: gerechnet mit der Stelle, an der ihr laut Plan jetzt wärt/);
  assert.deepEqual(ids(result), ['ev-route']);
  assert.equal(result.savedAt, exampleTour.generatedAt);
  assert.deepEqual(
    { ...result.sources[0], label: undefined },
    {
      evidenceId: 'ev-route',
      label: undefined,
      status: 'ok',
      statusLabel: 'geprüft',
      synthetic: true,
      checkedAt: exampleTour.evidence.find((entry) => entry.id === 'ev-route')?.checkedAt,
      issuedAt: '2026-10-01T00:00:00Z',
      validUntil: null,
    },
  );
  assert.match(text(ask('Wie weit noch?', atFuri)), /Noch 3,5 km bis Schwarzsee/);
});

test('Wo ist Wasser names the stored fountain, its source and what is not known', () => {
  const result = ask('Wo ist Wasser?');
  assert.equal(result.command, 'finde');
  assert.match(result.lines[0] ?? '', /^Brunnen Furi \(Beispiel\): auf der Route 500 m voraus/);
  assert.match(text(result), /Laut Plan dabei: Wasser 1,5 l/);
  assert.match(text(result), /ob es trinkbar ist, ist nicht bekannt/);
  assert.deepEqual(ids(result), ['ev-places']);
  assert.match(text(ask('Gibt es hinter uns Wasser?')), /Keine Wasserstellen auf dem Weg hinter euch gespeichert/);
});

test('Schaff ich es vor Dunkelheit compares arrival with the stored sunset', () => {
  const result = ask('Schaff ich es vor Dunkelheit?');
  assert.equal(result.command, 'tageslicht');
  assert.match(text(result), /gegen 12:43 in Schwarzsee/);
  assert.match(text(result), /Sonnenuntergang 18:53, also 6 h 10 min Reserve/);
  assert.match(text(result), /Sonnenzeiten für den 10\.10\.2026 aus der Tour/);
  assert.match(text(result), /Kein GPS-Standort/);
  assert.ok(ids(result).includes('ev-daylight'));
});

test('missing daylight is computed on the device and labelled, another day is named', () => {
  const noDaylight = { ...exampleTour, daylight: [] };
  const result = ask('Schaff ich es vor Dunkelheit?', noGps, noDaylight);
  assert.match(text(result), /Für den 10\.10\.2026 sind keine Sonnenzeiten gespeichert; auf dem Gerät berechnet/);
  assert.ok(!ids(result).includes('ev-daylight'));
  const today = ask('Wann wird es dunkel?', { now: '2026-11-28T13:00:00Z', location: null });
  assert.match(text(today), /für den 10\.10\.2026 geplant, heute ist der 28\.11\.2026/);
  assert.match(text(today), /Für den 28\.11\.2026 sind keine Sonnenzeiten gespeichert/);
});

test('an emergency with location denied keeps the call and says the position is unavailable', () => {
  for (const tour of [exampleTour, null]) {
    const result = ask(
      'Mein Freund ist gestürzt und blutet',
      { now: onTourDay, location: null, locationStatus: 'denied' },
      tour,
    );
    assert.equal(result.command, 'notfall');
    assert.ok(result.emergency);
    assert.equal(result.emergency.position, null);
    assert.match(result.emergency.positionNote, /Standort nicht verfügbar: Zugriff auf den Standort ist nicht erlaubt/);
    assert.deepEqual(
      result.emergency.numbers.map((entry) => entry.href),
      ['tel:112', 'tel:1414', 'tel:140'],
    );
    assert.match(result.lines[0] ?? '', /Ruf jetzt 112 an/);
  }
});

test('an emergency shows only the measured position, with accuracy and age', () => {
  const result = answer({ befehl: 'notfall' }, exampleTour, { ...atFuri, now: '2026-10-10T07:47:00Z' });
  assert.equal(result.emergency?.position?.coords, `${furi[1].toFixed(5)}, ${furi[0].toFixed(5)}`);
  assert.equal(result.emergency?.position?.accuracyM, 8);
  assert.match(result.emergency?.positionNote ?? '', /auf etwa 8 m genau, vor 3 min gemessen/);
});

test('weather reports the model, missing stretches and staleness after the valid interval', () => {
  const later = ask('Wie wird das Wetter?', noGps);
  assert.match(text(later), /Von km 4,3 bis 6,8 ist das Wetter nicht geprüft/);
  assert.match(text(later), /Beispielmodell A, ausgegeben 09\.10\., 17:00, gültig bis 11\.10\., 02:00: geprüft/);
  assert.match(text(later), /Beispielmodell B: nicht geprüft\. Die Quelle war beim Abruf nicht erreichbar/);
  const top = answer({ befehl: 'wetter', wann: 'hoechster_punkt' }, exampleTour, noGps);
  assert.match(top.lines[0] ?? '', /nicht geprüft/);
  const reopened = answer({ befehl: 'wetter', wann: 'jetzt' }, exampleTour, {
    now: '2026-10-12T07:00:00Z',
    location: null,
  });
  assert.match(text(reopened), /: veraltet\./);
  assert.equal(reopened.sources.find((source) => source.evidenceId === 'ev-weather-a')?.status, 'stale');
});

test('saved hazards ahead and unassessed stretches are listed, never judged', () => {
  const result = answer({ befehl: 'stellen' }, exampleTour, noGps);
  assert.deepEqual(result.lines, [
    'km 3,5–4 (Furi → Hermetje): Vereisung im Schatten (Vorsicht, bis 10:00)',
    'km 5,8–6,2 (Hermetje → Schwarzsee): Ausgesetzte Passage (Gefahr)',
  ]);
  assert.match(text(result), /Hermetje → Schwarzsee: Sturm, Gewitter.* nicht beurteilt/);
  const judged = ask('Ist der Weg sicher?');
  assert.equal(judged.title, 'Das beurteile ich nicht');
});

test('places the contract does not hold read as not saved', () => {
  for (const sentence of ['Wo ist die nächste Hütte?', 'Wo ist die nächste Bushaltestelle?', 'Gibt es ein Klo?']) {
    const result = ask(sentence);
    assert.match(result.lines[0] ?? '', /sind in dieser Tour nicht gespeichert/, sentence);
    assert.ok(result.gaps.includes('Das heißt nicht, dass es keine gibt.'));
  }
});

test('a fix far from the tour and a kilometre set by hand are both explained', () => {
  const berlin: Situation = {
    now: onTourDay,
    location: { position: [13.4, 52.52], accuracyM: 20, measuredAt: onTourDay },
  };
  const far = answer({ befehl: 'rest', was: 'strecke' }, exampleTour, berlin);
  assert.match(far.gaps[0] ?? '', /^Du bist nicht auf dieser Tour/);
  assert.match(far.lines[0] ?? '', /Noch 6,8 km/);
  const manual = answer({ befehl: 'rest', was: 'strecke' }, exampleTour, { ...berlin, manualKm: 5 });
  assert.match(text(manual), /Standort von Hand gesetzt: km 5/);
  assert.match(manual.lines[0] ?? '', /Noch 1,8 km/);
});

test('a demo position along the stage says so and never shows the far fix', () => {
  const berlin = { position: [13.4, 52.52] as [number, number], accuracyM: 20, measuredAt: onTourDay };
  const demo: Situation = { now: onTourDay, location: null, deviceLocation: berlin, demoPosition: { awayM: 688_000 } };
  const far = answer({ befehl: 'rest', was: 'strecke' }, exampleTour, demo);
  assert.match(text(far), /Demo-Position: Du bist nicht auf dieser Route \(688 km entfernt\)/);
  assert.doesNotMatch(text(far), /Kein GPS-Standort|nicht auf dieser Tour/);
  const where = answer({ befehl: 'position', was: 'ort' }, exampleTour, { ...demo, lang: 'en' });
  assert.match(text(where), /Demo position: you are not on this route/);
  assert.doesNotMatch(text(where), /52\.52|13\.4|crow flies/);
});

test('turning back and ways down use the stored schedule and say what is estimated', () => {
  const back = answer({ befehl: 'umkehr' }, exampleTour, atFuri);
  assert.match(back.lines[0] ?? '', /^Zurück nach Zermatt: 3,3 km/);
  assert.match(text(back), /Rückweg mit der geplanten Zeit des Hinwegs gerechnet/);
  const down = answer({ befehl: 'abstieg', grund: 'schmerz', art: 'kurz' }, exampleTour, atFuri);
  assert.match(text(down), /Abstiege abseits der Route sind nicht gespeichert/);
  assert.match(text(down), /Wenn jemand nicht mehr gehen kann: Notruf 112/);
});

test('every command answers in German and English and never calls anything safe', () => {
  for (const lang of ['de', 'en'] as const) {
    for (const situation of [noGps, atFuri]) {
      for (const command of every()) {
        const result = answer(command, exampleTour, { ...situation, lang });
        assert.ok(result.title && result.lines.length > 0, `${lang} ${JSON.stringify(command)}`);
        assert.doesNotMatch(text(result), /\bsicher\b|\bsafe\b/i, `${lang} ${JSON.stringify(command)}`);
        assert.ok(
          result.gaps.includes(
            lang === 'de'
              ? 'Beispieldaten, erfunden und nicht zur Navigation geeignet.'
              : 'Example data, invented and not for navigation.',
          ) ||
            command.befehl === 'notfall' ||
            command.befehl === 'unklar',
        );
      }
    }
  }
});

test('English answers', () => {
  const en: Situation = { ...noGps, lang: 'en' };
  assert.match(text(answer({ befehl: 'rest', was: 'strecke' }, exampleTour, en)), /4\.3 km left to Schwarzsee/);
  assert.match(
    text(answer({ befehl: 'tageslicht', frage: 'ankunft' }, exampleTour, en)),
    /Sunset 18:53, so 6 h 10 min to spare/,
  );
  assert.match(text(answer({ befehl: 'unklar', grund: 'beurteilung' }, exampleTour, en)), /I don't judge that/);
  const help = answer({ befehl: 'notfall' }, null, { ...en, locationStatus: 'denied' });
  assert.match(help.lines[0] ?? '', /112 works across Europe/);
  assert.match(help.emergency?.positionNote ?? '', /Position unavailable/);
});

test('without a tour only the emergency, help and judgement paths answer', () => {
  assert.equal(answer({ befehl: 'rest', was: 'strecke' }, null, noGps).title, 'Keine Tour gespeichert');
  assert.ok(answer({ befehl: 'unklar', grund: 'unverstaendlich' }, null, noGps).emergency);
});

test('the focus lays out what each answer talks about for the map, never a verdict', () => {
  const left = ask('Wie weit noch?');
  assert.equal(left.focus?.stretches[0]?.kind, 'ahead');
  assert.ok((left.focus?.stretches[0]?.coordinates.length ?? 0) > 1);
  assert.ok((left.focus?.profile?.length ?? 0) > 1);
  assert.equal(left.focus?.here.measured, false);

  const dark = ask('Wann wird es dunkel?');
  assert.ok(dark.focus?.daylight?.sunsetMin);

  const water = ask('Wo ist Wasser?');
  assert.ok(water.focus?.pins.every((pin) => pin.kind === 'wasser'));

  const back = ask('Ich will umkehren', atFuri);
  assert.deepEqual(back.focus?.stretches.map((stretch) => stretch.kind), ['back']);
  assert.equal(back.focus?.here.measured, true);

  const spots = ask('Welche gefährlichen Stellen kommen noch?');
  assert.ok(spots.focus?.hazards.every((hazard) => hazard.coordinates.length > 0));
  assert.equal(ask('Notfall, jemand ist abgestürzt').focus, undefined);
});

test("the profile's pace stretches the walking times and says so; without one the plan stands", () => {
  const minutes = (result: Answer): number => {
    const match = /Etwa (?:(\d+) h)? ?(?:(\d+) min)?/.exec(text(result));
    assert.ok(match, text(result));
    return Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
  };
  const at = { ...atFuri, manualKm: 4 };
  const planned = ask('Wie weit noch?', at);
  const leisurely = ask('Wie weit noch?', { ...at, pace: { factor: 1.25, kind: 'leisurely' } });
  // walking time × 1.25; a planned break between stages of the day stays as long as it was
  assert.ok(minutes(leisurely) > minutes(planned) * 1.2 && minutes(leisurely) <= minutes(planned) * 1.25 + 1, `${minutes(planned)} → ${minutes(leisurely)}`);
  assert.match(text(leisurely), /Gerechnet mit deinem Tempo aus dem Profil \(gemütlich: Gehzeiten × 1,25\)/);
  assert.doesNotMatch(text(leisurely), /geplanten Tempo|gespeicherten Zeitplan/);
  assert.doesNotMatch(text(planned), /Profil/);
  // the arrival moves later by the same stretch
  const arrive = (result: Answer) => /gegen (\d\d):(\d\d)/.exec(text(result));
  const a = arrive(ask('Wann sind wir da?', at));
  const b = arrive(ask('Wann sind wir da?', { ...at, pace: { factor: 1.5, kind: 'child' } }));
  assert.ok(a && b);
  assert.ok(Number(b[1]) * 60 + Number(b[2]) > Number(a[1]) * 60 + Number(a[2]));
});

test('an English answer reads the stored German templates in English, names stay (QA-06)', async () => {
  const { storedInEnglish } = await import('../../src/companion/glossary.ts');
  assert.equal(storedInEnglish('Triebschnee, Lawinengefahr erheblich (Stufe 3) über 2400 m'), 'wind slab, avalanche danger considerable (level 3) above 2400 m');
  assert.equal(storedInEnglish('Gelände steiler als 35°'), 'terrain steeper than 35°');
  assert.equal(storedInEnglish('Abstieg ab Keschhütte nach Bergün/Bravuogn (Bahnhof) (geschätzt, nicht begangen)'), 'Way down from Keschhütte to Bergün/Bravuogn (Bahnhof) (estimated, not walked)');
  assert.equal(storedInEnglish('2. Über die Route zurück nach Chantsura'), '2. Back along the route to Chantsura');
  // a quotation stays verbatim
  assert.equal(storedInEnglish('SLF text (German): "Triebschnee beachten." © SLF'), 'SLF text (German): "Triebschnee beachten." © SLF');
  // unknown text stays as stored rather than being guessed
  assert.equal(storedInEnglish('Brunnen Furi (Beispiel)'), 'Brunnen Furi (Beispiel)');
});

test('the time left on a multi-day tour counts walking, not the night between the days', () => {
  const day = 24 * 60 * 60_000;
  const later = (iso: string) => new Date(Date.parse(iso) + day).toISOString();
  // The same walk, with stages 2 and 3 on the next day.
  const twoDays: Tour = {
    ...exampleTour,
    stages: exampleTour.stages.map((stage, index) => index === 0 ? stage : {
      ...stage,
      departureAt: later(stage.departureAt),
      arrivalAt: later(stage.arrivalAt),
      profile: stage.profile.map((sample) => ({ ...sample, at: later(sample.at) })),
    }),
  };
  const minutes = (result: Answer) => {
    const found = /Noch (?:(\d+) h)?\s*(?:(\d+) min)? bis/.exec(result.lines[0] ?? '');
    assert.ok(found, result.lines[0]);
    return Number(found[1] ?? 0) * 60 + Number(found[2] ?? 0);
  };
  const before = { now: '2026-10-10T05:00:00Z', location: null };
  const oneDay = minutes(answer({ befehl: 'rest', was: 'zeit' }, exampleTour, before));
  const split = minutes(answer({ befehl: 'rest', was: 'zeit' }, twoDays, before));
  const break1 = (Date.parse(exampleTour.stages[1]!.departureAt) - Date.parse(exampleTour.stages[0]!.arrivalAt)) / 60_000;
  assert.ok(split < 12 * 60, `${split} min`);
  assert.ok(Math.abs(split - (oneDay - break1)) <= 1, `${split} vs ${oneDay} - ${break1}`);
});
