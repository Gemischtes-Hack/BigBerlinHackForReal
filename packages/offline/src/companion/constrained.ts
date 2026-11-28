// Constrained decoding in JavaScript: the output must stay a prefix of one of
// the allowed command lines. "#" in a line stands for 1–4 digits without a
// leading zero. Needed because the grammar sampler of wllama 2.3.7 does not advance.

export type Match = 0 | 1 | 2;

/** 0: not a prefix of the line; 1: a proper prefix; 2: exactly the line. `consumed` counts line characters. */
export function matchPrefix(output: string, line: string): { match: Match; consumed: number } {
  let i = 0;
  let j = 0;
  while (i < output.length) {
    if (j >= line.length) return { match: 0, consumed: j };
    if (line[j] === '#') {
      let digits = 0;
      while (i < output.length && digits < 4 && (output[i] ?? '') >= '0' && (output[i] ?? '') <= '9') {
        if (digits === 0 && output[i] === '0') return { match: 0, consumed: j };
        i += 1;
        digits += 1;
      }
      if (digits === 0) return { match: 0, consumed: j };
      if (i >= output.length) return { match: 1, consumed: j };
      j += 1;
      continue;
    }
    if (output[i] !== line[j]) return { match: 0, consumed: j };
    i += 1;
    j += 1;
  }
  return { match: j === line.length ? 2 : 1, consumed: j };
}

export interface Matcher {
  /** Best match of the output over all lines. */
  valid(output: string): Match;
  /** Text every remaining line continues with; written without asking the model. */
  forced(output: string): string;
}

export function makeMatcher(lines: readonly string[]): Matcher {
  return {
    valid(output) {
      let best: Match = 0;
      for (const line of lines) {
        const { match } = matchPrefix(output, line);
        if (match > best) best = match;
        if (best === 2) break;
      }
      return best;
    },
    forced(output) {
      const rest: string[] = [];
      for (const line of lines) {
        const { match, consumed } = matchPrefix(output, line);
        if (match === 1) rest.push(line.slice(consumed));
      }
      const first = rest[0];
      if (first === undefined) return '';
      let k = 0;
      for (;;) {
        const char = first[k];
        if (char === undefined || char === '#' || rest.some((other) => other[k] !== char)) break;
        k += 1;
      }
      return first.slice(0, k);
    },
  };
}

/** The model side of the loop, so it can be faked in tests. */
export interface TokenModel {
  /** Candidate next tokens, most likely first. */
  top(k: number): Promise<number[]>;
  piece(token: number): Promise<string>;
  accept(tokens: number[]): Promise<void>;
  tokenize(text: string): Promise<number[]>;
}

export interface DecodeOptions {
  maxSteps?: number;
  signal?: AbortSignal;
}

/** Ranks tried per step: the short list first, then a long one before giving up. */
const TOP_K = [64, 1024];

export async function constrainedDecode(
  model: TokenModel,
  matcher: Matcher,
  options: DecodeOptions = {},
): Promise<{ text: string; steps: number }> {
  let output = matcher.forced('');
  if (output) await model.accept(await model.tokenize(output));
  let steps = 0;
  for (let i = 0; i < (options.maxSteps ?? 40); i += 1) {
    if (options.signal?.aborted) throw new Error('abgebrochen');
    let pick: { token: number; piece: string; match: Match } | null = null;
    for (const k of TOP_K) {
      for (const token of await model.top(k)) {
        const piece = await model.piece(token);
        if (!piece) continue;
        const match = matcher.valid(output + piece);
        if (match) {
          pick = { token, piece, match };
          break;
        }
      }
      if (pick) break;
    }
    steps += 1;
    if (!pick) break;
    output += pick.piece;
    if (pick.match === 2) break;
    await model.accept([pick.token]);
    const forced = matcher.forced(output);
    if (forced) {
      output += forced;
      if (matcher.valid(output) === 2) break;
      await model.accept(await model.tokenize(forced));
    }
  }
  return { text: output, steps };
}
