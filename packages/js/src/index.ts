export { createClient, DocsOrbClient } from "./client.js";
export { DocsOrbError } from "./errors.js";
export { GuardrailsClient } from "./guardrails.js";
export { restoreAnonymisedText } from "./restore.js";
export {
  createRedactor,
  redactLocal,
  REDACTION_TYPES,
  REDACTION_VERSION,
  type RedactedSpan,
  type RedactionMappingEntry,
  type RedactionResult,
  type RedactionSummary,
  type RedactionType,
  type Redactor,
  type RedactorOptions,
} from "./redact/index.js";
export type {
  AnonymiseMappingEntry,
  DocsOrbClientOptions,
  DocsOrbErrorLike,
  DocsOrbResponse,
  EvaluateResult,
  EvaluationMatch,
  GuardrailCallOptions,
  InterventionPoint,
  Metadata,
  RewriteReplacement,
  RewriteResult,
} from "./types.js";
