# `@docsorb/sdk`

DocsOrb Guardrails for TypeScript and JavaScript.

## Install

```bash
pnpm add @docsorb/sdk
```

## Initializing

Auth happens in `createClient`. No network call is made until you use a tool.

```ts
import { createClient } from "@docsorb/sdk";

const docsorb = createClient("https://sdk.docsorb.com", process.env.DOCSORB_API_KEY!, {
  actor: { userId: user.id, email: user.email },
});
```

`DOCSORB_URL` is `https://sdk.docsorb.com`. The key needs the `shield.evaluate` scope.

## Guardrails

```ts
const { data, error } = await docsorb.guardrails.evaluate(userPrompt);
if (error) throw error;
if (data.allowed) {
  await model.complete(userPrompt);
}

const cleaned = await docsorb.guardrails.sanitise(userPrompt);
if (cleaned.data?.allowed) await model.complete(cleaned.data.text);

const anon = await docsorb.guardrails.anonymise(userPrompt);
const reply = await model.complete(anon.data!.text);
return docsorb.guardrails.restore(reply, anon.data);
```

`sanitize` / `anonymize` are aliases. `isSafe(prompt)` returns a boolean and throws on transport errors.

## Offline redaction

`anonymise()` runs on DocsOrb's servers. To mask data **before it leaves the device**, use the offline redactor. It has no dependencies, makes no network calls, and works in browsers, extensions and Node.

```ts
import { createRedactor } from "@docsorb/sdk/redact";

const redactor = createRedactor();
const { text } = redactor.redact("Konto DE89 3704 0044 0532 0130 00, Mail max@firma.de");
// "Konto [IBAN_1], Mail [EMAIL_1]"

redactor.summary(); // { version: 1, counts: { IBAN: 1, EMAIL: 1 }, total: 2 }: safe to send
redactor.mapping(); // the original values: keep them on the device
redactor.restore(aiAnswer); // put the values back into a reply that uses the tokens
```

Tokens stay stable across calls on the same redactor, so the same value always gets the same placeholder in a prompt, its history and its attachments.

What it masks:

| Type | How it's detected |
| --- | --- |
| `EMAIL`, `PHONE_NUMBER` (DACH + international), `IP_ADDRESS` | patterns, 8-15 digits for phone numbers |
| `IBAN`, `CREDIT_CARD` | patterns + mod-97 / Luhn checksums |
| `DE_TAX_ID`, `DE_SOCIAL_SECURITY_NUMBER`, `AT_SOCIAL_SECURITY_NUMBER`, `CH_AHV_NUMBER`, `VAT_ID` | patterns + official check digits |
| `API_KEY`, `TOKEN`, `PRIVATE_KEY` | documented provider key prefixes, JWTs, bearer tokens, PEM blocks |
| `PASSWORD`, `SECRET` | the value after `password:`, `Passwort ist`, `client_secret=` and similar |
| `NAME` | only next to a cue: titles (Frau, Herr, Dr., Mr.), "Mein Name ist", `Kunde:`, greetings, signatures |
| `ACCOUNT`, `ID_NUMBER` | a digit-heavy value right after a cue word (Konto, IBAN, Karte, Steuer-ID, AHV, Ausweis...) even if no checksum passes |
| `NUMBER` | long numbers spelled out in words |

It sees through numbers written as words in German and English ("DE acht nine 3704 ..."), digits spelled one by one, fullwidth digits, zero-width characters, Cyrillic/Greek lookalikes and `O`/`l` typed for `0`/`1`.

Redaction is pattern-based and best effort: a value split across messages or reworded on purpose can get through. DocsOrb's server-side guardrails, including the AI checks, remain the final layer.

## Logging

Set actor, session, and device on the client so every call is attributed.

```ts
docsorb.setActor({ userId: user.id, email: user.email });
docsorb.setSession({ id: requestId });
```

Per-call options override those defaults.

## Errors

`{ data, error }` — `error` is auth/network (`missing_scope`, `subscription_required`, 401). `data.allowed` is the policy verdict.
