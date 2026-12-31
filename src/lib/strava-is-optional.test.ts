import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { landingCopy } from "@/components/landing/landing-copy";

const ROOTS = ["src/components", "src/app", "content", "public/llms.txt"];
/** Sentences that were true before the iPhone app opened with Apple, on 31 December 2026. */
const OUTDATED = [
  /Connect Strava and (Cityfil|every)/,
  /Connecte Strava/,
  /(takes|Requires:) a Strava account/,
  /(?<!on the web )a Strava account is required/i,
  /Il te faut un compte Strava/,
  /(?<!sur le web, )un compte Strava est (obligatoire|nécessaire)/i,
  /(your|ton|runner's|l’)\s?(Strava history|historique Strava) (and|et|d’)/,
];

const filesIn = (path: string): string[] =>
  /\.\w+$/.test(path)
    ? [path]
    : readdirSync(path, { recursive: true, encoding: "utf8" })
        .filter((name) => /\.(tsx?|md)$/.test(name) && !name.includes(".test."))
        .map((name) => join(path, name));

describe("public pages", () => {
  it("never say Strava is the only way in", () => {
    const outdated = ROOTS.flatMap(filesIn).flatMap((file) => {
      const text = readFileSync(file, "utf8").replace(/\s+/g, " ");
      return OUTDATED.filter((sentence) => sentence.test(text)).map((sentence) => `${file}: ${sentence}`);
    });
    expect(outdated).toEqual([]);
  });

  it("answer the question on the home page, with what Garmin owners must know", () => {
    const answer = (locale: "en" | "fr", question: string) =>
      landingCopy[locale].answers.items.find((item) => item.question === question)?.answer;
    expect(answer("en", "Do I need Strava?")).toMatch(/Apple Health.*Garmin/);
    expect(answer("fr", "Faut-il un compte Strava ?")).toMatch(/Apple Santé.*Garmin/);
  });
});
