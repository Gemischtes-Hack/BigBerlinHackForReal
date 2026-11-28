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
  /** What the lines still allow after the output; "#" stands for digits. */
  rests(output: string): string[];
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
    rests(output) {
      const rest: string[] = [];
      for (const line of lines) {
        const { match, consumed } = matchPrefix(output, line);
        if (match === 1) rest.push(line.slice(consumed));
      }
      return rest;
    },
    forced(output) {
      const rest = this.rests(output);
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
  /** Candidate next tokens, most likely first; k = -1 ranks the whole vocabulary. */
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
): Promise<{ text: string; steps: number; worstRank: number }> {
  // Forced text is written without asking the model, all but its last token:
  // tokenized on its own it can end in a token the model never saw there.
  // ',"grund":' ends in '":', which in training only comes before null
  // ('":"' is one token), so the model picks the boundary token itself.
  const force = async (text: string): Promise<string> => {
    if (!text) return '';
    const tokens = await model.tokenize(text);
    const pieces: string[] = [];
    for (const token of tokens) pieces.push(await model.piece(token));
    const head = pieces.slice(0, -1).join('');
    if (pieces.join('') !== text) {
      // pieces do not add up to the text: write it whole
      await model.accept(tokens);
      return text;
    }
    if (tokens.length > 1) await model.accept(tokens.slice(0, -1));
    return head;
  };
  // the common start is written directly; the model only picks the command
  let output = await force(matcher.forced(''));
  let steps = 0;
  // how far down the model's ranking the least likely pick was: 0 = always its first choice
  let worstRank = 0;
  for (let i = 0; i < (options.maxSteps ?? 40); i += 1) {
    if (options.signal?.aborted) throw new Error('abgebrochen');
    let pick: { token: number; piece: string; match: Match } | null = null;
    let rank = 0;
    for (const k of TOP_K) {
      const ranked = await model.top(k);
      for (const [index, token] of ranked.entries()) {
        const piece = await model.piece(token);
        if (!piece) continue;
        const match = matcher.valid(output + piece);
        if (match) {
          pick = { token, piece, match };
          rank = index;
          break;
        }
      }
      if (pick) break;
    }
    // nothing allowed among the likely tokens (often English input): take the
    // allowed continuation the model ranks highest over the whole vocabulary
    if (!pick) {
      pick = await bestAllowed(model, matcher, output);
      rank = TOP_K[TOP_K.length - 1]!;
    }
    worstRank = Math.max(worstRank, rank);
    steps += 1;
    if (!pick) break;
    output += pick.piece;
    if (pick.match === 2) break;
    await model.accept([pick.token]);
    const forced = matcher.forced(output);
    if (forced) {
      // the rest is fixed: no need to ask the model
      if (matcher.valid(output + forced) === 2) {
        output += forced;
        break;
      }
      output += await force(forced);
    }
  }
  return { text: output, steps, worstRank };
}

async function bestAllowed(
  model: TokenModel,
  matcher: Matcher,
  output: string,
): Promise<{ token: number; piece: string; match: Match } | null> {
  const texts = new Set<string>();
  for (const rest of matcher.rests(output)) {
    if (rest[0] === '#') for (const digit of '123456789') texts.add(digit);
    else texts.add(rest.slice(0, rest.search(/#|$/)));
  }
  const allowed = new Map<number, { piece: string; match: Match }>();
  for (const text of texts) {
    const first = (await model.tokenize(text))[0];
    if (first === undefined || allowed.has(first)) continue;
    const piece = await model.piece(first);
    const match = piece ? matcher.valid(output + piece) : 0;
    if (match) allowed.set(first, { piece, match });
  }
  if (allowed.size === 0) return null;
  const ranked = await model.top(-1);
  const token = ranked.find((candidate) => allowed.has(candidate)) ?? [...allowed.keys()][0];
  const entry = token === undefined ? undefined : allowed.get(token);
  return token === undefined || entry === undefined ? null : { token, ...entry };
}
