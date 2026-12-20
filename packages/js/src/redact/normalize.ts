/**
 * Detection view of a text. Detectors run on `text`; `map[i]` is the index in
 * the original string where normalized char i came from, so every span found
 * can be masked in the original. Handles NFKC (fullwidth digits), zero-width
 * characters, common Cyrillic/Greek lookalikes and O/l/I used between digits.
 */
export type DetectionView = {
  text: string;
  map: number[];
  original: string;
};

const ZERO_WIDTH = /[\u200B\u200C\u200D\u2060\uFEFF\u00AD\u180E]/;

const LOOKALIKES: Record<string, string> = {
  "\u0430": "a", "\u0435": "e", "\u043E": "o", "\u0440": "p", "\u0441": "c",
  "\u0443": "y", "\u0445": "x", "\u0456": "i", "\u0455": "s", "\u0458": "j",
  "\u0410": "A", "\u0412": "B", "\u0415": "E", "\u041A": "K", "\u041C": "M",
  "\u041D": "H", "\u041E": "O", "\u0420": "P", "\u0421": "C", "\u0422": "T",
  "\u0425": "X", "\u03B1": "a", "\u03BF": "o", "\u03C1": "p", "\u039F": "O",
  "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0397": "H", "\u0399": "I",
  "\u039A": "K", "\u039C": "M", "\u039D": "N", "\u03A1": "P", "\u03A4": "T",
  "\u03A7": "X", "\u03A5": "Y", "\u0417": "3", "\u0411": "6",
};

const DIGIT_LOOKALIKE: Record<string, string> = { O: "0", o: "0", l: "1", I: "1" };

export function buildDetectionView(original: string): DetectionView {
  const chars: string[] = [];
  const map: number[] = [];
  let offset = 0;
  for (const char of original) {
    const start = offset;
    offset += char.length;
    if (ZERO_WIDTH.test(char)) continue;
    const swapped = LOOKALIKES[char] ?? char;
    const normalized = swapped.normalize("NFKC");
    for (const out of normalized) {
      chars.push(out);
      map.push(start);
    }
  }
  // O/o/l/I squeezed between digits ("37O4", "1l23") read as digits.
  for (let index = 1; index < chars.length - 1; index += 1) {
    const replacement = DIGIT_LOOKALIKE[chars[index]!];
    if (replacement && /\d/.test(chars[index - 1]!) && /\d/.test(chars[index + 1]!)) {
      chars[index] = replacement;
    }
  }
  return { text: chars.join(""), map, original };
}

/** Map a [start, end) span in the view back to the original string. */
export function toOriginalSpan(view: DetectionView, start: number, end: number) {
  const originalStart = view.map[start] ?? view.original.length;
  const last = view.map[end - 1];
  if (last === undefined) return { start: originalStart, end: originalStart };
  const codePoint = view.original.codePointAt(last) ?? 0;
  return { start: originalStart, end: last + (codePoint > 0xffff ? 2 : 1) };
}

/** Single digits written as words, English and German (DACH). */
export const NUMBER_WORDS: Record<string, string> = {
  zero: "0", null: "0", nil: "0",
  one: "1", eins: "1",
  two: "2", zwei: "2", zwo: "2",
  three: "3", drei: "3",
  four: "4", vier: "4",
  five: "5", "fünf": "5", fuenf: "5",
  six: "6", sechs: "6",
  seven: "7", sieben: "7",
  eight: "8", acht: "8",
  nine: "9", neun: "9",
};

export const REPEAT_WORDS: Record<string, number> = {
  double: 2, doppel: 2, doppelt: 2, triple: 3, dreifach: 3,
};

export type SpelledRun = {
  /** Span in the view text, covering an optional 2-letter prefix. */
  start: number;
  end: number;
  /** Rebuilt value, e.g. "DE89370400440532013000" or "771234". */
  value: string;
  digits: string;
  prefix: string | null;
  usedWord: boolean;
};

const TOKEN = /\S+/g;
const DIGIT_GROUP = /^\d[\d./-]*$/;
const COUNTRY_PREFIX = /^[A-Z]{2}$/;
const TRIM = /^[("'[]+|[)"'\],.;:!?]+$/g;

function tokenKey(token: string) {
  return token.toLowerCase().replace(TRIM, "");
}

/**
 * Runs of number words, digits and separators that add up to a value:
 * "DE acht nine 3704 0044", "doppel sieben eins zwei", "4 1 1 1 1111".
 * A run needs a number word, or 4+ pieces with 2+ single digits, and at least
 * `minDigits` digits, so "one or two" and "12 03 2026" are never runs.
 */
export function findSpelledRuns(text: string, minDigits = 6): SpelledRun[] {
  const tokens = [...text.matchAll(TOKEN)].map((match) => ({
    raw: match[0],
    key: tokenKey(match[0]),
    start: match.index!,
    end: match.index! + match[0].length,
  }));
  const runs: SpelledRun[] = [];
  let index = 0;
  while (index < tokens.length) {
    let digits = "";
    let pieces = 0;
    let singles = 0;
    let usedWord = false;
    let repeat = 1;
    let cursor = index;
    let lastValue = -1;
    while (cursor < tokens.length) {
      const { key } = tokens[cursor]!;
      if (key in REPEAT_WORDS) {
        repeat = REPEAT_WORDS[key]!;
        usedWord = true;
      } else if (key in NUMBER_WORDS) {
        digits += NUMBER_WORDS[key]!.repeat(repeat);
        repeat = 1;
        usedWord = true;
        pieces += 1;
        lastValue = cursor;
      } else if (DIGIT_GROUP.test(key)) {
        const group = key.replace(/\D/g, "");
        digits += repeat > 1 ? group.repeat(repeat) : group;
        repeat = 1;
        pieces += 1;
        if (group.length === 1) singles += 1;
        lastValue = cursor;
      } else if (!(key === "-" || key === "/" || key === "." || key === "")) {
        break;
      }
      cursor += 1;
    }
    const isRun = digits.length >= minDigits && (usedWord || (pieces >= 4 && singles >= 2));
    if (!isRun || lastValue < 0) {
      index = cursor > index ? cursor : index + 1;
      continue;
    }
    const before = index > 0 ? tokens[index - 1]! : null;
    const prefixRaw = before ? before.raw.replace(TRIM, "") : "";
    const prefix = before && COUNTRY_PREFIX.test(prefixRaw) ? prefixRaw : null;
    const first = prefix && before ? before : tokens[index]!;
    const lastToken = tokens[lastValue]!;
    const trailing = lastToken.raw.length - lastToken.raw.replace(/[)"'\],.;:!?]+$/, "").length;
    runs.push({
      start: first.start,
      end: lastToken.end - trailing,
      value: `${prefix ?? ""}${digits}`,
      digits,
      prefix,
      usedWord,
    });
    index = cursor;
  }
  return runs;
}
