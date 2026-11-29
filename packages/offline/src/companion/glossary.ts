// Stored tour texts are German (hazard titles, ways down, source notes). An
// English answer reads them through this short glossary of the templates the
// planner and the stored examples use; names of places stay as they are, and
// a text it does not know stays German rather than being guessed.

const LEVEL: Record<string, string> = {
  gering: 'low',
  'mässig': 'moderate',
  'mäßig': 'moderate',
  erheblich: 'considerable',
  gross: 'high',
  'groß': 'high',
  'sehr gross': 'very high',
  'sehr groß': 'very high',
};

const RULES: [RegExp, string | ((...groups: string[]) => string)][] = [
  [/Gelände steiler als (\d+)°/g, 'terrain steeper than $1°'],
  [/Lawinengefahr (sehr gro(?:ss|ß)|gering|mä(?:ss|ß)ig|erheblich|gro(?:ss|ß)) \(Stufe (\d)\) über (\d+) m/g, (_m, level: string, n: string, m: string) => `avalanche danger ${LEVEL[level] ?? level} (level ${n}) above ${m} m`],
  [/\bTriebschnee\b/g, 'wind slab'],
  [/Anspruchsvoller Bergweg \(T(\d)\)/g, 'demanding mountain trail (T$1)'],
  [/\(geschätzt, nicht begangen\)/g, '(estimated, not walked)'],
  [/\bAbstieg ab (.+?) nach /g, 'Way down from $1 to '],
  [/\bAbstieg nach /g, 'Way down to '],
  [/(?<![\p{L}])Über die Route zurück nach /gu, 'Back along the route to '],
  [/(?<![\p{L}])Über die Route weiter nach /gu, 'On along the route to '],
  [/Wetter wurde (?:beim Erstellen dieser Datei|in dieser Datei) nicht abgefragt; die App lädt die Prognose live\./g, 'This file stores no forecast. Save the tour offline while online to store the forecast along the route.'],
  [/Das gespeicherte Lawinenbulletin gilt nur bis ([\d.]+ [\d:]+)\. Für diesen Tag ist die Lage nicht beurteilt\./g, 'The stored avalanche bulletin is valid only until $1. For this day the situation is not assessed.'],
];

/**
 * The known German templates of a stored text in English; anything else unchanged.
 * A quotation ("SLF text (German): "…"") is the source's own words and stays verbatim.
 */
export function storedInEnglish(text: string): string {
  return text
    .split(/("[^"]*")/)
    .map((part) => {
      if (part.startsWith('"') && part.endsWith('"') && part.length > 1) return part;
      let out = part;
      for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement as string);
      return out;
    })
    .join('');
}
