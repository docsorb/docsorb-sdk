import { detectSpans, REDACTION_TYPES, type RedactionType } from "./detectors.js";
import { buildDetectionView, toOriginalSpan } from "./normalize.js";

/** Bumped whenever detection changes in a way servers may want to know about. */
export const REDACTION_VERSION = 1;

export type RedactionMappingEntry = {
  token: string;
  type: RedactionType;
  original: string;
};

export type RedactedSpan = {
  start: number;
  end: number;
  type: RedactionType;
  token: string;
};

export type RedactionResult = {
  text: string;
  changed: boolean;
  /** Spans in the ORIGINAL text, left to right. */
  spans: RedactedSpan[];
};

export type RedactionSummary = {
  version: number;
  counts: Partial<Record<RedactionType, number>>;
  total: number;
};

export type RedactorOptions = {
  /** Only mask these types. Default: all. */
  types?: readonly RedactionType[];
};

export type Redactor = {
  /** Mask one text. Tokens stay stable across calls on the same redactor. */
  redact(text: string): RedactionResult;
  /** Every value masked so far. Keep it on the device; never send it. */
  mapping(): RedactionMappingEntry[];
  /** Counts by type: safe to send (no values). */
  summary(): RedactionSummary;
  /** Put the original values back into a text that contains tokens. */
  restore(text: string): string;
};

const NUMERIC_TYPES = new Set<RedactionType>([
  "PHONE_NUMBER", "IBAN", "CREDIT_CARD", "DE_TAX_ID", "VAT_ID", "DE_SOCIAL_SECURITY_NUMBER",
  "AT_SOCIAL_SECURITY_NUMBER", "CH_AHV_NUMBER", "ACCOUNT", "ID_NUMBER", "NUMBER",
]);

/** Same value, same token: "DE89 3704 ..." and "de8937 04..." share one. */
function valueKey(type: RedactionType, value: string) {
  const compact = value.trim().toLowerCase().replace(/\s+/g, " ");
  return `${type}:${NUMERIC_TYPES.has(type) ? compact.replace(/[^0-9a-z]/g, "") : compact}`;
}

export function createRedactor(options: RedactorOptions = {}): Redactor {
  const allowed = new Set<RedactionType>(options.types ?? REDACTION_TYPES);
  const tokens = new Map<string, string>();
  const counters = new Map<RedactionType, number>();
  const mapping: RedactionMappingEntry[] = [];
  const occurrences = new Map<RedactionType, number>();

  const tokenFor = (type: RedactionType, original: string) => {
    const key = valueKey(type, original);
    const existing = tokens.get(key);
    if (existing) return existing;
    const next = (counters.get(type) ?? 0) + 1;
    counters.set(type, next);
    const token = `[${type}_${next}]`;
    tokens.set(key, token);
    mapping.push({ token, type, original });
    return token;
  };

  return {
    redact(text) {
      const source = String(text ?? "");
      if (!source) return { text: source, changed: false, spans: [] };
      const view = buildDetectionView(source);
      const spans: RedactedSpan[] = [];
      for (const span of detectSpans(view.text)) {
        if (!allowed.has(span.type)) continue;
        const { start, end } = toOriginalSpan(view, span.start, span.end);
        if (end <= start) continue;
        const original = source.slice(start, end);
        spans.push({ start, end, type: span.type, token: tokenFor(span.type, original) });
        occurrences.set(span.type, (occurrences.get(span.type) ?? 0) + 1);
      }
      let output = source;
      for (const span of [...spans].sort((a, b) => b.start - a.start)) {
        output = `${output.slice(0, span.start)}${span.token}${output.slice(span.end)}`;
      }
      return { text: output, changed: spans.length > 0, spans };
    },
    mapping() {
      return mapping.map((entry) => ({ ...entry }));
    },
    summary() {
      const counts: Partial<Record<RedactionType, number>> = {};
      let total = 0;
      for (const [type, count] of occurrences) {
        counts[type] = count;
        total += count;
      }
      return { version: REDACTION_VERSION, counts, total };
    },
    restore(text) {
      let restored = String(text ?? "");
      const entries = [...mapping].sort((a, b) => b.token.length - a.token.length);
      for (const entry of entries) restored = restored.split(entry.token).join(entry.original);
      return restored;
    },
  };
}

/** One-shot helper: mask a single text on this device, no network. */
export function redactLocal(text: string, options: RedactorOptions = {}) {
  const redactor = createRedactor(options);
  const result = redactor.redact(text);
  return { ...result, mapping: redactor.mapping(), summary: redactor.summary() };
}
