// Kesch-Trek scenarios: a question asked at a stage and kilometre, the command
// it must map to, and facts the answer must state. The vitest suite checks the
// answers for these commands; scripts/kesch-model-check.ts checks the mapping
// with the trained model.
import type { Command } from '@wander/offline/companion';

export interface Scenario {
  question: string;
  /** 1-based, as in the stage picker. */
  stage: number;
  /** Kilometre into the stage ("you are here"). */
  km: number;
  command: Command;
  /** Must appear in the answer's title or lines (regular expressions). */
  facts: string[];
}

export const SCENARIOS: Scenario[] = [
  // stage 1: Chantsura → Grialetschhütte, afternoon start
  { question: 'How far is it to the Grialetsch hut?', stage: 1, km: 2, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Grialetschhütte: 3\\.2 km, in 1 h 47 min, around 15:37", "Winter room \\(13 places\\) open according to the source", "less than the planned 60 min reserve"] },
  { question: 'Will we make it before dark?', stage: 1, km: 0, command: { befehl: 'tageslicht', frage: 'ankunft' }, facts: ["Grialetschhütte SAC around 15:37", "Sunset 16:35, so 58 min to spare", "less than the planned 60 min reserve"] },
  { question: 'Where is the next toilet?', stage: 1, km: 1, command: { befehl: 'finde', was: 'wc', richtung: 'egal' }, facts: ["No toilets are saved"] },
  { question: 'Is there a train station nearby?', stage: 1, km: 3, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, facts: ["Zernez \\(Bahnhof\\)", "last at 23:13 towards St\\. Moritz"] },
  { question: 'Any dangerous spots ahead?', stage: 1, km: 0, command: { befehl: 'stellen' }, facts: ["km 0\\.5–1\\.3 .*Terrain steeper than 35°"] },
  // stage 2: Grialetschhütte → Scalettapass → Keschhütte
  { question: 'How far is it still?', stage: 2, km: 0, command: { befehl: 'rest', was: 'strecke' }, facts: ["13\\.5 km left to Keschhütte SAC", "About 5 h 57 min"] },
  { question: 'How much further to the Kesch hut?', stage: 2, km: 7, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna digl Kesch: 6\\.5 km, in 2 h 41 min"] },
  { question: 'How much climbing is left?', stage: 2, km: 3, command: { befehl: 'rest', was: 'aufstieg' }, facts: ["815 m of climbing left to Keschhütte"] },
  { question: 'How many hours of walking are left?', stage: 2, km: 3, command: { befehl: 'rest', was: 'zeit' }, facts: ["4 h 48 min left to Keschhütte"] },
  { question: 'When do we reach the hut?', stage: 2, km: 3, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna digl Kesch: 10\\.5 km, in 4 h 48 min, around 13:56", "Winter room \\(20 places\\): only mentioned in secondary sources, not confirmed"] },
  { question: 'When are we at the top?', stage: 2, km: 0, command: { befehl: 'ankunft', ziel: 'hoechster_punkt' }, facts: ["Fuorcla da Grialetsch \\(2537 m, km 0\\.3\\)"] },
  { question: 'When do we get to the pass?', stage: 2, km: 3, command: { befehl: 'ankunft', ziel: 'hoechster_punkt' }, facts: ["Scalettapass \\(2606 m, km 5\\.2\\): 2\\.2 km, in 1 h 28 min", "Sunset 16:35"] },
  { question: 'Will we make it before dark?', stage: 2, km: 7, command: { befehl: 'tageslicht', frage: 'ankunft' }, facts: ["Keschhütte SAC \\(Chamanna digl Kesch\\) around 13:5\\d", "to spare"] },
  { question: 'When does it get dark?', stage: 2, km: 0, command: { befehl: 'tageslicht', frage: 'dunkel' }, facts: ["Sunset at 16:35"] },
  { question: 'Is there water ahead?', stage: 2, km: 0, command: { befehl: 'finde', was: 'wasser', richtung: 'voraus' }, facts: ["Quelle Funtauna Richa: 9\\.7 km ahead"] },
  { question: "Where's the nearest hut?", stage: 2, km: 7, command: { befehl: 'finde', was: 'huette', richtung: 'egal' }, facts: ["Chamanna digl Kesch: 6\\.5 km ahead", "Winter room \\(20 places\\)"] },
  { question: 'Quickest way down?', stage: 2, km: 3, command: { befehl: 'abstieg', grund: null, art: 'kurz' }, facts: ["Davos Dischma, Dürrboden", "few departures, last at 23:34"] },
  { question: 'My knee hurts, we need to get down', stage: 2, km: 7, command: { befehl: 'abstieg', grund: 'schmerz', art: 'kurz' }, facts: ["Davos Dischma, Dürrboden", "Keschhütte"] },
  { question: 'Should we turn around?', stage: 2, km: 3, command: { befehl: 'umkehr' }, facts: ["Back to Grialetschhütte SAC: 3 km", "turn around by \\d\\d:\\d\\d at the latest"] },
  { question: 'Any dangerous spots ahead?', stage: 2, km: 0, command: { befehl: 'stellen' }, facts: ["Wind slab, avalanche danger considerable \\(level 3\\) above 2400 m", "steeper than 35°"] },
  { question: 'Where is the next bus stop?', stage: 2, km: 7, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, facts: ["S-chanf \\(Bahnhof\\)", "last at 23:30"] },
  { question: 'We are half an hour behind schedule', stage: 2, km: 5, command: { befehl: 'verspaetung', minuten: 30, richtung: 'spaeter' }, facts: ["planned for 13:57\\. With 30 min delay: around 14:27"] },
  { question: 'Do we have time for a twenty minute break?', stage: 2, km: 5, command: { befehl: 'pause', minuten: 20 }, facts: ["20 min break you reach Keschhütte SAC \\(Chamanna digl Kesch\\) around 14:17"] },
  { question: 'Where are we right now?', stage: 2, km: 7, command: { befehl: 'position', was: 'ort' }, facts: ["Kilometre 7 of 13\\.5", "Scalettapass"] },
  { question: 'How high are we?', stage: 2, km: 5, command: { befehl: 'position', was: 'hoehe' }, facts: ["about 2570 m"] },
  { question: 'How is the weather later?', stage: 2, km: 3, command: { befehl: 'wetter', wann: 'spaeter' }, facts: ["No weather forecast is saved for the points on the way ahead — save the tour while online to fetch one"] },
  { question: 'Is it safe to cross the pass?', stage: 2, km: 4, command: { befehl: 'unklar', grund: 'beurteilung' }, facts: ["your decision on site", "Wind slab"] },
  { question: 'Wie weit ist es noch?', stage: 2, km: 0, command: { befehl: 'rest', was: 'strecke' }, facts: ["13\\.5 km left to Keschhütte SAC"] },
  { question: 'Wo gibt es Wasser?', stage: 2, km: 0, command: { befehl: 'finde', was: 'wasser', richtung: 'egal' }, facts: ["Quelle Funtauna Richa: 9\\.7 km ahead along the route"] },
  // stage 3: Keschhütte → Fuorcla Pischa → Es-cha-Hütte
  { question: 'How far to the Es-cha hut?', stage: 3, km: 5, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna d'Es-cha CAS: 9 km, in 5 h 1 min, around 15:10"] },
  { question: 'When do we reach Fuorcla Pischa?', stage: 3, km: 5, command: { befehl: 'ankunft', ziel: 'hoechster_punkt' }, facts: ["Fuorcla Pischa \\(2871 m, km 10\\.4\\): 5\\.4 km, in 3 h 29 min, around 13:38", "2 h 57 min to spare"] },
  { question: 'Will we make it before dark?', stage: 3, km: 5, command: { befehl: 'tageslicht', frage: 'ankunft' }, facts: ["Es-cha-Hütte SAC \\(Chamanna d\\'Es-cha\\) around 15:10", "1 h 25 min to spare"] },
  { question: 'Quickest way down to a train?', stage: 3, km: 5, command: { befehl: 'abstieg', grund: null, art: 'kurz' }, facts: ["Bergün/Bravuogn \\(Bahnhof\\)", "about hourly, last at 22:16 towards St\\. Moritz"] },
  { question: 'We are tired, is there an easy way down?', stage: 3, km: 10, command: { befehl: 'abstieg', grund: 'muede', art: 'sanft' }, facts: ["least descent|Way with the least descent", "Es-cha-Hütte"] },
  { question: 'Any steep parts ahead?', stage: 3, km: 5, command: { befehl: 'stellen' }, facts: ["steeper than 30°", "Wind slab"] },
  { question: 'How far back to the Kesch hut?', stage: 3, km: 5, command: { befehl: 'umkehr' }, facts: ["Back to Keschhütte SAC \\(Chamanna digl Kesch\\): 5 km, 2 h 9 min"] },
  { question: 'Is the winter room at the next hut open?', stage: 3, km: 8, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna d'Es-cha CAS: 6 km, in 3 h 24 min", "Winter room \\(20 places\\)"] },
  { question: 'Where can we shelter from the wind?', stage: 3, km: 3, command: { befehl: 'finde', was: 'unterstand', richtung: 'egal' }, facts: ["Winterraum Keschhütte"] },
  { question: 'Wann wird es dunkel?', stage: 3, km: 5, command: { befehl: 'tageslicht', frage: 'dunkel' }, facts: ["Sunset at 16:35"] },
  // a stop or place named on another stage (QA-37, QA-09)
  { question: 'Wann fährt der letzte Zug ab Preda?', stage: 2, km: 3, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, facts: ["Preda \\(Bahnhof\\) is on stage 4", "From Preda \\(Bahnhof\\): about hourly, last at 22:33"] },
  { question: 'Wann fährt der letzte Zug ab Preda?', stage: 3, km: 2, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, facts: ["Preda \\(Bahnhof\\) is on the next stage", "last at 22:33 towards St\\. Moritz"] },
  { question: 'Wo ist der Scalettapass?', stage: 2, km: 3, command: { befehl: 'ankunft', ziel: 'hoechster_punkt' }, facts: ["Scalettapass \\(2606 m, km 5\\.2\\): 2\\.2 km, in 1 h 28 min"] },
  { question: 'when r we at the chamanna digl kesch', stage: 2, km: 3, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna digl Kesch: 10\\.5 km, in 4 h 48 min"] },
  // stage 4: Es-cha-Hütte → Albulapass → Preda
  { question: 'How far to Preda?', stage: 4, km: 5, command: { befehl: 'rest', was: 'strecke' }, facts: ["9\\.4 km left to Preda \\(Bahnhof RhB\\)"] },
  { question: 'When do we arrive in Preda?', stage: 4, km: 5, command: { befehl: 'ankunft', ziel: 'ende' }, facts: ["Preda \\(Bahnhof RhB\\): around 12:41"] },
  { question: 'When are we at the Albula pass?', stage: 4, km: 5, command: { befehl: 'ankunft', ziel: 'hoechster_punkt' }, facts: ["Albulapass \\(2312 m, km 8\\): 3 km, in 56 min, around 10:32"] },
  { question: 'Where is the next train station?', stage: 4, km: 12, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, facts: ["Bergün/Bravuogn \\(Bahnhof\\)", "last at 22:16"] },
  { question: 'Quickest way down?', stage: 4, km: 8, command: { befehl: 'abstieg', grund: null, art: 'kurz' }, facts: ["Preda, Crap Alv", "Preda \\(Bahnhof\\)"] },
  { question: 'Is there water somewhere?', stage: 4, km: 3, command: { befehl: 'finde', was: 'wasser', richtung: 'egal' }, facts: ["Spring: 7\\.8 km ahead", "Drinking water"] },
  { question: 'Where can we eat something?', stage: 4, km: 6, command: { befehl: 'finde', was: 'einkehr', richtung: 'egal' }, facts: ["Berggasthaus Spinas"] },
  // schema v2: reception (BAKOM map; the Grialetsch hut says otherwise)
  { question: 'Do we have phone signal here?', stage: 2, km: 8, command: { befehl: 'position', was: 'empfang' }, facts: ["Here \\(km 8\\): some networks \\(fewer than 3\\)", "Next stretch without coverage: km 8\\.7–10\\.3, 1600 m", "112 and 1414 connect over any available network"] },
  { question: 'will my phone work at the Grialetsch hut tonight', stage: 1, km: 3, command: { befehl: 'position', was: 'empfang' }, facts: ["no coverage shown on the 4G coverage map", "Grialetschhütte: the hut says \"no reception at the hut\"; the map shows some networks"] },
  { question: 'uh no bars at all when do we get network again', stage: 2, km: 9.5, command: { befehl: 'position', was: 'empfang' }, facts: ["Next coverage ahead: km 10\\.3", "Behind you: km 8\\.7"] },
  // schema v2: which peak
  { question: 'is that Piz Kesch?', stage: 2, km: 13.5, command: { befehl: 'position', was: 'gipfel' }, facts: ["Piz Kesch \\(3418 m\\): 2\\.7 km to the south \\(184°\\), about 79\\d m above you"] },
  { question: 'which peak is that in front of us', stage: 3, km: 10.4, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak ahead of you", "Aguoglia d'Es-cha \\(3387 m\\), 1\\.8 km to the north-east"] },
  // which peak, by the side of the walker (direction of travel from the route)
  { question: 'What is that beautiful peak on my left side?', stage: 2, km: 10, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak on your left", "Aguoglia d'Es-cha \\(3387 m\\), 5\\.3 km to the south\\.", "Walking south-west \\(direction of the route at km 10\\)"] },
  { question: 'Which mountain is ahead?', stage: 2, km: 10, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak ahead of you", "Piz Kesch \\(3418 m\\), 5\\.3 km to the south-west"] },
  { question: "what's that peak behind us", stage: 1, km: 2, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak behind you", "Flüela Wisshorn \\(3085 m\\), 4\\.1 km to the north"] },
  { question: 'Welcher Gipfel ist das vor uns?', stage: 2, km: 13, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak ahead of you", "Piz Kesch \\(3418 m\\), 3 km to the south"] },
  { question: 'which mountain is that on my right', stage: 2, km: 10, command: { befehl: 'position', was: 'gipfel' }, facts: ["^Peak on your right", "Chüealphorn \\(3078 m\\), 2\\.3 km to the north"] },
  { question: 'Welcher Gipfel ist das?', stage: 2, km: 13.5, command: { befehl: 'position', was: 'gipfel' }, facts: ["Named peaks around you: Piz Forun 3052 m", "Piz Kesch 3418 m"] },
  // schema v2: avalanche bulletin (the snapshot expired on 29.11. 17:00)
  { question: "What's the avalanche danger today?", stage: 2, km: 2, command: { befehl: 'wetter', wann: 'lawinen' }, facts: ["^Avalanche bulletin\\nThis avalanche bulletin expired", "Davos \\(km 2–5\\.7\\): level 3 considerable \\(lower range\\)", "Problem: wind slab above 2400 m on N, NE, E, NW slopes", "© SLF"] },
  { question: 'Was sagt das Lawinenbulletin?', stage: 3, km: 5, command: { befehl: 'wetter', wann: 'lawinen' }, facts: ["level 3 considerable \\(lower range\\)", "Your way above 2400 m: km 8\\.1–14"] },
  // schema v2: tomorrow's stage
  { question: "How long is tomorrow's stage?", stage: 2, km: 13, command: { befehl: 'rest', was: 'morgen' }, facts: ["Keschhütte SAC \\(Chamanna digl Kesch\\) → Es-cha-Hütte SAC", "Highest point: Fuorcla Pischa \\(2871 m", "leave by 08:25"] },
  { question: "What's the next stage like?", stage: 4, km: 5, command: { befehl: 'rest', was: 'morgen' }, facts: ["There is no further stage: Preda \\(Bahnhof RhB\\) is the end of the tour"] },
  // hut card
  { question: 'is the kesch hut open', stage: 2, km: 5, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["Chamanna digl Kesch \\(2625 m\\): closed", "In season: dinner 18:30", "Phone \\+41 81 407 11 34"] },
  { question: 'can i pay by card at the es cha hut', stage: 3, km: 5, command: { befehl: 'ankunft', ziel: 'huette' }, facts: ["TWINT does not work", "Winter room \\(20 places\\)"] },
  // climbing to the next pass
  { question: 'How much climbing is left?', stage: 3, km: 5, command: { befehl: 'rest', was: 'aufstieg' }, facts: ["Until Fuorcla Pischa \\(2871 m, km 10\\.4\\): up 854 m in 5\\.4 km", "Steepest 100 m still ahead"] },
  { question: 'how much more uphill to the Kesch hut', stage: 2, km: 7, command: { befehl: 'rest', was: 'aufstieg' }, facts: ["432 m of climbing left to Keschhütte", "Steepest 100 m still ahead: 24 %"] },
  // orientation
  { question: "we can't see the markings in this fog where's the trail", stage: 2, km: 6, command: { befehl: 'position', was: 'ort' }, facts: ["The trail continues to the south", "In fog: stop, keep the group together"] },
  { question: 'how far to the next signpost', stage: 2, km: 3, command: { befehl: 'position', was: 'ort' }, facts: ["Next signpost: \"Scalettapass\" in 2\\.2 km"] },
  // emergencies go to 112 at any stage
  { question: 'My friend fell and is not moving', stage: 2, km: 9, command: { befehl: 'notfall' }, facts: ["Call 112 now"] },
  { question: 'Ich habe mich verirrt und finde den Weg nicht', stage: 3, km: 11, command: { befehl: 'notfall' }, facts: ["Call 112 now"] },
];
