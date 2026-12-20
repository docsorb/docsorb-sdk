import { findSpelledRuns } from "./normalize.js";
import {
  digitsOnly,
  passesAustrianSvnr,
  passesGermanRvnr,
  passesGermanTaxId,
  passesIbanMod97,
  passesLuhn,
  passesSwissAhv,
} from "./validators.js";

/**
 * Placeholder types. Where a DocsOrb sensitive-data catalog key exists, the
 * type is that key in upper case (IBAN -> iban), so servers can map it back.
 */
export type RedactionType =
  | "EMAIL"
  | "PHONE_NUMBER"
  | "IBAN"
  | "CREDIT_CARD"
  | "DE_TAX_ID"
  | "VAT_ID"
  | "DE_SOCIAL_SECURITY_NUMBER"
  | "AT_SOCIAL_SECURITY_NUMBER"
  | "CH_AHV_NUMBER"
  | "IP_ADDRESS"
  | "NAME"
  | "API_KEY"
  | "TOKEN"
  | "PRIVATE_KEY"
  | "PASSWORD"
  | "SECRET"
  | "ACCOUNT"
  | "ID_NUMBER"
  | "NUMBER";

export const REDACTION_TYPES: readonly RedactionType[] = [
  "EMAIL",
  "PHONE_NUMBER",
  "IBAN",
  "CREDIT_CARD",
  "DE_TAX_ID",
  "VAT_ID",
  "DE_SOCIAL_SECURITY_NUMBER",
  "AT_SOCIAL_SECURITY_NUMBER",
  "CH_AHV_NUMBER",
  "IP_ADDRESS",
  "NAME",
  "API_KEY",
  "TOKEN",
  "PRIVATE_KEY",
  "PASSWORD",
  "SECRET",
  "ACCOUNT",
  "ID_NUMBER",
  "NUMBER",
];

export type DetectedSpan = {
  start: number;
  end: number;
  type: RedactionType;
  /** Lower wins when two spans start at the same place with the same length. */
  priority: number;
};

type Detector = (text: string) => DetectedSpan[];

function regexSpans(
  text: string,
  pattern: RegExp,
  type: RedactionType,
  priority: number,
  options: { group?: number; validate?: (value: string) => boolean } = {},
): DetectedSpan[] {
  const spans: DetectedSpan[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match.index === undefined) continue;
    const group = options.group ?? 0;
    const value = match[group];
    if (!value) continue;
    const start = group === 0 ? match.index : match.index + match[0].indexOf(value);
    if (options.validate && !options.validate(value)) continue;
    spans.push({ start, end: start + value.length, type, priority });
  }
  return spans;
}

const PRIVATE_KEY =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
/** Documented key prefixes from the providers themselves. */
const API_KEY =
  /\b(?:sk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{20,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|glpat-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{36}|SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})/g;
const BEARER = /\bBearer\s+([A-Za-z0-9._~+/=-]{20,})/g;
const PASSWORD =
  /\b(?:password|passwort|kennwort|passwd|pwd|pw|pin)\b\s*(?:[:=]|\bist\b|\bis\b)\s*["']?([^\s"']{4,})/gi;
const SECRET =
  /\b(?:client[_-]?secret|secret|api[_-]?key|apikey|access[_-]?key|auth[_-]?token|token)\b\s*[:=]\s*["']?([A-Za-z0-9_\-./+=]{12,})/gi;
/** user:password@ inside a URL or connection string: only the password is masked. */
const URL_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:([^@\s/]+)@/gi;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}\b/g;
const IBAN_CANDIDATE = /\b[A-Za-z]{2}\d{2}(?:[ \t]?[A-Za-z0-9]{1,4}){3,8}/g;
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
const AHV = /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/g;
const DE_TAX_ID = /\b[1-9]\d[ ]?\d{3}[ ]?\d{3}[ ]?\d{3}\b/g;
const DE_RVNR = /\b\d{2}[ ]?\d{6}[ ]?[A-Za-z][ ]?\d{3}\b/g;
const AT_SVNR = /\b\d{4}[ ]?\d{6}\b/g;
const VAT_ID = /\b(?:DE[ ]?\d{9}|ATU\d{8}|CHE[-\s]?\d{3}\.?\d{3}\.?\d{3}(?:\s?(?:MWST|TVA|IVA))?)\b/g;
const PHONE_INTL =
  /(?<![\w+])(?:\+|00)[1-9]\d{0,2}[\s./-]?(?:\(0\)\s?)?\d{2,5}(?:[\s./-]?\d{2,8}){1,3}\b/g;
const PHONE_NATIONAL = /(?<![\w.,])0[1-9]\d{1,4}(?:[\s/-]|\s?\/\s?)?\d{3,9}(?:[\s-]\d{1,5})?\b/g;
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;

const NAME_WORD = "[A-ZÄÖÜ][a-zäöüßéèáàíóú]+(?:-[A-ZÄÖÜ][a-zäöüßéèáàíóú]+)?";
const NAME_RUN = `(${NAME_WORD}(?:\\s+${NAME_WORD}){0,2})`;
const NAME_AFTER_TITLE = new RegExp(
  `\\b(?:(?:Herr|Frau|Hr\\.|Fr\\.|Mr\\.?|Mrs\\.?|Ms\\.?|Dr\\.?|Prof\\.?)\\s+)+${NAME_RUN}`,
  "g",
);
const NAME_AFTER_CUE = new RegExp(
  `(?:[Mm]ein\\s+[Nn]ame\\s+ist|[Ii]ch\\s+hei(?:ß|ss)e|[Mm]y\\s+name\\s+is|\\b(?:[Nn]ame|[Kk]unde|[Kk]undin|[Cc]ustomer|[Cc]lient|[Pp]atient(?:in)?|[Mm]itarbeiter(?:in)?|[Ee]mployee|[Bb]ewerber(?:in)?|[Aa]pplicant)\\s*:)\\s*${NAME_RUN}`,
  "g",
);
const NAME_IN_SIGNATURE = new RegExp(
  `(?:[Vv]iele\\s+Grüße|[Mm]it\\s+freundlichen\\s+Grüßen|[Bb]este\\s+Grüße|[Ll]iebe\\s+Grüße|[Ff]reundliche\\s+Grüße|[Bb]est\\s+regards|[Kk]ind\\s+regards|[Rr]egards|[Cc]heers|[Ss]incerely|[Tt]hanks),?[ \\t]*\\n[ \\t]*${NAME_RUN}`,
  "g",
);
const NAME_IN_GREETING = new RegExp(
  `\\b(?:Hallo|Hi|Hey|Liebe|Lieber|Dear|Sehr\\s+geehrte[r]?)\\s+(?:(?:Herr|Frau|Mr\\.?|Ms\\.?|Mrs\\.?|Dr\\.?|Prof\\.?)\\s+)*${NAME_RUN}\\s*,`,
  "g",
);
const NOT_NAMES = new Set([
  "Dr", "Prof", "Herr", "Frau",
  "Team", "Kollegen", "Kolleginnen", "Zusammen", "All", "Everyone", "Leute", "Damen",
  "Herren", "Support", "Sir", "Madam", "There", "Folks", "Guys", "Alle",
]);

function nameSpans(text: string): DetectedSpan[] {
  const spans: DetectedSpan[] = [];
  for (const pattern of [NAME_AFTER_TITLE, NAME_AFTER_CUE, NAME_IN_SIGNATURE, NAME_IN_GREETING]) {
    for (const span of regexSpans(text, pattern, "NAME", 50, { group: 1 })) {
      const first = text.slice(span.start, span.end).split(/\s+/)[0]!;
      if (NOT_NAMES.has(first)) continue;
      spans.push(span);
    }
  }
  return spans;
}

/** IBAN candidates are trimmed chunk by chunk until mod-97 passes. */
function ibanSpans(text: string): DetectedSpan[] {
  const spans: DetectedSpan[] = [];
  for (const match of text.matchAll(IBAN_CANDIDATE)) {
    if (match.index === undefined) continue;
    let candidate = match[0];
    while (candidate.replace(/\s/g, "").length >= 15) {
      if (passesIbanMod97(candidate)) {
        spans.push({ start: match.index, end: match.index + candidate.length, type: "IBAN", priority: 10 });
        break;
      }
      const shorter = candidate.replace(/[ \t]?[A-Za-z0-9]{1,4}$/, "");
      if (shorter === candidate) break;
      candidate = shorter;
    }
  }
  return spans;
}

function phoneSpans(text: string): DetectedSpan[] {
  const validDigits = (value: string) => {
    const count = digitsOnly(value).length;
    return count >= 8 && count <= 15;
  };
  return [
    ...regexSpans(text, PHONE_INTL, "PHONE_NUMBER", 60, { validate: validDigits }),
    ...regexSpans(text, PHONE_NATIONAL, "PHONE_NUMBER", 61, { validate: validDigits }),
  ];
}

type CueKind = "ACCOUNT" | "CREDIT_CARD" | "ID_NUMBER";

const CUES: Array<{ kind: CueKind; pattern: RegExp }> = [
  {
    kind: "ACCOUNT",
    pattern:
      /\b(?:iban|konto(?:nummer|nr\.?)?|bankverbindung|bankkonto|account(?:\s+number)?|acct|bic|swift|blz|bankleitzahl)\b/gi,
  },
  {
    kind: "CREDIT_CARD",
    pattern: /\b(?:kreditkarte(?:nnummer)?|karte(?:nnummer)?|credit\s+card|card(?:\s+number)?|visa|mastercard|amex)\b/gi,
  },
  {
    kind: "ID_NUMBER",
    pattern:
      /\b(?:steuer-?id|steueridentifikationsnummer|steuernummer|tax\s+id|ahv(?:-?nummer)?|svnr|sv-?nummer|sozialversicherungs\w*|versicherungsnummer|rentenversicherungs\w*|personalausweis\w*|ausweis(?:nummer)?|reisepass\w*|passport(?:\s+number)?|ssn|social\s+security(?:\s+number)?|id-?nummer)\b/gi,
  },
];

/** A digit-heavy run (8+ digits) shortly after a cue word, even if no checksum passes. */
const CUE_WINDOW = 48;
const DIGIT_RUN = /[A-Za-z]{0,3}\d[\d\s./-]{6,}\d/g;

function cueSpans(text: string, spelled: ReturnType<typeof findSpelledRuns>): DetectedSpan[] {
  const spans: DetectedSpan[] = [];
  for (const { kind, pattern } of CUES) {
    for (const cue of text.matchAll(pattern)) {
      if (cue.index === undefined) continue;
      const from = cue.index + cue[0].length;
      const window = text.slice(from, from + CUE_WINDOW);
      DIGIT_RUN.lastIndex = 0;
      for (const run of window.matchAll(DIGIT_RUN)) {
        if (run.index === undefined) continue;
        if (digitsOnly(run[0]).length < 8) continue;
        const start = from + run.index;
        spans.push({ start, end: start + run[0].trimEnd().length, type: kind, priority: 80 });
        break;
      }
      const near = spelled.find((run) => run.start >= from && run.start <= from + CUE_WINDOW);
      if (near) spans.push({ start: near.start, end: near.end, type: kind, priority: 79 });
    }
  }
  return spans;
}

/** Spelled-out runs: validate as IBAN/card first, else mask as a number. */
function spelledSpans(spelled: ReturnType<typeof findSpelledRuns>): DetectedSpan[] {
  const spans: DetectedSpan[] = [];
  for (const run of spelled) {
    if (run.prefix && passesIbanMod97(run.value)) {
      spans.push({ start: run.start, end: run.end, type: "IBAN", priority: 9 });
    } else if (passesLuhn(run.digits)) {
      spans.push({ start: run.start, end: run.end, type: "CREDIT_CARD", priority: 9 });
    } else if (run.usedWord && run.digits.length >= 8) {
      spans.push({ start: run.start, end: run.end, type: "NUMBER", priority: 90 });
    }
  }
  return spans;
}

const DETECTORS: Detector[] = [
  (text) => regexSpans(text, PRIVATE_KEY, "PRIVATE_KEY", 1),
  (text) => regexSpans(text, JWT, "TOKEN", 2),
  (text) => regexSpans(text, API_KEY, "API_KEY", 3),
  (text) => regexSpans(text, BEARER, "TOKEN", 4, { group: 1 }),
  (text) => regexSpans(text, PASSWORD, "PASSWORD", 5, { group: 1 }),
  (text) => regexSpans(text, SECRET, "SECRET", 6, { group: 1 }),
  (text) => regexSpans(text, URL_PASSWORD, "PASSWORD", 5, { group: 1 }),
  (text) => regexSpans(text, EMAIL, "EMAIL", 7),
  ibanSpans,
  (text) => regexSpans(text, CARD, "CREDIT_CARD", 11, { validate: passesLuhn }),
  (text) => regexSpans(text, AHV, "CH_AHV_NUMBER", 12, { validate: passesSwissAhv }),
  (text) => regexSpans(text, DE_RVNR, "DE_SOCIAL_SECURITY_NUMBER", 13, { validate: passesGermanRvnr }),
  (text) => regexSpans(text, VAT_ID, "VAT_ID", 14),
  (text) => regexSpans(text, DE_TAX_ID, "DE_TAX_ID", 15, { validate: passesGermanTaxId }),
  (text) => regexSpans(text, AT_SVNR, "AT_SOCIAL_SECURITY_NUMBER", 16, { validate: passesAustrianSvnr }),
  (text) => regexSpans(text, IPV4, "IP_ADDRESS", 40),
  phoneSpans,
  nameSpans,
];

export function detectSpans(text: string): DetectedSpan[] {
  const spelled = findSpelledRuns(text);
  const spans = DETECTORS.flatMap((detector) => detector(text));
  spans.push(...spelledSpans(spelled), ...cueSpans(text, spelled));
  return resolveOverlaps(spans);
}

/**
 * Stronger evidence wins: lower priority number first (checksummed formats
 * beat cue rules), then the longer span. Kept spans never overlap.
 */
export function resolveOverlaps(spans: DetectedSpan[]): DetectedSpan[] {
  const ranked = [...spans]
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.priority - b.priority || b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: DetectedSpan[] = [];
  for (const span of ranked) {
    if (kept.some((other) => span.start < other.end && span.end > other.start)) continue;
    kept.push(span);
  }
  return kept.sort((a, b) => a.start - b.start);
}
