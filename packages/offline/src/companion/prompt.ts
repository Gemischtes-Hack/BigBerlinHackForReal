// The prompt around a sentence, per model. A model gets exactly the system
// prompt it was trained with; anything else costs accuracy.

/** System prompt on the device and task description at Distil, byte for byte. */
export const TASK_DESCRIPTION =
  'Übersetze den Satz einer wandernden Person in genau einen Befehl und antworte nur mit einer Zeile JSON ohne weiteren Text; beantworte die Frage nicht und beurteile keine Gefahr. ' +
  'Der Satz kann deutsch oder englisch sein, die Antwort ist in beiden Fällen dieselbe Zeile mit denselben Werten; oft ist er Text einer Spracherkennung (klein, ohne Satzzeichen, Füllwörter, Wiederholungen), das ändert die Antwort nicht. ' +
  'Zuerst steht "befehl", danach alle Felder dieses Befehls in der genannten Reihenfolge und keine anderen. ' +
  'verspaetung (minuten: ganze Zahl oder null; richtung: spaeter|frueher): die Gruppe ist hinter oder vor dem Zeitplan; frueher nur bei ausdrücklichem Vorsprung. ' +
  'pause (minuten): ob die Zeit für eine Pause reicht. ' +
  'abstieg (grund: schmerz|muede|wetter|zeit|null; art: kurz|sanft): abbrechen und hinunter, auch bei Schmerzen, Blasen oder Erschöpfung ohne Notlage; art ist sanft nur, wenn ein flacher, bequemer oder gelenkschonender Weg gewünscht ist, „langsam“ allein reicht nicht. ' +
  'umkehr: zum Startpunkt zurück oder nach dem Rückweg dorthin fragen. ' +
  'tageslicht (frage: dunkel|hell|ankunft): wann es dunkel wird oder wie lange noch Licht ist, wann es hell wird, oder ob man vor der Dunkelheit am Ende der Tour ist; hell nur für das Hellwerden am Morgen, wie lange es noch hell ist, ist dunkel. ' +
  'finde (was: wasser|huette|einkehr|unterstand|haltestelle|wc; richtung: egal|voraus|zurueck): etwas in der Nähe suchen; wasser ist Trinkwasser, Quelle oder Brunnen, huette eine Berghütte zum Übernachten, einkehr Essen oder Trinken kaufen, unterstand Schutz vor Regen oder Wind, haltestelle Bus, Bahn oder Seilbahn, auch wo sie abfahren; richtung ist voraus nur für den kommenden Weg, zurueck für den schon gegangenen, sonst egal. ' +
  'ankunft (ziel: ende|hoechster_punkt|huette): um wie viel Uhr man ankommt, auch wie lange noch bis Hütte oder Gipfel oder ob man sie vor der Dunkelheit erreicht; hoechster_punkt ist Gipfel, Pass oder oben. ' +
  'rest (was: strecke|zeit|aufstieg|abstieg|morgen): wie viel noch vor einem liegt an Kilometern, Gehzeit oder Höhenmetern hinauf oder hinunter, immer bis zum Ende der Tour; wie weit es noch ist, ist strecke, wie lange man noch geht, ist zeit; morgen ist die nächste Etappe: wie lang, wie viele Höhenmeter, wie lange, und wann man losgehen muss, um vor Sonnenuntergang anzukommen. ' +
  'position (was: ort|hoehe|empfang|gipfel): wo man gerade ist, ob man noch auf dem Weg ist, in welche Richtung er weitergeht oder wo der nächste Wegweiser ist, oder wie hoch, nie wie weit es noch ist; empfang ist Handyempfang, Netz oder Funkloch hier oder auf dem weiteren Weg; gipfel ist, welcher Berg, Gipfel, Gletscher oder See das ist, den man sieht oder vor sich hat. ' +
  'wetter (wann: jetzt|spaeter|hoechster_punkt|ende|lawinen): was die Vorhersage sagt; lawinen ist, was das Lawinenbulletin sagt: Gefahrenstufe, Triebschnee, Schneelage; wer von einer Lawine erfasst, mitgerissen oder verschüttet wurde, ist notfall. ' +
  'stellen: welche schwierigen oder gefährlichen Stellen auf dem weiteren Weg gespeichert sind; ob etwas gefährlich oder sicher ist, ist unklar mit beurteilung. ' +
  'notfall: jemand ist verletzt oder schwer krank, abgestürzt, verschüttet, vermisst, sitzt fest, hat sich verirrt, braucht Rettung, kann wegen einer Verletzung nicht mehr weitergehen, oder es wird nach der Notrufnummer gefragt; Schmerzen ohne Notlage sind nie notfall, auch neben einer anderen Frage; Lawinengefahr, Funkloch oder kein Empfang allein sind nie notfall. ' +
  'unklar (grund: unverstaendlich|ausserhalb|beurteilung): ein Satz ohne erkennbaren Sinn, ein Thema außerhalb dieser Liste, oder es soll entschieden werden, ob unterwegs etwas sicher, erlaubt oder machbar ist. ' +
  'Zeitangaben in Minuten umrechnen und ungefähre Wörter weglassen, ohne Zahl null. ' +
  'Bei mehreren Anliegen gilt notfall immer zuerst, sonst das ausdrücklich wichtigere, sonst das zuerst genannte. ' +
  'Ein ausdrücklich verneinter Notfall oder einer, der längst vorbei ist, gilt nicht.';

/** For students trained with the short prompt: keeps the per-question prefill small on a phone. */
export const SHORT_TASK_DESCRIPTION = 'Befehl als JSON.';

/** Appended to the sentence for base models without a trained prompt. */
export const PROMPT_HINT = 'Antworte als JSON-Befehl.';

/**
 * - task: TASK_DESCRIPTION (or the text the model was trained with) as system message
 * - short: SHORT_TASK_DESCRIPTION as system message
 * - hint: the sentence followed by PROMPT_HINT, no system message
 * - none: the sentence only
 */
export type PromptMode = 'task' | 'short' | 'hint' | 'none';

export interface ModelProfile {
  id: string;
  /** Shown to the hiker, for example "LFM2.5-350M, trainiert". */
  name: string;
  /** GGUF on the same origin or a CORS-enabled URL. Weights never go into git. */
  url: string;
  bytes: number;
  prompt: PromptMode;
  /** Set when the model was trained on an older task description than TASK_DESCRIPTION. */
  trainedTaskDescription?: string;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export function systemPromptFor(profile: Pick<ModelProfile, 'prompt' | 'trainedTaskDescription'>): string | null {
  if (profile.prompt === 'task') return profile.trainedTaskDescription ?? TASK_DESCRIPTION;
  if (profile.prompt === 'short') return SHORT_TASK_DESCRIPTION;
  return null;
}

export function messagesFor(
  profile: Pick<ModelProfile, 'prompt' | 'trainedTaskDescription'>,
  sentence: string,
): ChatMessage[] {
  const system = systemPromptFor(profile);
  const content = profile.prompt === 'hint' ? `${sentence}\n${PROMPT_HINT}` : sentence;
  return system === null
    ? [{ role: 'user', content }]
    : [
        { role: 'system', content: system },
        { role: 'user', content },
      ];
}

const MARKER = 'QQSATZQQ';

/**
 * Formats the chat once with a marker in place of the sentence and cuts there.
 * The prefix can stay in the KV cache; the sentence plus `tail` is read per question.
 */
export async function splitPrompt(
  profile: Pick<ModelProfile, 'prompt' | 'trainedTaskDescription'>,
  formatChat: (messages: ChatMessage[]) => Promise<string>,
): Promise<{ prefix: string; tail: string }> {
  const full = await formatChat(messagesFor(profile, MARKER));
  const cut = full.indexOf(MARKER);
  if (cut < 0) throw new Error('Chat-Vorlage ohne Platz für den Satz');
  return { prefix: full.slice(0, cut), tail: full.slice(cut + MARKER.length) };
}
