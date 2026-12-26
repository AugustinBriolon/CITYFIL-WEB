const MIN_LENGTH = 2;
const MAX_LENGTH = 20;
/** Letters of any alphabet, digits, spaces and the marks real names carry. */
const ALLOWED = /^[\p{L}\p{M}\p{N} .'’_-]+$/u;

/** Refused wherever they appear: slurs and insults long enough never to be part of a real name, and our own. */
const REFUSED_ANYWHERE = [
  "nigger",
  "nigga",
  "faggot",
  "fuck",
  "whore",
  "hitler",
  "encule",
  "salope",
  "putain",
  "connard",
  "connasse",
  "bougnoul",
  "tapette",
  "cityfil",
];
/** Refused as a whole word only: "Pascal Pute" is an insult, "Deputel" is a name. */
const REFUSED_WORDS = [
  "negro",
  "batard",
  "rapist",
  "nazi",
  "cunt",
  "pute",
  "pd",
  "negre",
  "fag",
  "bitch",
  "bite",
  "admin",
  "moderator",
  "moderateur",
  "viol",
  "rape",
  "youpin",
];

const LOOKALIKES: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

/**
 * The name as it will be stored, or null when it cannot be shown to other runners.
 *
 * shortcut: a word list stops the obvious only; an admin takes the rest off the boards (ADR 0047) after a report.
 */
export function parseRunnerName(input: string): string | null {
  const name = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  const { length } = [...name];
  if (length < MIN_LENGTH || length > MAX_LENGTH || !ALLOWED.test(name) || !/\p{L}/u.test(name)) return null;
  const plain = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[013457]/g, (digit) => LOOKALIKES[digit]!);
  const joined = plain.replace(/[^\p{L}]/gu, "");
  if (REFUSED_ANYWHERE.some((word) => joined.includes(word))) return null;
  return plain.split(/[^\p{L}]+/u).some((word) => REFUSED_WORDS.includes(word)) ? null : name;
}
