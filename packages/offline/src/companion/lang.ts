export type Lang = 'de' | 'en';

const EN = new Set(
  'the is are how what where when we i you my our far it to of can do does there any way get much long left still before dark water hut weather someone help hurt fell injured please nobody late behind safe go back down which next im were its dont cant'.split(
    ' ',
  ),
);
const DE = new Set(
  'ist sind wie wo wann wir ich du mein meine unser noch es der die das den dem und nicht gibt schaffen zu bis vor nach weit lange wasser hütte wetter jemand hilfe verletzt gestürzt bitte keiner spät zurück runter welche nächste schon dunkel gehts gibts'.split(
    ' ',
  ),
);

/** Rough guess from common words; German unless English clearly wins. */
export function detectLang(sentence: string): Lang {
  const words = sentence
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^\p{L}]+/u);
  let en = 0;
  let de = 0;
  for (const w of words) {
    if (EN.has(w)) en++;
    if (DE.has(w)) de++;
  }
  return en > de ? 'en' : 'de';
}
