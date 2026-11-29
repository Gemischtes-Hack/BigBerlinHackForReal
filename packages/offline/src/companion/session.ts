import { answer, type Answer } from './answer.ts';
import { emergencyInfo, type EmergencyInfo, type Situation } from './emergency.ts';
import { detectLang, type Lang } from './lang.ts';
import { MESSAGES } from './messages.ts';
import { withNamedPlace } from './names.ts';
import type { Command } from './command.ts';
import type { Engine } from './runtime.ts';
import type { ActiveTour, TourSource } from './source.ts';
import { chosen, understand, type Understood } from './understand.ts';

// What the answer view renders for one question: the sentence, how it was
// understood, the answer and the tour it came from. Framework-free, so web
// and native views bind to the same object.

export interface Exchange {
  sentence: string;
  understood: Understood;
  answer: Answer;
  tour: ActiveTour;
  /** Wall time from sentence to answer. */
  ms: number;
}

export interface CompanionOptions {
  source: TourSource;
  /** Null until a model is loaded; the rules answer meanwhile. */
  engine: () => Engine | null;
  /** Forces the answer language; otherwise it follows the sentence. */
  lang?: Lang;
  timeoutMs?: number;
}

export interface Companion {
  /** `chosen`: the checked command of a suggested question, used as is. */
  ask(sentence: string, situation: Omit<Situation, 'lang' | 'savedAt'>, chosenCommand?: Command): Promise<Exchange>;
  /** The emergency view; available before any question and without tour or model. */
  emergency(situation: Omit<Situation, 'savedAt'>): EmergencyInfo;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function createCompanion(options: CompanionOptions): Companion {
  return {
    async ask(sentence, situation, chosenCommand) {
      const t0 = now();
      const lang = options.lang ?? detectLang(sentence);
      const [understood, tour] = await Promise.all([
        chosenCommand
          ? Promise.resolve(chosen(sentence, chosenCommand))
          : understand(sentence, options.engine(), options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
        options.source.active(),
      ]);
      const stored = tour.state === 'ready' ? tour : null;
      // a pass or hut named in the question is where an arrival goes
      const named =
        stored && !understood.emergency.emergency && !understood.lowConfidence
          ? withNamedPlace(understood.command, sentence, stored.extras)
          : null;
      if (named && named.command !== understood.command) {
        understood.command = named.command;
        understood.note = `Place named in the sentence${named.target ? `: ${named.target}` : ''}.`;
      }
      const result = answer(
        understood.command,
        stored?.tour ?? null,
        {
          ...situation,
          lang,
          ...(stored ? { savedAt: stored.savedAt } : {}),
          ...(named?.target ? { target: named.target } : {}),
          ...(named?.later ? { targetLater: true } : {}),
          ...(named?.stage ? { targetStage: named.stage } : {}),
          question: sentence,
        },
        stored?.extras,
      );
      if (tour.state === 'unreadable' && understood.command.befehl !== 'notfall') result.gaps.unshift(tour.explanation);
      if (understood.lowConfidence) {
        const m = MESSAGES[lang];
        result.title = m.rephraseTitle;
        result.lines = [m.rephrase, m.help];
      }
      return { sentence, understood, answer: result, tour, ms: now() - t0 };
    },
    emergency: (situation) => emergencyInfo(situation),
  };
}
