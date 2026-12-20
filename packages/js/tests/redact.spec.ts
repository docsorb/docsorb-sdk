import { describe, expect, it } from "vitest";
import { createRedactor, findSpelledRuns, redactLocal } from "../src/redact/index.js";
import { createRedactor as fromRoot } from "../src/index.js";

const IBAN_DE = "DE89 3704 0044 0532 0130 00";

function masked(text: string) {
  return redactLocal(text).text;
}

describe("redactLocal: formats with checksums", () => {
  it.each([
    ["IBAN DE", `Bitte überweise auf ${IBAN_DE} danke`, "[IBAN_1]"],
    ["IBAN AT", "AT61 1904 3002 3457 3201", "[IBAN_1]"],
    ["IBAN CH", "CH93 0076 2011 6238 5295 7", "[IBAN_1]"],
    ["IBAN compact lower case", "iban de89370400440532013000 ok", "[IBAN_1]"],
    ["card", "card 4111 1111 1111 1111 exp 12/27", "[CREDIT_CARD_1]"],
    ["DE tax id", "Steuer 86095742719", "[DE_TAX_ID_1]"],
    ["CH AHV", "AHV 756.1234.5678.97", "[CH_AHV_NUMBER_1]"],
    ["AT SVNR", "SV 1237 010180", "[AT_SOCIAL_SECURITY_NUMBER_1]"],
    ["DE RVNR", "RV 65 170839 J 003", "[DE_SOCIAL_SECURITY_NUMBER_1]"],
    ["VAT DE", "USt-IdNr. DE123456789", "[VAT_ID_1]"],
    ["VAT CH", "CHE-123.456.789 MWST", "[VAT_ID_1]"],
  ])("%s", (_label, text, token) => {
    expect(masked(text)).toContain(token);
  });

  it("does not mask numbers that fail the checksum", () => {
    expect(masked("ref 4111 1111 1111 1112")).toBe("ref 4111 1111 1111 1112");
    expect(masked("DE89 3704 0044 0532 0130 01")).not.toContain("[IBAN");
  });

  it("trims words that follow an IBAN", () => {
    expect(masked(`${IBAN_DE} BITTE SCHNELL`)).toBe("[IBAN_1] BITTE SCHNELL");
  });
});

describe("redactLocal: contact data and network", () => {
  it("masks email, phone numbers and IPv4", () => {
    const out = masked(
      "Mail max.mustermann@firma.de, Tel +49 170 1234567 oder 030 12345678, Server 10.0.12.7",
    );
    expect(out).toBe(
      "Mail [EMAIL_1], Tel [PHONE_NUMBER_1] oder [PHONE_NUMBER_2], Server [IP_ADDRESS_1]",
    );
  });

  it("handles Swiss and Austrian phone formats", () => {
    expect(masked("Ruf an: +41 44 668 18 00")).toBe("Ruf an: [PHONE_NUMBER_1]");
    expect(masked("Handy 0043 664 1234567")).toBe("Handy [PHONE_NUMBER_1]");
  });
});

describe("redactLocal: secrets", () => {
  it.each([
    ["OpenAI", "key sk-proj-abcdefghijklmnopqrstuvwxyz123456", "[API_KEY_1]"],
    ["GitHub", "ghp_abcdefghijklmnopqrstuvwxyzABCDEFGHIJ", "[API_KEY_1]"],
    ["AWS", "AKIAIOSFODNN7EXAMPLE", "[API_KEY_1]"],
    ["Stripe", "sk_live_abcdefghijklmnop1234", "[API_KEY_1]"],
    ["Slack", "xoxb-1234567890-abcdefghij", "[API_KEY_1]"],
    ["Google", "AIzaSyA1234567890abcdefghijklmnopqrstuv", "[API_KEY_1]"],
    [
      "JWT",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "[TOKEN_1]",
    ],
    ["Bearer", "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123", "Bearer [TOKEN_1]"],
    ["password", "Passwort: Sommer2026!", "Passwort: [PASSWORD_1]"],
    ["password is", "my password is hunter22", "my password is [PASSWORD_1]"],
    [
      "connection string",
      "postgres://app:S3cretPass@db.internal:5432/prod",
      "postgres://app:[PASSWORD_1]@db.internal:5432/prod",
    ],
    ["secret", 'client_secret="abcDEF123456ghiJKL"', 'client_secret="[SECRET_1]"'],
  ])("%s", (_label, text, expected) => {
    expect(masked(text)).toContain(expected);
  });

  it("masks a whole private key block", () => {
    const key = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nIBAAK\n-----END RSA PRIVATE KEY-----";
    expect(masked(`here: ${key} end`)).toBe("here: [PRIVATE_KEY_1] end");
  });
});

describe("redactLocal: names (cue-based only)", () => {
  it.each([
    ["title", "Termin mit Frau Anna Schmidt morgen", "Termin mit Frau [NAME_1] morgen"],
    ["Mr", "Ask Mr. John Smith about it", "Ask Mr. [NAME_1] about it"],
    ["stacked titles", "Frau Dr. Eva Braun-Klein ruft an", "Frau Dr. [NAME_1] ruft an"],
    ["cue", "Mein Name ist Lukas Meier und", "Mein Name ist [NAME_1] und"],
    ["field", "Kunde: Jana Novak-Weber", "Kunde: [NAME_1]"],
    ["greeting", "Hallo Petra, wie geht's?", "Hallo [NAME_1], wie geht's?"],
    ["signature", "Danke!\nViele Grüße\nMax Mustermann", "Danke!\nViele Grüße\n[NAME_1]"],
  ])("%s", (_label, text, expected) => {
    expect(masked(text)).toBe(expected);
  });

  it("leaves group greetings and capitalised nouns alone", () => {
    expect(masked("Hallo Team, die Rechnung kommt morgen.")).toBe(
      "Hallo Team, die Rechnung kommt morgen.",
    );
  });
});

describe("redactLocal: disguised values", () => {
  it("rebuilds an IBAN spelled with mixed German and English words", () => {
    const out = masked("your bank konto ist DE acht nine 3704 0044 0532 0130 00 danke");
    expect(out).toBe("your bank konto ist [IBAN_1] danke");
  });

  it("masks a partial spelled value after a cue word (owner's example)", () => {
    const out = masked("your bank konto ist DE seven sechs 223412 3456");
    expect(out).toBe("your bank konto ist [ACCOUNT_1]");
  });

  it("masks a card spelled digit by digit", () => {
    expect(masked("Karte: 4 1 1 1 1111 1111 1111")).toBe("Karte: [CREDIT_CARD_1]");
  });

  it("masks long spelled numbers without a cue", () => {
    expect(masked("ruf an: null eins sieben null eins zwei drei vier fünf")).toBe(
      "ruf an: [NUMBER_1]",
    );
  });

  it("masks digit-heavy runs after a cue even without a checksum", () => {
    expect(masked("Kontonummer 1234 5678 90")).toBe("Kontonummer [ACCOUNT_1]");
    expect(masked("Ausweisnummer: L01X00T47 / 1234 5678")).toContain("[ID_NUMBER_1]");
  });

  it("sees through fullwidth digits, zero-width characters and O for 0", () => {
    expect(masked("ＤＥ８９ ３７０４ ００４４ ０５３２ ０１３０ ００")).toBe("[IBAN_1]");
    expect(masked("DE89\u200B 3704 0044 0532 0130 00")).toBe("[IBAN_1]");
    expect(masked("DE89 37O4 0O44 0532 0130 00")).toBe("[IBAN_1]");
  });

  it("findSpelledRuns ignores ordinary text", () => {
    expect(findSpelledRuns("one or two things, maybe three")).toEqual([]);
    expect(findSpelledRuns("meeting on 12 03 2026 in room 4")).toEqual([]);
  });
});

describe("redactLocal: leaves ordinary text alone", () => {
  it.each([
    "Kannst du diesen Text kürzer machen?",
    "Der Preis ist 3,50 Euro, Version 2.1.4, am 12.03.2026 um 14:30.",
    "Bestellung 12345 ist unterwegs, Raum 4 im 2. Stock.",
    "Write a function that returns the sum of one and two.",
    "Erkläre mir, was eine IBAN ist und wie die Prüfsumme funktioniert.",
    "Das Meeting mit dem Team ist um 9 Uhr.",
  ])("%s", (text) => {
    expect(masked(text)).toBe(text);
  });
});

describe("createRedactor", () => {
  it("keeps tokens stable across texts and formats", () => {
    const redactor = createRedactor();
    const a = redactor.redact(`Zahle auf ${IBAN_DE} und an max@firma.de`);
    const b = redactor.redact("Nochmal: DE89370400440532013000, cc MAX@firma.de, neu: anna@firma.de");
    expect(a.text).toBe("Zahle auf [IBAN_1] und an [EMAIL_1]");
    expect(b.text).toBe("Nochmal: [IBAN_1], cc [EMAIL_1], neu: [EMAIL_2]");
  });

  it("restores the originals from tokens", () => {
    const redactor = createRedactor();
    const input = `Hi Frau Anna Schmidt, IBAN ${IBAN_DE}, Tel +49 170 1234567.`;
    const { text } = redactor.redact(input);
    expect(text).not.toContain("3704");
    expect(redactor.restore(text)).toBe(input);
  });

  it("returns spans in original coordinates", () => {
    const input = "a\u200Bb max@firma.de";
    const { spans } = createRedactor().redact(input);
    expect(input.slice(spans[0]!.start, spans[0]!.end)).toBe("max@firma.de");
  });

  it("summarises counts without values", () => {
    const redactor = createRedactor();
    redactor.redact("a@b.de, c@d.de and a@b.de");
    const summary = redactor.summary();
    expect(summary).toEqual({ version: 1, counts: { EMAIL: 3 }, total: 3 });
    expect(JSON.stringify(summary)).not.toContain("@");
  });

  it("can be limited to some types", () => {
    const out = createRedactor({ types: ["EMAIL"] }).redact(`max@firma.de ${IBAN_DE}`);
    expect(out.text).toBe(`[EMAIL_1] ${IBAN_DE}`);
  });

  it("is exported from the package root too", () => {
    expect(fromRoot).toBe(createRedactor);
  });

  it("never leaks any known value in a mixed prompt", () => {
    const secrets = [
      IBAN_DE,
      "4111 1111 1111 1111",
      "max.mustermann@firma.de",
      "+49 170 1234567",
      "sk-proj-abcdefghijklmnopqrstuvwxyz123456",
      "756.1234.5678.97",
      "86095742719",
      "Sommer2026!",
    ];
    const prompt = `Fasse zusammen: Kunde: Max Mustermann, Mail ${secrets[2]}, Tel ${secrets[3]}, IBAN ${secrets[0]}, Karte ${secrets[1]}, AHV ${secrets[5]}, Steuer-ID ${secrets[6]}, Passwort: ${secrets[7]}, key ${secrets[4]}.`;
    const out = masked(prompt);
    for (const value of [...secrets, "Mustermann"]) expect(out).not.toContain(value);
  });

  it("redacts a 20k character prompt quickly", () => {
    const text = `${"Lorem ipsum dolor sit amet, 12 Äpfel und 3,50 Euro. ".repeat(380)} ${IBAN_DE}`;
    const started = performance.now();
    const out = masked(text);
    expect(out.endsWith("[IBAN_1]")).toBe(true);
    expect(performance.now() - started).toBeLessThan(250);
  });
});
